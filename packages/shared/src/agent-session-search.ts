import type { TFunction } from "i18next";
import {
  agentProviderMetadata,
  type AgentConnectionListItem,
  type AgentProviderId,
  type AgentSessionListItem,
} from "@overtchat/agent-bridge";
import {
  agentSessionActivityAt,
  agentSessionDisplayTitle,
  agentSessionState,
  type AgentAttentionEntry,
  type AgentAttentionGroup,
} from "./agent-attention";
import {
  foldText,
  matchText,
  mergeTextMatchRanges,
  textHasWord,
  textMatchRanges,
  textMatchWords,
  textWordRanges,
  type FoldedText,
  type TextMatchOptions,
  type TextMatchRange,
} from "./text-match";

export type AgentSessionSort = "activity" | "created";

export type AgentSessionSearch = {
  query: string;
  /** A machine's name, or null for every machine. */
  host: string | null;
  /** A folder name, or null for every folder. */
  workspace: string | null;
  provider: AgentProviderId | null;
  sort: AgentSessionSort;
};

/** A folder as the search reads it; clients add their own fields. */
export type AgentSearchGroup = AgentAttentionGroup & {
  name: string;
  path: string;
  host: Pick<AgentConnectionListItem["host"], "name" | "sshAlias">;
};

/**
 * A name is recalled from memory, so a search forgives scattered letters and
 * misspellings in a session's title and its folder's name. Everything else is
 * found as written: prose holds enough words that a loose match finds most of
 * it, and the agent and machine are a handful of fixed labels.
 */
const NAME_MATCH: TextMatchOptions = { subsequence: true, typos: true };

// A session without a name is titled by its first message, which can run to
// pages. Only its opening is read as a name; a row shows no more of it.
const NAME_LENGTH = 120;

/** How a machine is named everywhere: its SSH alias, else its name. */
function hostLabel(group: AgentSearchGroup, t: TFunction): string {
  return group.host.sshAlias || group.host.name || t("connections.hosts.thisServer");
}

/**
 * Each machine with sessions, by name, in list order. Every agent on a
 * machine has its own host row, so rows cannot tell machines apart; names
 * can, and two machines named alike are filtered together, like folders.
 */
export function agentSessionHosts(
  groups: readonly AgentSearchGroup[],
  t: TFunction,
): string[] {
  const hosts: string[] = [];
  for (const group of groups) {
    if (group.sessions.length === 0) continue;
    const label = hostLabel(group, t);
    if (!hosts.includes(label)) hosts.push(label);
  }
  return hosts;
}

/** The folders with sessions on the machine, or on every machine, by name. */
export function agentSessionWorkspaces(
  groups: readonly AgentSearchGroup[],
  host: string | null,
  t: TFunction,
): string[] {
  const names = new Set<string>();
  for (const group of groups) {
    if (group.sessions.length === 0) continue;
    if (host && hostLabel(group, t) !== host) continue;
    names.add(group.name);
  }
  return [...names].sort((left, right) => left.localeCompare(right));
}

/** The agents with sessions in the folder on the machine, or wider when either is null. */
export function agentSessionProviders(
  groups: readonly AgentSearchGroup[],
  host: string | null,
  workspace: string | null,
  t: TFunction,
): AgentProviderId[] {
  const providers = new Set<AgentProviderId>();
  for (const group of groups) {
    if (host && hostLabel(group, t) !== host) continue;
    if (workspace && group.name !== workspace) continue;
    for (const item of group.sessions) providers.add(item.provider);
  }
  return [...providers].sort();
}

/** What a waiting session asks, on one line: its request, then the detail. */
function attentionText(
  attention: NonNullable<AgentSessionListItem["attention"]>,
): string {
  return [attention.title, attention.detail].filter(Boolean).join(" · ");
}

type SessionTexts = {
  /** The opening of the title, read as a name. */
  name: FoldedText | null;
  /** Everything the session says, read as written. */
  written: FoldedText[];
};

// A session keeps its identity between keystrokes, so its text is prepared
// once however much is typed.
const sessionTexts = new WeakMap<AgentSessionListItem, SessionTexts>();

function textsOf(session: AgentSessionListItem): SessionTexts {
  let texts = sessionTexts.get(session);
  if (!texts) {
    const title = agentSessionDisplayTitle(session);
    texts = {
      name: title ? foldText(title.slice(0, NAME_LENGTH)) : null,
      written: [
        session.name,
        session.firstMessage,
        session.lastTurn?.preview,
        session.lastTurn?.error,
        session.attention?.title,
        session.attention?.detail,
      ]
        .filter((text): text is string => !!text)
        .map(foldText),
    };
    sessionTexts.set(session, texts);
  }
  return texts;
}

