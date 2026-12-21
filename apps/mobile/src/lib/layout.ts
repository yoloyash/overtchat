import { useWindowDimensions } from "react-native";
import { useChatWidthPref } from "./chatWidthPref";

/** Width from which the sidebar can stay beside the content. */
export const WIDE_LAYOUT_BREAKPOINT = 840;

/** Widest a conversation's reading column gets, as on the web. */
export const READING_COLUMN_MAX_WIDTH = 768;

/**
 * Keeps a row inside the reading column and centres it once the screen is
 * wider. A phone is narrower than the column, so nothing changes there.
 */
export const readingColumn = {
  width: "100%",
  maxWidth: READING_COLUMN_MAX_WIDTH,
  alignSelf: "center",
} as const;

/**
 * The same for the composer under a conversation. Its 12 of side padding
 * against the conversation's 16 leaves it 4 wider on each side, as on a phone.
 */
export const composerColumn = {
  width: "100%",
  maxWidth: READING_COLUMN_MAX_WIDTH + 32,
  alignSelf: "center",
} as const;

const fullWidth = { width: "100%", alignSelf: "stretch" } as const;

/**
 * The reading column, or the whole width when this device chose "Full width"
 * in Appearance. Rows drawn by a list take it from the list's `renderItem`,
 * which then changes and draws them again.
 */
export function useReadingColumn() {
  return useChatWidthPref() === "full" ? fullWidth : readingColumn;
}

/** The composer's column, following the same preference. */
export function useComposerColumn() {
  return useChatWidthPref() === "full" ? fullWidth : composerColumn;
}

/** Shortest screen side of a tablet, as `plugins/withAndroidTabletRotation.js` judges it. */
export const TABLET_SHORTEST_SIDE = 600;

/**
 * Whether the reading column can be narrower than the screen, so its width
 * is worth a setting. Phones stay in portrait, narrower than the column;
 * a tablet also turns to landscape. Judged by the screen, not the window.
 */
export function canWidenReadingColumn(screen: { width: number; height: number }): boolean {
  return (
    Math.min(screen.width, screen.height) >= TABLET_SHORTEST_SIDE &&
    Math.max(screen.width, screen.height) > READING_COLUMN_MAX_WIDTH + 32
  );
}

/** Whether the window is wide enough to keep the sidebar beside the content. */
export function useWideLayout(): boolean {
  return useWindowDimensions().width >= WIDE_LAYOUT_BREAKPOINT;
}
