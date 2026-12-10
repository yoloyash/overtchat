"use client";

import { useLocalStorage } from "@/lib/useLocalStorage";

/** When a reply's activity panel opens. */
export type ActivityPanelPreference = "never" | "live" | "always";

const ACTIVITY_PANEL_STORAGE_KEY = "overtchat_activity_panel";
const DEFAULT_ACTIVITY_PANEL: ActivityPanelPreference = "live";

/** The old two-state setting: true meant the panel stayed open by default. */
const LEGACY_EXPAND_ACTIVITY_STORAGE_KEY = "overtchat_expand_activity";

/** Show the text of each visible thought by default. */
export const EXPAND_THINKING_STORAGE_KEY = "overtchat_expand_thinking";
export const DEFAULT_EXPAND_THINKING = false;

function parseActivityPanel(value: unknown): ActivityPanelPreference | null {
  return value === "never" || value === "live" || value === "always"
    ? value
    : null;
}

/**
 * The activity setting, including a device's old two-state choice: an explicit
 * on stays "always open", an explicit off stays "only on click".
 */
export function useActivityPanelPreference() {
  const [stored, setStored] = useLocalStorage<ActivityPanelPreference | null>(
    ACTIVITY_PANEL_STORAGE_KEY,
    null,
  );
  const [legacy] = useLocalStorage<unknown>(
    LEGACY_EXPAND_ACTIVITY_STORAGE_KEY,
    null,
  );
  const value: ActivityPanelPreference =
    parseActivityPanel(stored) ??
    (legacy === true
      ? "always"
      : legacy === false
        ? "never"
        : DEFAULT_ACTIVITY_PANEL);
  return [value, setStored] as const;
}