/** A folder's own text, prepared once for all its sessions. */
type GroupTexts = { name: FoldedText; host: FoldedText; path: FoldedText };

function groupTexts(group: AgentSearchGroup, t: TFunction): GroupTexts {
  return {
    name: foldText(group.name),
    host: foldText(hostLabel(group, t)),
    path: foldText(group.path),
  };
}

/**
 * Where a word was found, closest first: in the title as written; in the
 * folder, agent or machine as written; in what the session says; or in the
 * title or folder read loosely, which is a guess at what was meant.
 */
const TITLE = 0;
const SETUP = 1;
const SAID = 2;
const LOOSELY = 3;

type SessionMatch = {
  /** How its loosest word was found. */
  rank: number;
  /** Whether a word was found only in what the session says. */
  said: boolean;
};

/**
 * How a session holds the words, or null when one of them is nowhere in its
 * title, messages, or setup. A word found as written is never read loosely.
 */
function sessionMatch(
  item: AgentSearchGroup["sessions"][number],
  folder: GroupTexts,
  words: readonly string[],
): SessionMatch | null {
  const match: SessionMatch = { rank: TITLE, said: false };
  // With nothing typed every session is listed, and none has its text read.
  if (words.length === 0) return match;
  const session = textsOf(item.session);
  const provider = agentProviderMetadata(item.provider).label;
  for (const word of words) {
    let rank: number;
    if (session.name && textHasWord(word, session.name)) {
      rank = TITLE;
    } else if (
      textHasWord(word, folder.name) ||
      textHasWord(word, folder.host) ||
      textHasWord(word, provider)
    ) {
      rank = SETUP;
    } else if (
      session.written.some((text) => textHasWord(word, text)) ||
      textHasWord(word, folder.path)
    ) {
      rank = SAID;
      match.said = true;
    } else if (
      (session.name && textHasWord(word, session.name, NAME_MATCH)) ||
      textHasWord(word, folder.name, NAME_MATCH)
    ) {
      rank = LOOSELY;
    } else {
      return null;
    }
    match.rank = Math.max(match.rank, rank);
  }
  return match;
}

/** When a session started, falling back to its latest activity. */
export function agentSessionCreatedAt(
  entry: AgentAttentionEntry<AgentSearchGroup>,
): number {
  return entry.item.session.createdAt ?? agentSessionActivityAt(entry.item.session);
}

/** Sessions matching a search, newest first by the chosen sort. */
export function searchAgentSessions<G extends AgentSearchGroup>(
  groups: readonly G[],
  search: AgentSessionSearch,
  t: TFunction,
): AgentAttentionEntry<G>[] {
  const words = textMatchWords(search.query);
  const results: AgentAttentionEntry<G>[] = [];
  for (const group of groups) {
    if (search.host && hostLabel(group, t) !== search.host) continue;
    if (search.workspace && group.name !== search.workspace) continue;
    const folder = words.length > 0 ? groupTexts(group, t) : null;
    for (const item of group.sessions) {
      if (item.session.archivedAt != null && !words.length) continue;
      if (search.provider && item.provider !== search.provider) continue;
      if (folder && !sessionMatch(item, folder, words)) continue;
      results.push({
        item,
        group,
        state: agentSessionState(item.session),
        since: agentSessionActivityAt(item.session),
      });
    }
  }
  const time =
    search.sort === "created"
      ? agentSessionCreatedAt
      : (entry: AgentAttentionEntry<G>) => entry.since;
  return results.sort((left, right) => time(right) - time(left));
}

export type RankedAgentSession<G extends AgentSearchGroup> = AgentAttentionEntry<G> & {
  /** Whether a word was found only in what the session says, not in its names. */
  said: boolean;
};

/**
 * Sessions for a switcher, where the first row is the one Enter opens: the
 * closest match first. A session whose title holds the words as written comes
 * first, then one whose folder, agent or machine does, then one found through
 * its messages, then one whose names only resemble the words; within each,
 * the most recently active leads. How far into a name a word sits does not
 * count, so rows do not trade places as a word is typed out. An empty query
 * lists every session by activity.
 */
export function rankAgentSessions<G extends AgentSearchGroup>(
  groups: readonly G[],
  query: string,
  t: TFunction,
): RankedAgentSession<G>[] {
  const words = textMatchWords(query);
  const results: (RankedAgentSession<G> & { rank: number })[] = [];
  for (const group of groups) {
    const folder = groupTexts(group, t);
    for (const item of group.sessions) {
      if (item.session.archivedAt != null && !words.length) continue;
      const match = sessionMatch(item, folder, words);
      if (!match) continue;
      results.push({
        item,
        group,
        state: agentSessionState(item.session),
        since: agentSessionActivityAt(item.session),
        ...match,
      });
    }
  }
  return results.sort(
    (left, right) => left.rank - right.rank || right.since - left.since,
  );
}

