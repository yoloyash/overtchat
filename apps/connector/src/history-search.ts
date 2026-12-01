import { setImmediate } from "node:timers/promises";
import MarkdownIt from "markdown-it";
import cjkFriendly from "markdown-it-cjk-friendly";
import {
  AGENT_HISTORY_SEARCH_LIMIT,
  type AgentHistorySearchMatch,
} from "@overtchat/agent-bridge";

// How long a scan may hold the event loop before live sessions get a turn.
const SLICE_MS = 8;

// A reply with more text or more lines than this is read as it is written.
// Reading Markdown is not interruptible, and no reply of this size is prose.
const MARKDOWN_LIMIT = 200_000;
const MARKDOWN_LINE_LIMIT = 5_000;

// Raw HTML is told apart from text so it can be left out, as a client leaves
// it out. The parser bounds its own nesting. Emphasis beside Chinese or
// Japanese punctuation is read as a client reads it.
const markdown = new MarkdownIt({ html: true }).use(cjkFriendly);

// Fences a client draws as a diagram or a preview, not as text.
const RENDERED_CODE_LANGUAGES = new Set(["mermaid", "svg", "html"]);

/**
 * The text blocks of a Markdown reply as they read, without its syntax. A
 * phrase is found inside one of them, never across two, which is how a
 * rendered paragraph, list item, or table cell bounds a match on screen.
 */
function markdownBlocks(source: string): string[] {
  const blocks: string[] = [];
  for (const token of markdown.parse(source, {})) {
    if (token.type === "fence" || token.type === "code_block") {
      const language = token.info.trim().split(/\s+/)[0]?.toLowerCase() ?? "";
      if (token.content && !RENDERED_CODE_LANGUAGES.has(language)) {
        blocks.push(token.content);
      }
      continue;
    }
    if (token.type !== "inline") continue;
    let text = "";
    for (const child of token.children ?? []) {
      if (child.type === "text" || child.type === "code_inline") {
        text += child.content;
      } else if (child.type === "softbreak") {
        // A soft line break reads as a space.
        text += " ";
      } else if (child.type === "hardbreak") {
        if (text) blocks.push(text);
        text = "";
      }
    }
    if (text) blocks.push(text);
  }
  return blocks;
}

/** A reply's blocks, or the reply as written when it cannot be read as Markdown. */
function replyBlocks(source: string): string[] {
  if (source.length > MARKDOWN_LIMIT) return [source];
  // A line ends at a line feed or at a carriage return, as the parser reads it.
  let lines = 0;
  for (let at = 0; at < source.length; at += 1) {
    const code = source.charCodeAt(at);
    if (code !== 10 && (code !== 13 || source.charCodeAt(at + 1) === 10)) continue;
    lines += 1;
    if (lines > MARKDOWN_LINE_LIMIT) return [source];
  }
  try {
    return markdownBlocks(source);
  } catch {
    return [source];
  }
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/**
 * What a transcript search reads in a message: a prompt's text and a reply's
 * prose. Reasoning and tool activity are collapsed on screen and stay out.
 */
function searchableBlocks(message: unknown): string[] | null {
  const row = record(message);
  if (!row) return null;
  if (row.role === "user") {
    const content = row.content;
    const text =
      typeof content === "string"
        ? content
        : Array.isArray(content)
          ? content
              .flatMap((part) => {
                const item = record(part);
                return item?.type === "text" && typeof item.text === "string"
                  ? [item.text]
                  : [];
              })
              .join("\n")
          : "";
    // A prompt is shown as written, as one block.
    return text ? [text.replace(/\r?\n/g, " ")] : null;
  }
  if (row.role === "assistant" && Array.isArray(row.content)) {
    const texts = row.content.flatMap((part) => {
      const item = record(part);
      return (item?.type === "text" || item?.type === "commentary") &&
        typeof item.text === "string" &&
        item.text.trim()
        ? [item.text]
        : [];
    });
    return texts.length > 0 ? texts.flatMap(replyBlocks) : null;
  }
  return null;
}

// Settled messages keep their identity between searches, so each is read once
// however many queries are typed. The blocks go when their message does.
const searchables = new WeakMap<object, string[] | null>();

function blocksOf(message: unknown): string[] | null {
  if (!message || typeof message !== "object") return null;
  let known = searchables.get(message);
  if (known === undefined) {
    known = searchableBlocks(message);
    searchables.set(message, known);
  }
  return known;
}

/** Case-insensitive, non-overlapping occurrences of `query` in `text`. */
function countOccurrences(text: string, query: string): number {
  if (!text || !query) return 0;
  const haystack = text.toLowerCase();
  const needle = query.toLowerCase();
  // Lower case changes the length of a few scripts; those compare as written.
  const folded =
    haystack.length === text.length && needle.length === query.length;
  const source = folded ? haystack : text;
  const target = folded ? needle : query;
  let count = 0;
  let cursor = source.indexOf(target);
  while (cursor !== -1) {
    count += 1;
    cursor = source.indexOf(target, cursor + target.length);
  }
  return count;
}

/**
 * The messages that hold `query`, oldest first, with how often each does.
 * Past `limit` messages the oldest are left out, as a reader steps back from
 * the newest.
 *
 * Counts are estimates: Markdown is read here as it is written, and a client
 * may render it differently, so the client corrects a count once it has
 * rendered the message.
 */
export async function searchAgentHistory(
  messages: readonly unknown[],
  query: string,
  limit = AGENT_HISTORY_SEARCH_LIMIT,
): Promise<{ matches: AgentHistorySearchMatch[]; truncated: boolean }> {
  const text = query.trim();
  const matches: AgentHistorySearchMatch[] = [];
  if (!text) return { matches, truncated: false };
  let truncated = false;
  let sliceStart = performance.now();
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (performance.now() - sliceStart >= SLICE_MS) {
      await setImmediate();
      sliceStart = performance.now();
    }
    const blocks = blocksOf(messages[index]);
    if (!blocks) continue;
    let count = 0;
    for (const block of blocks) count += countOccurrences(block, text);
    if (count === 0) continue;
    if (matches.length === limit) {
      truncated = true;
      break;
    }
    matches.push({ index, count });
  }
  return { matches: matches.reverse(), truncated };
}
