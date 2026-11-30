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
  matchText,
  textHasWord,
  textMatchRanges,
  textMatchWords,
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
 * Names are recalled from memory, so a search forgives scattered letters and
 * misspellings in them.
 */
export const AGENT_SESSION_NAME_MATCH: TextMatchOptions = {
  subsequence: true,
  typos: true,
};

/**
 * Messages are prose. A misspelled word is still found, but letters in order
 * would be found in almost any long enough text.
 */
export const AGENT_SESSION_TEXT_MATCH: TextMatchOptions = { typos: true };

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

/** Whether every word is in a session's title, messages, or setup. */
function sessionMatches<G extends AgentSearchGroup>(
  entry: AgentAttentionEntry<G>,
  words: readonly string[],
  t: TFunction,
): boolean {
  const { item, group } = entry;
  const { session } = item;
  const fields = (texts: (string | null | undefined)[]) =>
    texts.filter((text): text is string => !!text).map(matchText);
  const names = fields([
    agentSessionDisplayTitle(session),
    group.name,
    hostLabel(group, t),
    agentProviderMetadata(item.provider).label,
  ]);
  const texts = fields([
    session.firstMessage,
    session.lastTurn?.preview,
    session.lastTurn?.error,
    session.attention?.title,
    session.attention?.detail,
    group.path,
  ]);
  return words.every(
    (word) =>
      names.some((name) => textHasWord(word, name, AGENT_SESSION_NAME_MATCH)) ||
      texts.some((text) => textHasWord(word, text, AGENT_SESSION_TEXT_MATCH)),
  );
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
    for (const item of group.sessions) {
      if (search.provider && item.provider !== search.provider) continue;
      const entry: AgentAttentionEntry<G> = {
        item,
        group,
        state: agentSessionState(item.session),
        since: agentSessionActivityAt(item.session),
      };
      if (words.length > 0 && !sessionMatches(entry, words, t)) continue;
      results.push(entry);
    }
  }
  const time =
    search.sort === "created"
      ? agentSessionCreatedAt
      : (entry: AgentAttentionEntry<G>) => entry.since;
  return results.sort((left, right) => time(right) - time(left));
}

export type AgentSessionSnippet = {
  text: string;
  /** Which part of the session this is, for the row to colour a request or a failure. */
  kind: "attention" | "error" | "reply" | "prompt";
  /** Where the search's words are in the text. */
  marks: TextMatchRange[];
};

/**
 * What a history row says under its setup: what the session is asking, why it
 * failed, or how it last replied. A search that found its words elsewhere in
 * the session shows that text instead, so the row shows why it is listed.
 */
export function agentSessionSnippet(
  entry: AgentAttentionEntry<AgentSearchGroup>,
  query: string,
  t: TFunction,
): AgentSessionSnippet | null {
  const { session } = entry.item;
  const found = (text: string) => textMatchRanges(query, text, AGENT_SESSION_TEXT_MATCH);
  const part = (kind: AgentSessionSnippet["kind"], text: string | null | undefined) =>
    text ? { text, kind, marks: found(text) } : null;
  const attention = part("attention", session.attention && attentionText(session.attention));
  const error = part("error", session.lastTurn?.error);
  const reply = part("reply", session.lastTurn?.preview);
  const prompt = part(
    "prompt",
    // A session named after its first message already shows it as the title.
    session.firstMessage !== agentSessionDisplayTitle(session) ? session.firstMessage : null,
  );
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
  if (usual?.marks.length) return usual;
  const words = textMatchWords(query);
  let best: AgentSessionSnippet | null = null;
  let bestCount = 0;
  for (const candidate of [attention, error, reply, prompt]) {
    if (!candidate?.marks.length) continue;
    const text = matchText(candidate.text);
    const count = words.filter((word) =>
      textHasWord(word, text, AGENT_SESSION_TEXT_MATCH),
    ).length;
    if (count > bestCount) {
      best = candidate;
      bestCount = count;
    }
  }
  return best ?? usual;
}
