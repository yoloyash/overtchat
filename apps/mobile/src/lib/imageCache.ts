import { Image } from "expo-image";

/**
 * Drops the images the image library keeps in memory and on disk. They are
 * the images of the account's chats and agent sessions, fetched with its
 * session.
 */
export function clearCachedImages(): void {
  void Image.clearMemoryCache().catch(() => {});
  void Image.clearDiskCache().catch(() => {});
}
