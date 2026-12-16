import { useWindowDimensions } from "react-native";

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

/** Whether the window is wide enough to keep the sidebar beside the content. */
export function useWideLayout(): boolean {
  return useWindowDimensions().width >= WIDE_LAYOUT_BREAKPOINT;
}
