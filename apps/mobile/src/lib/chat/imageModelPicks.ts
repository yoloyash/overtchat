import { File, Paths } from "expo-file-system";
import { useSyncExternalStore } from "react";

/** Chat ID to the image model picked for it, the longest-standing pick first. */
type Picks = Record<string, string>;

/** Picks are kept for this many chats, the ones picked in longest ago going first. */
const MAX_REMEMBERED_CHATS = 200;
const file = new File(Paths.document, "chat-image-models.json");
const listeners = new Set<() => void>();
let picks: Picks | undefined;

function read(): Picks {
  if (!picks) {
    picks = {};
    try {
      const saved: unknown = file.exists ? JSON.parse(file.textSync()) : {};
      if (saved && typeof saved === "object" && !Array.isArray(saved))
        picks = Object.fromEntries(
          Object.entries(saved).filter(
            ([chatId, modelId]) =>
              chatId.length > 0 &&
              typeof modelId === "string" &&
              modelId.length > 0,
          ),
        );
    } catch {
      // An unreadable file is the same as no picks.
    }
  }
  return picks;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * The image model picked for a chat on this device. It is sent with each of
 * the chat's messages, so a later edit runs on the same model as the image
 * it changes.
 */
export function useChatImageModelPick(chatId: string): string | undefined {
  const pick = () => read()[chatId];
  return useSyncExternalStore(subscribe, pick, pick);
}

/** Signing out leaves no record on the device of which chats picked what. */
export function clearChatImageModelPicks() {
  picks = {};
  try {
    if (file.exists) file.delete();
  } catch {
    // The picks are gone from memory, and the next one saved replaces the file.
  }
  listeners.forEach((listener) => listener());
}

export function setChatImageModelPick(chatId: string, modelId: string) {
  const rest = Object.entries(read()).filter(([id]) => id !== chatId);
  picks = Object.fromEntries(
    [...rest, [chatId, modelId]].slice(-MAX_REMEMBERED_CHATS),
  );
  try {
    file.writeSync(JSON.stringify(picks));
  } catch {
    // The pick still holds until the app closes.
  }
  listeners.forEach((listener) => listener());
}
