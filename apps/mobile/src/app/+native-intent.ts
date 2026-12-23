import { announceShare, isSharePath } from "@/lib/chat/sharedContent";

/**
 * A share from another app arrives as `overtchat://expo-sharing`, which is no
 * route. One that starts the app opens the chat; one that arrives while it
 * runs is opened by `useSharedContent` from wherever the user is.
 */
export function redirectSystemPath({
  path,
  initial,
}: {
  path: string;
  initial: boolean;
}): string | null {
  if (!isSharePath(path)) return path;
  announceShare();
  return initial ? "/chat" : null;
}
