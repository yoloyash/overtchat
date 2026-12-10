import { AGENT_HISTORY_END } from "@overtchat/agent-bridge";
import type { UIMessage } from "ai";
import { stripCitationMarkers } from "./citations";
import { isOpenUIToolPart, readableMessageText } from "./openui";

const SESSION_NAME_MAX_CHARS = 120;
/**
 * Smaller than what an agent fork may attach: a chat is background for a new
 * task, and the agent's first prompt should leave room to work in.
 */
export const CHAT_HANDOFF_MAX_CHARS = 100_000;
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

const TOOL_INPUT_MAX_CHARS = 200;

/** One line for a tool the chat model called: its name and what it was given. */
function toolCallLine(part: UIMessage["parts"][number]): string | null {
  if (isOpenUIToolPart(part)) return null;
  const name =
    part.type === "dynamic-tool"
      ? part.toolName
      : part.type.startsWith("tool-")
        ? part.type.slice("tool-".length)
        : null;
  if (!name) return null;
  const input: unknown = Reflect.get(part, "input");
  let summary = "";
  try {
    summary = (
      typeof input === "string" ? input : (JSON.stringify(input) ?? "")
    )
      .replace(/\s+/g, " ")
      .trim();
  } catch {
    // An input that cannot be written out is left off the line.
  }
  if (summary.length > TOOL_INPUT_MAX_CHARS)
    summary = `${summary.slice(0, TOOL_INPUT_MAX_CHARS - 1)}…`;
  return summary ? `[Tool: ${name}] ${summary}` : `[Tool: ${name}]`;
}

/**
 * A message as an agent reads it: its text, with each tool call in its place
 * as one line. Tool results stay behind; the reply already says what they held.
 */
function handoffMessageText(message: UIMessage): string {
  const blocks: string[] = [];
  let run: UIMessage["parts"] = [];
  const flush = () => {
    const text = readableMessageText({ parts: run }).trim();
    if (text) blocks.push(text);
    run = [];
  };
  for (const part of message.parts) {
    const line = toolCallLine(part);
    if (line === null) run.push(part);
    else {
      flush();
      blocks.push(line);
    }
  }
  flush();
  return blocks.join("\n");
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
    const text = stripCitationMarkers(handoffMessageText(message)).trim();
    if (!text) return [];
    return [`[${message.role === "user" ? "User" : "Assistant"}] ${text}`];
  });

  const title = chatTitle?.trim().slice(0, SESSION_NAME_MAX_CHARS).trim();
  const header = [
    title ? `# Context from chat: ${title}` : "# Context from a previous chat",
    "The following messages precede this handoff.",
  ];
  const wrap = (body: string[]) =>
    [...header, ...body, AGENT_HISTORY_END].join(SEPARATOR);

  let text = wrap(lines);
  if (text.length > CHAT_HANDOFF_MAX_CHARS) {
    let budget =
      CHAT_HANDOFF_MAX_CHARS - wrap([OMITTED]).length - SEPARATOR.length;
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
