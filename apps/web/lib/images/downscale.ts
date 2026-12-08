import "server-only";
import sharp from "sharp";

/**
 * Longest edge, in pixels, of an image sent to a model. Providers reject larger
 * images once a request carries many of them (Anthropic: 3,000 px beyond 20
 * images, 2,000 px on older limits), and the whole request fails, not just the
 * image. Models resample far below this, so the extra pixels only cost bytes
 * and tokens.
 */
export const MAX_MODEL_IMAGE_EDGE = 2000;

export interface ModelImage {
  bytes: Buffer;
  mediaType: string;
}

// Uploads never change, so the resized copy can be reused by every later turn
// of the same chat, which resends the whole history.
const CACHE_MAX_BYTES = 64 * 1024 * 1024;
const cache = new Map<string, ModelImage>();
let cachedBytes = 0;

function remember(key: string, image: ModelImage): void {
  if (image.bytes.byteLength > CACHE_MAX_BYTES) return;
  cache.set(key, image);
  cachedBytes += image.bytes.byteLength;
  for (const [oldest, value] of cache) {
    if (cachedBytes <= CACHE_MAX_BYTES) break;
    cache.delete(oldest);
    cachedBytes -= value.bytes.byteLength;
  }
}

/**
 * The image as a model should receive it: unchanged when it already fits, else
 * scaled down to `MAX_MODEL_IMAGE_EDGE` on its longest side, keeping the aspect
 * ratio and, where possible, the format. A GIF is sent as PNG, since resizing
 * keeps only its first frame. An image that cannot be read is returned as it
 * is, so a provider decides what to do with it, as before.
 *
 * `cacheKey` identifies immutable content, such as an upload id.
 */
export async function downscaleForModel(
  bytes: Buffer,
  mediaType: string,
  cacheKey?: string,
): Promise<ModelImage> {
  const original = { bytes, mediaType };
  const cached = cacheKey ? cache.get(cacheKey) : undefined;
  if (cached) {
    // Most recently used last.
    cache.delete(cacheKey!);
    cache.set(cacheKey!, cached);
    return cached;
  }

  try {
    const { width = 0, height = 0 } = await sharp(bytes).metadata();
    // The longest edge does not depend on EXIF orientation.
    if (Math.max(width, height) <= MAX_MODEL_IMAGE_EDGE) return original;

    const resized = sharp(bytes)
      .rotate()
      .resize({
        width: MAX_MODEL_IMAGE_EDGE,
        height: MAX_MODEL_IMAGE_EDGE,
        fit: "inside",
        withoutEnlargement: true,
      });
    const image: ModelImage =
      mediaType === "image/jpeg"
        ? { bytes: await resized.jpeg({ quality: 90 }).toBuffer(), mediaType }
        : mediaType === "image/webp"
          ? { bytes: await resized.webp({ quality: 90 }).toBuffer(), mediaType }
          : {
              bytes: await resized.png().toBuffer(),
              mediaType: "image/png",
            };
    if (cacheKey) remember(cacheKey, image);
    return image;
  } catch (error) {
    console.warn("[image-downscale]", error);
    return original;
  }
}
