import { useSyncExternalStore } from "react";
import * as SecureStore from "expo-secure-store";
/** When a reply's activity panel opens. */
export type ActivityPanelPreference = "never" | "live" | "always";
export type ChatPreferences = {
  messageStats: boolean;
  contextMeter: boolean;
  sessionCost: boolean;
  activityPanel: ActivityPanelPreference;
  /** Show the text of each visible thought by default. */
  expandThinking: boolean;
};
const KEY = "overtchat.chatDisplay";
const defaults: ChatPreferences = {
  messageStats: false,
  contextMeter: true,
  sessionCost: true,
  activityPanel: "live",
  expandThinking: false,
};
function readActivityPanel(
  saved: Record<string, unknown>,
): ActivityPanelPreference | null {
  const value = saved.activityPanel;
  if (value === "never" || value === "live" || value === "always") return value;
  // The old two-state setting: true meant the panel stayed open by default.
  if (saved.expandActivity === true) return "always";
  if (saved.expandActivity === false) return "never";
  return null;
}
function read(): ChatPreferences {
  try {
    const saved = JSON.parse(SecureStore.getItem(KEY) ?? "{}") as Record<
      string,
      unknown
    >;
    return {
      messageStats:
        typeof saved.messageStats === "boolean"
          ? saved.messageStats
          : defaults.messageStats,
      contextMeter:
        typeof saved.contextMeter === "boolean"
          ? saved.contextMeter
          : defaults.contextMeter,
      sessionCost:
        typeof saved.sessionCost === "boolean"
          ? saved.sessionCost
          : defaults.sessionCost,
      activityPanel: readActivityPanel(saved) ?? defaults.activityPanel,
      expandThinking:
        typeof saved.expandThinking === "boolean"
          ? saved.expandThinking
          : defaults.expandThinking,
    };
  } catch {
    return defaults;
  }
}
let current = read();
const listeners = new Set<() => void>();
export function useChatPreferences() {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    () => current,
    () => current,
  );
}
export function setChatPreferences(patch: Partial<ChatPreferences>) {
  const next = { ...current, ...patch };
  SecureStore.setItem(KEY, JSON.stringify(next));
  current = next;
  listeners.forEach((cb) => cb());
}
