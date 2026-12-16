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

/** Where a tool result held an image, once its bytes are left out. */
function toolResultImageMarker(block: unknown): unknown | null {
  if (
    !block ||
    typeof block !== "object" ||
    Reflect.get(block, "type") !== "image"
  ) {
    return null;
  }
  // Providers put the bytes either on the block or on its `source`.
  const source = Reflect.get(block, "source");
  const holder = source && typeof source === "object" ? source : block;
  if (typeof Reflect.get(holder, "data") !== "string") return null;
  const mimeType =
    holder === block
      ? Reflect.get(block, "mimeType")
      : Reflect.get(holder, "media_type");
  return typeof mimeType === "string"
    ? { type: "image", mimeType }
    : { type: "image" };
}

/**
 * A tool can return images, which a provider carries as base64 inside the
 * result. The transcript records that each one was there and its type, never
 * its bytes: a session's transcript is sent again whenever a client opens it,
 * and a few screenshots outweigh everything else in it.
 */
export function omitToolResultImageData(content: unknown): unknown {
  if (!Array.isArray(content)) return content;
  let next: unknown[] | undefined;
  content.forEach((block, index) => {
    const marker = toolResultImageMarker(block);
    if (!marker) return;
    next ??= [...content];
    next[index] = marker;
  });
  return next ?? content;
}

function omitMessageImageData(message: unknown): unknown {
  if (
    !message ||
    typeof message !== "object" ||
    Reflect.get(message, "role") !== "toolResult"
  ) {
    return message;
  }
  const content: unknown = Reflect.get(message, "content");
  const next = omitToolResultImageData(content);
  return next === content ? message : { ...message, content: next };
}

/** Only tool results: an image a person attached is part of their message. */
export function omitTranscriptImageData(messages: unknown[]): unknown[] {
  let next: unknown[] | undefined;
  messages.forEach((message, index) => {
    const bounded = omitMessageImageData(message);
    if (bounded === message) return;
    next ??= [...messages];
    next[index] = bounded;
  });
  return next ?? messages;
}

export function omitSnapshotImageData(
  snapshot: AgentRuntimeSnapshot,
): AgentRuntimeSnapshot {
  const messages = omitTranscriptImageData(snapshot.messages);
  return messages === snapshot.messages ? snapshot : { ...snapshot, messages };
}

/** A provider event, wherever it carries a tool result or transcript rows. */
export function omitRuntimeEventImageData<
  Event extends Record<string, unknown>,
>(event: Event): Event {
  let next: Record<string, unknown> | undefined;
  const replace = (key: string, value: unknown) => {
    if (value === event[key]) return;
    next ??= { ...event };
    next[key] = value;
  };
  for (const key of ["result", "partialResult"]) {
    const result = event[key];
    if (!result || typeof result !== "object") continue;
    const content: unknown = Reflect.get(result, "content");
    const bounded = omitToolResultImageData(content);
    if (bounded !== content) replace(key, { ...result, content: bounded });
  }
  if (event.message !== undefined) {
    replace("message", omitMessageImageData(event.message));
  }
  for (const key of ["messages", "toolResults"]) {
    const rows = event[key];
    if (Array.isArray(rows)) replace(key, omitTranscriptImageData(rows));
  }
  return (next as Event | undefined) ?? event;
}

/**
 * The most text one transcript row carries, in characters. A transcript is
 * sent again whenever a client opens its session, so a single enormous tool
 * output or reply would be paid for on every open.
 */
export const AGENT_TRANSCRIPT_ROW_CHARACTERS = 256 * 1024;
/** Identifiers, names and paths are never cut. */
const UNCUT_CHARACTERS = 1024;
/** Room for the note a cut string ends with. */
const CUT_NOTE_CHARACTERS = 64;

function collectStringLengths(value: unknown, lengths: number[]): void {
  if (typeof value === "string") lengths.push(value.length);
  else if (Array.isArray(value)) {
    for (const element of value) collectStringLengths(element, lengths);
  } else if (value && typeof value === "object") {
    for (const child of Object.values(value)) {
      collectStringLengths(child, lengths);
    }
  }
}

