import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { downscaleForModel, MAX_MODEL_IMAGE_EDGE } from "./downscale";

async function image(
  width: number,
  height: number,
  format: "png" | "jpeg" | "webp" | "gif" = "png",
): Promise<Buffer> {
  return sharp({
    create: { width, height, channels: 3, background: "#336699" },
  })
    [format]()
    .toBuffer();
}

async function size(bytes: Buffer) {
  const { width, height, format } = await sharp(bytes).metadata();
  return { width, height, format };
}

describe("downscaleForModel", () => {
  it("leaves an image that already fits untouched", async () => {
    const bytes = await image(1490, 1369);
    const result = await downscaleForModel(bytes, "image/png");
    expect(result.bytes).toBe(bytes);
    expect(result.mediaType).toBe("image/png");
  });

  it("keeps an image exactly at the limit", async () => {
    const bytes = await image(MAX_MODEL_IMAGE_EDGE, 1000);
    expect((await downscaleForModel(bytes, "image/png")).bytes).toBe(bytes);
  });

  it("scales a wide image down to the limit and keeps its proportions", async () => {
    const result = await downscaleForModel(
      await image(3200, 2000),
      "image/png",
    );
    expect(result.mediaType).toBe("image/png");
    expect(await size(result.bytes)).toEqual({
      width: 2000,
      height: 1250,
      format: "png",
    });
  });

  it("scales a tall image by its height", async () => {
    const result = await downscaleForModel(
      await image(1632, 3490),
      "image/png",
    );
    expect(await size(result.bytes)).toMatchObject({
      width: 935,
      height: 2000,
    });
  });

  it.each([
    ["image/jpeg", "jpeg"],
    ["image/webp", "webp"],
  ] as const)("keeps the %s format", async (mediaType, format) => {
    const result = await downscaleForModel(
      await image(4000, 1000, format),
      mediaType,
    );
    expect(result.mediaType).toBe(mediaType);
    expect(await size(result.bytes)).toEqual({
      width: 2000,
      height: 500,
      format,
    });
  });

  it("sends an oversized GIF as PNG", async () => {
    const result = await downscaleForModel(
      await image(2500, 2500, "gif"),
      "image/gif",
    );
    expect(result.mediaType).toBe("image/png");
    expect(await size(result.bytes)).toMatchObject({
      width: 2000,
      height: 2000,
      format: "png",
    });
  });

  it("returns bytes it cannot read as they are", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const bytes = Buffer.from("not an image");
    const result = await downscaleForModel(bytes, "image/png");
    expect(result.bytes).toBe(bytes);
    expect(result.mediaType).toBe("image/png");
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it("reuses the resized copy for the same upload", async () => {
    const first = await downscaleForModel(
      await image(3000, 3000),
      "image/png",
      "upload-a",
    );
    const second = await downscaleForModel(
      await image(3000, 3000),
      "image/png",
      "upload-a",
    );
    expect(second).toBe(first);
  });
});
