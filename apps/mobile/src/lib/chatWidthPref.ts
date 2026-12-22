import { useSyncExternalStore } from "react";
import * as SecureStore from "expo-secure-store";

/**
 * How wide chats and agent sessions read on a wide screen: the reading
 * column, a wider one, or the full width. A device preference, like the font.
 */
export type ChatWidth = "default" | "wide" | "full";
export const CHAT_WIDTHS: readonly ChatWidth[] = ["default", "wide", "full"];
export const DEFAULT_CHAT_WIDTH: ChatWidth = "default";

const KEY = "overtchat.chatWidthPref";

function read(): ChatWidth {
  const stored = SecureStore.getItem(KEY);
  return CHAT_WIDTHS.find((width) => width === stored) ?? DEFAULT_CHAT_WIDTH;
}

const listeners = new Set<() => void>();
let cached: ChatWidth = read();

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function getSnapshot() {
  return cached;
}

export function useChatWidthPref(): ChatWidth {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function setChatWidthPref(width: ChatWidth) {
  if (width === cached) return;
  cached = width;
  // The default needs no stored value — a fresh/cleared device resolves to it.
  if (width === DEFAULT_CHAT_WIDTH) {
    SecureStore.deleteItemAsync(KEY).catch(() => {});
  } else {
    SecureStore.setItem(KEY, width);
  }
  listeners.forEach((cb) => cb());
}
