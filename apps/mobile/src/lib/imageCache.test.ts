import { beforeEach, describe, expect, it, vi } from "vitest";

const image = vi.hoisted(() => ({
  clearMemoryCache: vi.fn(),
  clearDiskCache: vi.fn(),
}));
vi.mock("expo-image", () => ({ Image: image }));

import { clearCachedImages } from "./imageCache";

describe("clearCachedImages", () => {
  beforeEach(() => {
    image.clearMemoryCache.mockReset().mockResolvedValue(true);
    image.clearDiskCache.mockReset().mockResolvedValue(true);
  });

  it("empties the memory and disk caches", () => {
    clearCachedImages();
    expect(image.clearMemoryCache).toHaveBeenCalledTimes(1);
    expect(image.clearDiskCache).toHaveBeenCalledTimes(1);
  });

  it("does not throw or reject when the library refuses", async () => {
    image.clearMemoryCache.mockRejectedValue(new Error("refused"));
    image.clearDiskCache.mockRejectedValue(new Error("refused"));
    expect(() => clearCachedImages()).not.toThrow();
    await Promise.resolve();
  });
});
