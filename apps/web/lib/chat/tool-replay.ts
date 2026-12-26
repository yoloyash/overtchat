import { isToolUIPart, type UIMessage } from "ai";

function isJsonObject(value: unknown): boolean {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Makes every failed tool call in a saved conversation safe to send to a
 * model again.
 *
 * A call whose arguments were cut off, or were otherwise not a JSON object,
 * is saved with the text the model wrote. Replayed as it is, that text
 * reaches the provider as a string where the arguments belong, and a strict
 * provider then refuses every later request of the chat. Such a call is
 * replayed with empty arguments beside its saved error, which is also what
 * the model was sent for it within the turn. Arguments that are an object,
 * such as ones a tool's schema refused, are replayed unchanged.
 */
export function withReplayableToolCalls(messages: UIMessage[]): UIMessage[] {
  return messages.map((message) => {
    if (message.role !== "assistant") return message;
    let changed = false;
    const parts = message.parts.map((part) => {
      if (!isToolUIPart(part) || part.state !== "output-error") return part;
      const replayed =
        part.input ?? ("rawInput" in part ? part.rawInput : undefined);
      if (isJsonObject(replayed)) return part;
      changed = true;
      return { ...part, input: {} } as UIMessage["parts"][number];
    });
    return changed ? { ...message, parts } : message;
  });
}
