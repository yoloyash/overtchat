import { useSyncExternalStore } from "react";
import * as SecureStore from "expo-secure-store";

/** How many models the picker lists under "Recently used". */
export const RECENT_MODEL_LIMIT = 3;

const KEY = "overtchat.recentModels";
const listeners = new Set<() => void>();
let cached = read();

function read(): readonly string[] {
  try {
    const parsed: unknown = JSON.parse(SecureStore.getItem(KEY) ?? "[]");
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === "string").slice(0, RECENT_MODEL_LIMIT)
      : [];
  } catch {
    return [];
  }
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function getSnapshot() {
  return cached;
}

/** The models this device picked last, newest first. Kept on the device only. */
export function useRecentModelIds(): readonly string[] {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function rememberRecentModel(id: string) {
  if (cached[0] === id) return;
  cached = [id, ...cached.filter((other) => other !== id)].slice(0, RECENT_MODEL_LIMIT);
  SecureStore.setItem(KEY, JSON.stringify(cached));
  listeners.forEach((cb) => cb());
}
