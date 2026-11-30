import { setImmediate } from "node:timers/promises";
import { Lexer, type Token } from "marked";
import {
  AGENT_HISTORY_SEARCH_LIMIT,
  type AgentHistorySearchMatch,
} from "@overtchat/agent-bridge";

// How long a scan may hold the event loop before live sessions get a turn.
const SLICE_MS = 8;

// A phrase is found inside one of these, never across two of them, which is
// how a rendered paragraph, list item, or table cell bounds a match on screen.
const BLOCK_TOKENS = new Set([
  "blockquote",
  "heading",
  "list",
  "list_item",
  "paragraph",
]);

// Never shown as text.
const SKIPPED_TOKENS = new Set(["checkbox", "def", "html", "image"]);

type TableCell = { tokens: Token[] };

/** The text blocks of a Markdown reply as they read, without its syntax. */
function markdownBlocks(markdown: string): string[] {
  const blocks: string[] = [];
  let text = "";
  const flush = () => {
    if (text) blocks.push(text);
    text = "";
  };
  const visit = (token: Token) => {
    if (SKIPPED_TOKENS.has(token.type)) return;
    if (token.type === "code") {
      flush();
      if (token.text) blocks.push(token.text as string);
      return;
    }
    if (token.type === "br" || token.type === "hr" || token.type === "space") {
      flush();
      return;
    }
    if (token.type === "table") {
      flush();
      const cells = [...token.header, ...token.rows.flat()] as TableCell[];
      for (const cell of cells) {
        cell.tokens.forEach(visit);
        flush();
      }
      return;
    }
    const block = BLOCK_TOKENS.has(token.type);
    if (block) flush();
    const children =
      token.type === "list"
        ? (token.items as Token[])
        : "tokens" in token
          ? token.tokens
          : undefined;
    if (children) children.forEach(visit);
    else if ("text" in token && typeof token.text === "string") {
      // A soft line break reads as a space.
      text += token.text.replace(/\r?\n/g, " ");
    }
    if (block) flush();
  };
  new Lexer().lex(markdown).forEach(visit);
  flush();
  return blocks;
}

type Searchable = {
  /** The message's source text in lower case, to rule a message out cheaply. */
  source: string;
  blocks: () => string[];
};

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function memoize<T>(read: () => T): () => T {
  let value: { read: T } | undefined;
  return () => (value ??= { read: read() }).read;
}

/**
 * What a transcript search reads in a message: a prompt's text and a reply's
 * prose. Reasoning and tool activity are collapsed on screen and stay out.
 */
function searchable(message: unknown): Searchable | null {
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
    if (!text) return null;
    // A prompt is shown as written, as one block.
    const block = text.replace(/\r?\n/g, " ");
    return { source: block.toLowerCase(), blocks: () => [block] };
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
    if (texts.length === 0) return null;
    return {
      source: texts.join("\n").toLowerCase(),
      blocks: memoize(() => texts.flatMap(markdownBlocks)),
    };
  }
  return null;
}

// Settled messages keep their identity between searches, so each is read once
// however many queries are typed.
const searchables = new WeakMap<object, Searchable | null>();

function searchableOf(message: unknown): Searchable | null {
  if (!message || typeof message !== "object") return null;
  let known = searchables.get(message);
  if (known === undefined) {
    known = searchable(message);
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
  // Letters and digits reach the screen as they are written, so a message
  // whose source lacks one of the query's words cannot hold the query, and is
  // ruled out without reading its Markdown.
  const words = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  let truncated = false;
  let sliceStart = performance.now();
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (performance.now() - sliceStart >= SLICE_MS) {
      await setImmediate();
      sliceStart = performance.now();
    }
    const candidate = searchableOf(messages[index]);
    if (!candidate || !words.every((word) => candidate.source.includes(word))) {
      continue;
    }
    let count = 0;
    for (const block of candidate.blocks()) count += countOccurrences(block, text);
    if (count === 0) continue;
    if (matches.length === limit) {
      truncated = true;
      break;
    }
    matches.push({ index, count });
  }
  return { matches: matches.reverse(), truncated };
}
