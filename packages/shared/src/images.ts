import type { TFunction } from "i18next";
import type { ToolState } from "./tools";

export const IMAGE_SIZES = [
  "auto",
  "1024x1024",
  "1536x1024",
  "1024x1536",
] as const;
export const IMAGE_QUALITIES = ["auto", "low", "medium", "high"] as const;
export type ImageSize = (typeof IMAGE_SIZES)[number];
export type ImageQuality = (typeof IMAGE_QUALITIES)[number];
export interface ImageGenerationOptions {
  size: ImageSize;
  quality: ImageQuality;
}
export const DEFAULT_IMAGE_OPTIONS: ImageGenerationOptions = {
  size: "auto",
  quality: "auto",
};
const IMAGE_SIZE_KEYS = {
  auto: "chat.image.sizes.auto",
  "1024x1024": "chat.image.sizes.1024x1024",
  "1536x1024": "chat.image.sizes.1536x1024",
  "1024x1536": "chat.image.sizes.1024x1536",
} as const;

export function imageSizeLabel(size: ImageSize, t: TFunction): string {
  const key = Object.hasOwn(IMAGE_SIZE_KEYS, size)
    ? IMAGE_SIZE_KEYS[size]
    : "chat.image.sizes.auto";
  return t(key);
}

/** One enabled image model, as a client offers it for a chat. */
export interface ImageModelOption {
  /** The model's settings ID, which a chat request names as `imageModelId`. */
  id: string;
  label: string;
  model: string;
  supportsQuality: boolean;
  /** Custom providers use the administrator-selected size, including auto. */
  configuredSize?: string;
  supportsEditing: boolean;
}

/**
 * The fields beside `models` describe the default image model, which is what
 * a client that predates the list offers. `supportsEditing` is false only
 * when no enabled model can edit.
 */
export interface ImageCapability {
  supportsQuality?: boolean;
  /** Custom providers use the administrator-selected size, including auto. */
  configuredSize?: string;
  supportsEditing?: boolean;
  available: boolean;
  model: string | null;
  /** Every enabled image model, the default first. Absent on older servers. */
  models?: ImageModelOption[];
}

/**
 * The image models a chat can use, the default first. A server that predates
 * the list has one, described by the capability itself; it has no ID to send.
 */
export function imageModelOptions(
  capability: ImageCapability | null | undefined,
): ImageModelOption[] {
  if (!capability?.available) return [];
  if (capability.models) return capability.models;
  const model = capability.model ?? "";
  return [
    {
      id: "",
      label: model,
      model,
      supportsQuality: capability.supportsQuality !== false,
      ...(capability.configuredSize
        ? { configuredSize: capability.configuredSize }
        : {}),
      supportsEditing: capability.supportsEditing !== false,
    },
  ];
}

/**
 * The image model a chat creates with: the one picked for it, else the one
 * its chat model prefers, else the default. A choice that is no longer
 * offered is passed over.
 */
export function chosenImageModel<T extends { id: string }>(
  options: readonly T[],
  pickedId?: string | null,
  preferredId?: string | null,
): T | undefined {
  const offered = (id?: string | null) =>
    id ? options.find((option) => option.id === id) : undefined;
  return offered(pickedId) ?? offered(preferredId) ?? options[0];
}

export interface GeneratedImage {
  id: string;
  url: string;
  mediaType: string;
  filename: string;
}

export interface ImageGenerationOutput extends ImageGenerationOptions {
  images: GeneratedImage[];
  /** Actual custom backend size; auto means the backend default. */
  providerSize?: string;
  prompt: string;
  model: string;
  referenceImageIds: string[];
  usage?: { inputTokens?: number; outputTokens?: number; totalTokens?: number };
}

export interface ImageToolPart {
  type: "tool-generate_image" | "tool-edit_image";
  toolCallId: string;
  state: ToolState;
  input?: {
    prompt?: string;
    image_ids?: string[];
    size?: ImageSize;
    quality?: ImageQuality;
  };
  output?: ImageGenerationOutput;
  errorText?: string;
}

export function isImageToolPart(part: { type: string }): part is ImageToolPart {
  return part.type === "tool-generate_image" || part.type === "tool-edit_image";
}

/** Preserve the user's explicit image request when regenerating a whole reply. */
export function imageOptionsFromMetadata(
  metadata: unknown,
): ImageGenerationOptions | undefined {
  const saved =
    metadata && typeof metadata === "object"
      ? (metadata as { imageGeneration?: Partial<ImageGenerationOptions> })
          .imageGeneration
      : undefined;
  if (!saved || typeof saved !== "object") return undefined;
  const { size, quality } = saved;
  return {
    size: IMAGE_SIZES.includes(size as ImageSize)
      ? (size as ImageSize)
      : "auto",
    quality: IMAGE_QUALITIES.includes(quality as ImageQuality)
      ? (quality as ImageQuality)
      : "auto",
  };
}

/** Only render or reattach authenticated local image outputs. */
export function isGeneratedImage(image: unknown): image is GeneratedImage {
  if (!image || typeof image !== "object") return false;
  const value = image as Partial<GeneratedImage>;
  return (
    typeof value.id === "string" &&
    /^[a-zA-Z0-9_-]+$/.test(value.id) &&
    value.url === `/api/uploads/${value.id}` &&
    typeof value.filename === "string" &&
    ["image/png", "image/jpeg", "image/webp", "image/gif"].includes(
      value.mediaType ?? "",
    )
  );
}
