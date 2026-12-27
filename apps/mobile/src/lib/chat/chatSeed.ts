/** What a chat screen was last seeded with. */
export type ChatSeed<T> = {
  from: T;
  /** `from` is the device's copy and the server has not answered yet. */
  copy: boolean;
  /** How many times the server's answer replaced a copy that differed. */
  round: number;
};

/**
 * A chat screen is seeded once, from the chat it opens with. Opened from the
 * device's copy, it is seeded once more when the server answers with a chat
 * that differs: `round` goes up, and the screen takes the answer. The query
 * keeps its data object when an answer equals it, so equal is `===`.
 */
export function nextChatSeed<T>(
  seeded: ChatSeed<T> | undefined,
  data: T | undefined,
  awaitingServer: boolean,
): ChatSeed<T> | undefined {
  if (data === undefined) return seeded;
  if (!seeded) return { from: data, copy: awaitingServer, round: 0 };
  if (!seeded.copy || awaitingServer) return seeded;
  return {
    from: data,
    copy: false,
    round: data === seeded.from ? seeded.round : seeded.round + 1,
  };
}
