import { useSyncExternalStore } from "react";
import * as SecureStore from "expo-secure-store";

const KEY = "overtchat.tabletSidebarPinned";
const listeners = new Set<() => void>();

function read(): boolean {
  try {
    return SecureStore.getItem(KEY) !== "false";
  } catch {
    return true;
  }
}

let cached = read();

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function getSnapshot() {
  return cached;
}

/** Whether the tablet sidebar is pinned open. Defaults to true. */
export function useTabletSidebarPinned(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function setTabletSidebarPinned(pinned: boolean) {
  if (pinned === cached) return;
  cached = pinned;
  SecureStore.setItem(KEY, pinned ? "true" : "false");
  listeners.forEach((cb) => cb());
}
