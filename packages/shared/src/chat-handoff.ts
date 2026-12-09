import type { UIMessage } from "ai";
import { stripCitationMarkers } from "./citations";
import { AGENT_HISTORY_MAX_CHARS } from "./agent-history";
import { readableMessageText } from "./openui";

const SESSION_NAME_MAX_CHARS = 120;
const OMITTED = "[Earlier messages omitted]";
const TRUNCATED = "[Message truncated]";
const SEPARATOR = "\n\n";

export type ChatHandoffContext =
  | { ok: true; text: string; title?: string }
  | { ok: false; reason: "message-missing" };

/** Keeps the start and end of a message that alone exceeds the budget. */
function truncateMiddle(text: string, budget: number): string {
  const marker = `${SEPARATOR}${TRUNCATED}${SEPARATOR}`;
  const keep = Math.max(0, budget - marker.length);
  const head = Math.ceil(keep / 2);
  return `${text.slice(0, head).trimEnd()}${marker}${text
    .slice(text.length - (keep - head))
    .trimStart()}`;
}

/**
 * The chat up to a reply, as prior context for an agent's first prompt. A chat
 * too long to attach keeps its newest messages, which the agent needs most,
 * and says that earlier ones were left out.
 */
export function buildChatHandoffContext(
  messages: readonly UIMessage[],
  messageId: string,
  chatTitle?: string,
): ChatHandoffContext {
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
  const header = [
    title ? `# Context from chat: ${title}` : "# Context from a previous chat",
    "The following messages precede this handoff.",
  ];
  const footer = "--- End of prior conversation ---";
  const wrap = (body: string[]) => [...header, ...body, footer].join(SEPARATOR);

  let text = wrap(lines);
  if (text.length > AGENT_HISTORY_MAX_CHARS) {
    let budget =
      AGENT_HISTORY_MAX_CHARS - wrap([OMITTED]).length - SEPARATOR.length;
    const kept: string[] = [];
    for (let index = lines.length - 1; index >= 0; index -= 1) {
      const line = lines[index]!;
      const cost = line.length + (kept.length > 0 ? SEPARATOR.length : 0);
      if (cost > budget) {
        if (kept.length === 0) kept.push(truncateMiddle(line, budget));
        break;
      }
      kept.unshift(line);
      budget -= cost;
    }
    text = wrap([OMITTED, ...kept]);
  }
  return { ok: true, text, ...(title ? { title } : {}) };
}