/** The longest length every string can keep for the row to fit `available`. */
function sharedLength(lengths: readonly number[], available: number): number {
  let low = 0;
  let high = lengths.reduce((longest, value) => Math.max(longest, value), 0);
  while (low < high) {
    const length = Math.ceil((low + high) / 2);
    const total = lengths.reduce(
      (sum, value) => sum + Math.min(value, length),
      0,
    );
    if (total <= available) low = length;
    else high = length - 1;
  }
  return low;
}

function cutStrings(value: unknown, length: number): unknown {
  if (typeof value === "string") {
    // A string that was cut before is its length plus a note, and stays.
    return value.length > length + CUT_NOTE_CHARACTERS
      ? `${value.slice(0, length)}\n… [${value.length - length} characters truncated]`
      : value;
  }
  if (Array.isArray(value)) {
    let next: unknown[] | undefined;
    value.forEach((element, index) => {
      const cut = cutStrings(element, length);
      if (cut === element) return;
      next ??= [...value];
      next[index] = cut;
    });
    return next ?? value;
  }
  if (value && typeof value === "object") {
    let next: Record<string, unknown> | undefined;
    for (const [key, child] of Object.entries(value)) {
      const cut = cutStrings(child, length);
      if (cut === child) continue;
      next ??= { ...value };
      next[key] = cut;
    }
    return next ?? value;
  }
  return value;
}

/**
 * A row within its limit is returned as it is. Over it, the longest strings
 * are cut to one shared length, each ending with a note of what was left out,
 * so a row with one huge output keeps its other fields whole. Limiting a row
 * again changes nothing. This bounds long text, not a row made of very many
 * short strings.
 *
 * What a person sent is never cut: their message can carry attached history
 * whose end marker has to survive.
 */
export function limitTranscriptRow<Row>(row: Row): Row {
  if (!row || typeof row !== "object") return row;
  if (Reflect.get(row, "role") === "user") return row;
  const lengths: number[] = [];
  collectStringLengths(row, lengths);
  const total = lengths.reduce((sum, length) => sum + length, 0);
  if (total <= AGENT_TRANSCRIPT_ROW_CHARACTERS) return row;
  const notes =
    CUT_NOTE_CHARACTERS *
    lengths.filter((length) => length > UNCUT_CHARACTERS).length;
  const length = Math.max(
    UNCUT_CHARACTERS,
    sharedLength(lengths, AGENT_TRANSCRIPT_ROW_CHARACTERS - notes),
  );
  return cutStrings(row, length) as Row;
}

export function limitTranscriptRows(messages: unknown[]): unknown[] {
  let next: unknown[] | undefined;
  messages.forEach((message, index) => {
    const limited = limitTranscriptRow(message);
    if (limited === message) return;
    next ??= [...messages];
    next[index] = limited;
  });
  return next ?? messages;
}

export function limitSnapshotRows(
  snapshot: AgentRuntimeSnapshot,
): AgentRuntimeSnapshot {
  const messages = limitTranscriptRows(snapshot.messages);
  return messages === snapshot.messages ? snapshot : { ...snapshot, messages };
}

/**
 * Limits the rows a provider event settles: a finished message, a finished
 * tool result, a replaced history. Text still streaming is left alone, since
 * a row that is cut again on every update could no longer be sent as the
 * characters added to it.
 */
export function limitRuntimeEventRows<Event extends Record<string, unknown>>(
  event: Event,
): Event {
  let next: Record<string, unknown> | undefined;
  const replace = (key: string, value: unknown) => {
    if (value === event[key]) return;
    next ??= { ...event };
    next[key] = value;
  };
  if (event.type === "tool_execution_end") {
    replace("result", limitTranscriptRow(event.result));
  }
  if (event.type !== "message_start" && event.type !== "message_update") {
    if (event.message !== undefined) {
      replace("message", limitTranscriptRow(event.message));
    }
    for (const key of ["messages", "toolResults"]) {
      const rows = event[key];
      if (Array.isArray(rows)) replace(key, limitTranscriptRows(rows));
    }
  }
  return (next as Event | undefined) ?? event;
}
