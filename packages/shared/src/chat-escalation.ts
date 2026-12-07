import type { UIMessage } from "ai";
import { stripCitationMarkers } from "./citations";
import { AGENT_HISTORY_MAX_CHARS } from "./agent-history";
import { readableMessageText } from "./openui";

const SESSION_NAME_MAX_CHARS = 120;

export type ChatEscalationContext =
  | { ok: true; text: string; title?: string }
  | { ok: false; reason: "message-missing" | "too-large" };

/** The chat up to a reply, as prior context for an agent's first prompt. */
export function buildChatEscalationContext(
  messages: readonly UIMessage[],
  messageId: string,
  chatTitle?: string,
): ChatEscalationContext {
  const boundary = messages.findIndex(
    (message) => message.id === messageId && message.role === "assistant",
  );
  if (boundary < 0) return { ok: false, reason: "message-missing" };

  const lines = messages.slice(0, boundary + 1).flatMap((message) => {
    if (message.role !== "user" && message.role !== "assistant") return [];
    // Citations are render-time markup; an agent reads plain text.
    const text = stripCitationMarkers(readableMessageText(message)).trim();
    if (!text) return [];
    return [`[${message.role === "user" ? "User" : "Assistant"}] ${text}`];
  });

  const title = chatTitle?.trim().slice(0, SESSION_NAME_MAX_CHARS).trim();
  const text = [
    title ? `# Context from chat: ${title}` : "# Context from a previous chat",
    "The following messages precede this escalation.",
    lines.join("\n\n"),
    "--- End of prior conversation ---",
  ].join("\n\n");
  if (text.length > AGENT_HISTORY_MAX_CHARS)
    return { ok: false, reason: "too-large" };
  return { ok: true, text, ...(title ? { title } : {}) };
}
