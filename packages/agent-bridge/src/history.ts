import type { AgentSessionLaunchConfig } from "./agents";

export type AgentForkContext = {
  text: string;
  /** Name for the new session, so the agent does not title it from the history. */
  title?: string;
  launchConfig: AgentSessionLaunchConfig;
};

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : {};
}

export function agentForkMessageId(message: unknown, index: number): string {
  const row = record(message);
  const id = row.overtchatTurnBoundaryId ?? row.id ?? row.messageId;
  return typeof id === "string"
    ? id
    : `history:${index}:${String(row.timestamp ?? "")}`;
}

export function agentPromptWithHistory(
  message: string,
  history?: string,
): string {
  const result = history ? `${history}\n\n${message}` : message;
  if (result.length > 200_000)
    throw new Error(
      "The message and attached history exceed the message limit.",
    );
  return result;
}

/** Closes the history a fork or a handed-off chat puts ahead of a prompt. */
export const AGENT_HISTORY_END = "--- End of prior conversation ---";
// "Conversation context" headed attached history before it named its source.
const AGENT_HISTORY_START = /^# (?:Context from |Conversation context\b)/;

/**
 * Takes a prompt sent with attached history apart again: the history, and
 * what was typed after it. A prompt without history comes back whole.
 */
export function splitAgentPromptHistory(prompt: string): {
  history: string | null;
  message: string;
} {
  if (!AGENT_HISTORY_START.test(prompt)) return { history: null, message: prompt };
  // History can hold an earlier prompt's history, so its own end is the last.
  const end = prompt.lastIndexOf(AGENT_HISTORY_END);
  if (end < 0) return { history: null, message: prompt };
  const split = end + AGENT_HISTORY_END.length;
  return {
    history: prompt.slice(0, split),
    message: prompt.slice(split).trimStart(),
  };
}

/**
 * A prompt as its author typed it, for naming and listing a session. One sent
 * with nothing typed is described by its history's heading.
 */
export function agentPromptWithoutHistory(prompt: string): string {
  const { history, message } = splitAgentPromptHistory(prompt);
  if (history === null || message) return message;
  return history.split("\n", 1)[0]!.replace(/^#\s*/, "");
}
