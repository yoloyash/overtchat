import type { AgentRuntimeCursor, AgentRuntimeSnapshot } from "./agents";
import { agentForkMessageId } from "./history";

/** Older transcript data is paged separately from live synchronization. */
export const AGENT_HISTORY_PAGE_SIZE = 10;

function pageStart(messages: unknown[], end: number): number {
  let turns = 0;
  for (let index = end - 1; index >= 0; index--) {
    const message = messages[index];
    if (
      message &&
      typeof message === "object" &&
      Reflect.get(message, "role") === "user" &&
      ++turns === AGENT_HISTORY_PAGE_SIZE
    ) {
      const turn = Reflect.get(message, "overtchatTurnId");
      let start = index;
      if (typeof turn === "string")
        while (
          start > 0 &&
          messages[start - 1] &&
          typeof messages[start - 1] === "object" &&
          Reflect.get(messages[start - 1] as object, "overtchatTurnId") === turn
        )
          start--;
      return start;
    }
  }
  return 0;
}
export type AgentHistoryPage = {
  sessionId: string;
  cursor: AgentRuntimeCursor;
  anchor: string;
  messages: unknown[];
  beforeCursor: string | null;
};

function historyCursor(
  snapshot: AgentRuntimeSnapshot,
  epoch: string,
  before: number,
): string | null {
  return before > 0
    ? JSON.stringify({
        epoch,
        before,
        id: agentForkMessageId(snapshot.messages[before], before),
      })
    : null;
}

export function windowAgentSnapshot(
  snapshot: AgentRuntimeSnapshot,
  epoch: string,
): AgentRuntimeSnapshot {
  const start = pageStart(snapshot.messages, snapshot.messages.length);
  if (start === 0) return snapshot;
  return {
    ...snapshot,
    messages: snapshot.messages.slice(start),
    history: { beforeCursor: historyCursor(snapshot, epoch, start) },
  };
}

/** Where an older-history anchor points, once it is known to fit this transcript. */
function anchoredHistoryEnd(
  snapshot: AgentRuntimeSnapshot,
  cursor: AgentRuntimeCursor,
  anchor: string,
): number {
  let value: { epoch?: unknown; before?: unknown; id?: unknown } | null = null;
  try {
    const parsed: unknown = JSON.parse(anchor);
    if (parsed && typeof parsed === "object") value = parsed;
  } catch {
    // Not an anchor this connector wrote.
  }
  if (
    !value ||
    value.epoch !== cursor.epoch ||
    !Number.isSafeInteger(value.before) ||
    Number(value.before) < 1 ||
    Number(value.before) >= snapshot.messages.length ||
    value.id !==
      agentForkMessageId(
        snapshot.messages[Number(value.before)],
        Number(value.before),
      )
  ) {
    throw new Error(
      "Agent history changed. Reopen the session to load older messages.",
    );
  }
  return Number(value.before);
}

export function agentHistoryPage(
  snapshot: AgentRuntimeSnapshot,
  cursor: AgentRuntimeCursor,
  anchor: string,
): AgentHistoryPage {
  const end = anchoredHistoryEnd(snapshot, cursor, anchor);
  const start = pageStart(snapshot.messages, end);
  return {
    sessionId: snapshot.sessionId,
    cursor,
    anchor,
    messages: snapshot.messages.slice(start, end),
    beforeCursor: historyCursor(snapshot, cursor.epoch, start),
  };
}

export function isAgentHistoryPage(value: unknown): value is AgentHistoryPage {
  if (!value || typeof value !== "object") return false;
  const p = value as AgentHistoryPage;
  return (
    typeof p.sessionId === "string" &&
    typeof p.anchor === "string" &&
    Array.isArray(p.messages) &&
    (p.beforeCursor === null || typeof p.beforeCursor === "string") &&
    !!p.cursor &&
    typeof p.cursor.epoch === "string" &&
    Number.isSafeInteger(p.cursor.sequence) &&
    p.cursor.sequence >= 0
  );
}

/** Longest query a transcript search accepts, in characters. */
export const AGENT_HISTORY_SEARCH_QUERY_LENGTH = 200;
/** Most messages one transcript search reports. */
export const AGENT_HISTORY_SEARCH_LIMIT = 2_000;

/** A message older than the loaded transcript that holds the query. */
export type AgentHistorySearchMatch = {
  /** The message's position in the complete transcript. */
  index: number;
  /**
   * How often the query occurs in it. An estimate from the message's source:
   * only a client that has rendered the message knows the exact number.
   */
  count: number;
};

/** Where a query occurs in the transcript a client has not loaded. */
export type AgentHistorySearch = {
  sessionId: string;
  cursor: AgentRuntimeCursor;
  anchor: string;
  /** Oldest first. */
  matches: AgentHistorySearchMatch[];
  /** More messages matched than are reported; the oldest are left out. */
  truncated: boolean;
};

/** The messages older than an anchor, for a search of what a client has not loaded. */
export function agentHistoryBefore(
  snapshot: AgentRuntimeSnapshot,
  cursor: AgentRuntimeCursor,
  anchor: string,
): unknown[] {
  return snapshot.messages.slice(0, anchoredHistoryEnd(snapshot, cursor, anchor));
}

/** The transcript an older-history anchor belongs to, and where it points. */
export function agentHistoryAnchor(
  anchor: string | null | undefined,
): { epoch: string; before: number } | null {
  if (!anchor) return null;
  try {
    const value = JSON.parse(anchor) as { epoch?: unknown; before?: unknown };
    return typeof value?.epoch === "string" &&
      Number.isSafeInteger(value.before) &&
      Number(value.before) > 0
      ? { epoch: value.epoch, before: Number(value.before) }
      : null;
  } catch {
    return null;
  }
}

/**
 * How many messages lie before a snapshot's loaded window, which is also the
 * transcript position of its first loaded message.
 */
export function agentHistoryOffset(snapshot: AgentRuntimeSnapshot): number {
  return agentHistoryAnchor(snapshot.history?.beforeCursor)?.before ?? 0;
}

export function isAgentHistorySearch(
  value: unknown,
): value is AgentHistorySearch {
  if (!value || typeof value !== "object") return false;
  const search = value as AgentHistorySearch;
  return (
    typeof search.sessionId === "string" &&
    typeof search.anchor === "string" &&
    typeof search.truncated === "boolean" &&
    !!search.cursor &&
    typeof search.cursor.epoch === "string" &&
    Number.isSafeInteger(search.cursor.sequence) &&
    search.cursor.sequence >= 0 &&
    Array.isArray(search.matches) &&
    search.matches.every(
      (match, position) =>
        !!match &&
        Number.isSafeInteger(match.index) &&
        match.index >= 0 &&
        Number.isSafeInteger(match.count) &&
        match.count > 0 &&
        (position === 0 || match.index > search.matches[position - 1].index),
    )
  );
}
