import {
  agentHistoryAnchor,
  splitAgentPromptHistory,
  type AgentHistorySearch,
  type AgentHistorySearchMatch,
} from "@overtchat/agent-bridge";
import { findOccurrences, markdownFindOccurrenceCount } from "@/lib/chat/find";
import type { AgentTranscriptItem } from "@/lib/agents/presentation";

/** A transcript row that find searches: a prompt or a reply's prose. */
export type AgentFindRow = {
  /** The transcript item's key, which also names its rendered row. */
  key: string;
  kind: "prompt" | "reply";
  text: string;
};

/** One occurrence of the query in the loaded transcript. */
export type AgentFindMatch = {
  key: string;
  /** The row's position among the rows find searches. */
  row: number;
  occurrence: number;
};

function promptText(message: unknown): string {
  if (!message || typeof message !== "object") return "";
  if (Reflect.get(message, "role") !== "user") return "";
  const content: unknown = Reflect.get(message, "content");
  const text =
    typeof content === "string"
      ? content
      : Array.isArray(content)
        ? content
            .flatMap((part: unknown) =>
              part &&
              typeof part === "object" &&
              Reflect.get(part, "type") === "text" &&
              typeof Reflect.get(part, "text") === "string"
                ? [Reflect.get(part, "text") as string]
                : [],
            )
            .join("\n")
        : "";
  // Attached history is folded away in the row, like other collapsed content.
  return splitAgentPromptHistory(text).message;
}

/**
 * The rows find searches, in reading order: prompts and the prose of replies.
 * Reasoning, tool activity and cards stay out, as they are collapsed or not
 * text. The reply still streaming joins when it completes.
 */
export function agentFindRows(
  items: readonly AgentTranscriptItem[],
  liveKey?: string,
): AgentFindRow[] {
  const rows: AgentFindRow[] = [];
  for (const item of items) {
    if (item.key === liveKey) continue;
    if (item.type === "assistant_text") {
      rows.push({ key: item.key, kind: "reply", text: item.text });
    } else if (item.type === "message") {
      const text = promptText(item.message);
      if (text) rows.push({ key: item.key, kind: "prompt", text });
    }
  }
  return rows;
}

/** How often `query` should occur in a row, before the row has been rendered. */
export function predictAgentFindCount(row: AgentFindRow, query: string): number {
  return row.kind === "prompt"
    ? findOccurrences(row.text.replace(/\r?\n/g, " "), query).length
    : markdownFindOccurrenceCount(row.text, query);
}

/**
 * Every match in the loaded transcript, in order. `renderedCount` replaces a
 * row's predicted count with the one found in its rendered text.
 */
export function collectAgentFindMatches(
  rows: readonly AgentFindRow[],
  query: string,
  renderedCount?: (row: AgentFindRow) => number | undefined,
): AgentFindMatch[] {
  if (!query) return [];
  const matches: AgentFindMatch[] = [];
  rows.forEach((row, position) => {
    const count = renderedCount?.(row) ?? predictAgentFindCount(row, query);
    for (let occurrence = 0; occurrence < count; occurrence += 1) {
      matches.push({ key: row.key, row: position, occurrence });
    }
  });
  return matches;
}

/**
 * Whether a search made from `searched` still describes every message older
 * than `anchor`, the loaded window. Loading older pages only narrows what is
 * unloaded, so the search keeps covering it; a new transcript, or a window
 * that shrank back, does not.
 */
export function agentFindSearchCovers(
  searched: string | null | undefined,
  anchor: string | null | undefined,
): boolean {
  const from = agentHistoryAnchor(searched);
  const window = agentHistoryAnchor(anchor);
  return (
    from !== null &&
    window !== null &&
    from.epoch === window.epoch &&
    from.before >= window.before
  );
}

/** The matches a search reported that are still in unloaded messages. */
export function unloadedAgentFindMatches(
  search: AgentHistorySearch | null | undefined,
  anchor: string | null | undefined,
): AgentHistorySearchMatch[] {
  if (!search || !agentFindSearchCovers(search.anchor, anchor)) return [];
  const before = agentHistoryAnchor(anchor)!.before;
  return search.matches.filter((match) => match.index < before);
}

/**
 * The index of the selected occurrence. When its row now holds fewer
 * occurrences, the row's last one stands in; when it holds none, the nearest
 * match in the direction the reader was moving does.
 */
export function resolveAgentFindIndex(
  matches: readonly AgentFindMatch[],
  rows: readonly AgentFindRow[],
  selection: { key: string; occurrence: number; direction: 1 | -1 },
): number {
  let fallback = -1;
  for (let index = 0; index < matches.length; index += 1) {
    const match = matches[index];
    if (match.key !== selection.key) continue;
    if (match.occurrence === selection.occurrence) return index;
    if (match.occurrence < selection.occurrence) fallback = index;
  }
  if (fallback !== -1) return fallback;
  const row = rows.findIndex(({ key }) => key === selection.key);
  if (row === -1) return -1;
  if (selection.direction === 1) {
    return matches.findIndex((match) => match.row > row);
  }
  return lastAgentFindIndexBefore(matches, row);
}

/**
 * The index of the match a step from a selected occurrence lands on: the next
 * one after it, or the last one before it, wherever the occurrence itself has
 * gone. -1 when no loaded match lies that way, and null when the selection's
 * row is not among the rows searched.
 */
export function stepAgentFindIndex(
  matches: readonly AgentFindMatch[],
  rows: readonly AgentFindRow[],
  selection: { key: string; occurrence: number },
  direction: 1 | -1,
): number | null {
  const row = rows.findIndex(({ key }) => key === selection.key);
  if (row === -1) return null;
  if (direction === 1) {
    return matches.findIndex(
      (match) =>
        match.row > row ||
        (match.row === row && match.occurrence > selection.occurrence),
    );
  }
  for (let index = matches.length - 1; index >= 0; index -= 1) {
    const match = matches[index];
    if (
      match.row < row ||
      (match.row === row && match.occurrence < selection.occurrence)
    ) {
      return index;
    }
  }
  return -1;
}

/** The last match above a row, or -1. */
export function lastAgentFindIndexBefore(
  matches: readonly AgentFindMatch[],
  row: number,
): number {
  for (let index = matches.length - 1; index >= 0; index -= 1) {
    if (matches[index].row < row) return index;
  }
  return -1;
}

/**
 * Where a new query starts: the first match at or below the top of the
 * viewport, else the closest match above it.
 */
export function initialAgentFindIndex(
  matches: readonly AgentFindMatch[],
  firstVisibleRow: number,
): number {
  if (!matches.length) return -1;
  const below = matches.findIndex((match) => match.row >= firstVisibleRow);
  return below === -1 ? matches.length - 1 : below;
}

/** How many occurrences a search reported in unloaded messages. */
export function agentFindOccurrenceTotal(
  matches: readonly AgentHistorySearchMatch[],
): number {
  return matches.reduce((total, match) => total + match.count, 0);
}

/**
 * The turn fold each hidden row sits behind, by row key, so find can open the
 * fold over a match. Rows are those of the folded transcript.
 */
export function agentFindFolds(
  transcript: readonly AgentTranscriptItem[],
): Map<string, string> {
  const folds = new Map<string, string>();
  let fold: string | null = null;
  for (const item of transcript) {
    if (item.type === "work_summary") fold = item.key;
    else if (item.type === "message") fold = null;
    else if (item.folded && fold) folds.set(item.key, fold);
  }
  return folds;
}
