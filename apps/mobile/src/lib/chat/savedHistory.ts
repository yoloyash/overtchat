import type { UIMessage } from "ai";

/**
 * What a chat that opened from the device's copy of its messages does about
 * the server's:
 * - `wait`: the server is still being read.
 * - `take`: its answer is in, and nothing has happened on this screen.
 * - `keep`: something has (a message sent, an edit begun, a voice call), or
 *   the read failed. The screen stays as it is, as a chat always did once it
 *   was open.
 */
export function savedHistoryStep({
  idle,
  reading,
  readAt,
  openedAt,
}: {
  /** Nothing is being sent, received or edited on the screen. */
  idle: boolean;
  /** A read of the chat's messages is in flight. */
  reading: boolean;
  /** When the messages now in hand were read from the server. */
  readAt: number;
  /** When the messages the chat opened from were read. */
  openedAt: number;
}): "wait" | "take" | "keep" {
  if (!idle) return "keep";
  if (reading) return "wait";
  return readAt > openedAt ? "take" : "keep";
}

/** Whether two histories hold the same messages with the same content. */
export function sameHistory(
  a: readonly UIMessage[],
  b: readonly UIMessage[],
): boolean {
  return (
    a.length === b.length &&
    a.every((message, index) => {
      const other = b[index];
      return (
        message.id === other.id &&
        message.role === other.role &&
        JSON.stringify(message.parts) === JSON.stringify(other.parts) &&
        JSON.stringify(message.metadata) === JSON.stringify(other.metadata)
      );
    })
  );
}