/**
 * Where a search's words are in a line a row shows, for marking them. A word
 * is marked where the line holds it as written, else where the name in the
 * line holds it loosely: the session's title or its folder, which is what the
 * search reads that way. `name.at` is where the name starts in the line.
 */
export function agentSessionLineMarks(
  query: string,
  line: string,
  name: { text: string; at: number } | null,
): TextMatchRange[] {
  const text = matchText(line);
  const loose = name ? matchText(name.text) : null;
  const found: TextMatchRange[] = [];
  for (const word of textMatchWords(query)) {
    const written = textWordRanges(word, text);
    if (written) {
      found.push(...written);
    } else if (name && loose) {
      for (const range of textWordRanges(word, loose, NAME_MATCH) ?? []) {
        found.push({ start: range.start + name.at, end: range.end + name.at });
      }
    }
  }
  return mergeTextMatchRanges(found);
}

/** Where a search's words are in a session's title. */
export function agentSessionTitleMarks(query: string, title: string): TextMatchRange[] {
  return agentSessionLineMarks(query, title, {
    text: title.slice(0, NAME_LENGTH),
    at: 0,
  });
}

export type AgentSessionSnippet = {
  text: string;
  /** Which part of the session this is, for the row to colour a request or a failure. */
  kind: "attention" | "error" | "reply" | "prompt";
  /** Where the search's words are in the text. */
  marks: TextMatchRange[];
};

// How far into a text its first mark may sit and still be in the lines a row shows.
const SNIPPET_LEAD = 60;
// How much of the text before a mark is kept when it is cut to start near it.
const SNIPPET_CONTEXT = 30;

/** The text from a little before its first mark, so a row's few lines show the mark. */
function fromFirstMark(snippet: AgentSessionSnippet): AgentSessionSnippet {
  const first = snippet.marks[0];
  if (!first || first.start <= SNIPPET_LEAD) return snippet;
  const space = snippet.text.indexOf(" ", first.start - SNIPPET_CONTEXT);
  const cut = space !== -1 && space < first.start ? space + 1 : first.start;
  return {
    ...snippet,
    text: `…${snippet.text.slice(cut)}`,
    marks: snippet.marks.map(({ start, end }) => ({
      start: start - cut + 1,
      end: end - cut + 1,
    })),
  };
}

/**
 * What a history row says under its setup: what the session is asking, why it
 * failed, or how it last replied. A search that found its words elsewhere in
 * the session shows that text instead, from where the words are, so the row
 * shows why it is listed.
 */
export function agentSessionSnippet(
  entry: AgentAttentionEntry<AgentSearchGroup>,
  query: string,
  t: TFunction,
): AgentSessionSnippet | null {
  const { session } = entry.item;
  const part = (kind: AgentSessionSnippet["kind"], text: string | null | undefined) =>
    text ? { text, kind, marks: textMatchRanges(query, text) } : null;
  const attention = part("attention", session.attention && attentionText(session.attention));
  const error = part("error", session.lastTurn?.error);
  const reply = part("reply", session.lastTurn?.preview);
  const opening = part("prompt", session.firstMessage);
  // A session named after its first message already shows it as the title.
  const titled = session.firstMessage === agentSessionDisplayTitle(session);
  const prompt = titled ? null : opening;
  const usual =
    attention ??
    (entry.state === "failed"
      ? (error ?? {
          text: t("agents.history.lastTurnFailed"),
          kind: "error" as const,
          // Not the session's own words, so a search never finds them here.
          marks: [],
        })
      : (reply ?? prompt));
  if (usual?.marks.length) return fromFirstMark(usual);
  const words = textMatchWords(query);
  let best: AgentSessionSnippet | null = null;
  let bestCount = 0;
  // The title is one line, so words further into a first message show here.
  const beyondTitle =
    titled && opening?.marks.length && opening.marks[0].start > SNIPPET_LEAD
      ? opening
      : null;
  for (const candidate of [attention, error, reply, prompt, beyondTitle]) {
    if (!candidate?.marks.length) continue;
    const text = foldText(candidate.text);
    const count = words.filter((word) => textHasWord(word, text)).length;
    if (count > bestCount) {
      best = candidate;
      bestCount = count;
    }
  }
  return best ? fromFirstMark(best) : usual;
}
