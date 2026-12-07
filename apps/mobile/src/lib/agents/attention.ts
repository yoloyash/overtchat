import type { TFunction } from "i18next";
import {
  agentProviderMetadata,
  type AgentSessionListItem,
} from "@overtchat/agent-bridge";
import {
  AGENT_ATTENTION_SECTIONS,
  archivedAgentSessions,
  agentAttentionSectionLabel,
  agentAttentionSections,
  formatAgentSessionAge,
  formatAgentWorkingTime,
  mostUrgentAgentSessionState,
  pinnedAgentSessions,
  type AgentAttentionEntry,
  type AgentSessionState,
} from "@overtchat/shared/agent-attention";
import {
  agentHostLabel,
  sessionTitle,
  type WorkspaceGroup,
} from "@/lib/agents/workspaces";

export type AgentAttentionItem = AgentAttentionEntry<WorkspaceGroup>;

/** How the drawer lists sessions: by what they need, or by folder. */
export type AgentDrawerGrouping = "status" | "workspace";

/** Only Done is shortened; every other group lists each session. */
export const AGENT_SESSION_PREVIEW_COUNT = 7;

/**
 * Where a row is listed: among every workspace, where the second line names
 * the workspace, or under its own workspace, where it names the agent.
 */
export type AgentSessionRowContext = "all" | "workspace";

/** What a waiting session asks, on one line: its request, then the detail. */
export function agentAttentionText(
  attention: NonNullable<AgentSessionListItem["attention"]>,
): string {
  return [attention.title, attention.detail].filter(Boolean).join(" · ");
}

/** The second line of a row: what the session is asking, or where it runs. */
export function agentSessionRowMeta(
  entry: AgentAttentionItem,
  context: AgentSessionRowContext,
  t: TFunction,
): string {
  const { item, group } = entry;
  const { attention } = item.session;
  if (attention) return agentAttentionText(attention);
  return context === "all"
    ? `${group.name} · ${agentHostLabel(group.host, t)}`
    : agentProviderMetadata(item.provider).label;
}

/** How long a session has been working, or how long ago it last changed. */
export function agentSessionRowTime(
  entry: AgentAttentionItem,
  now: number,
  t: TFunction,
  locale: string,
): string {
  return entry.state === "working"
    ? formatAgentWorkingTime(now - entry.since, t)
    : formatAgentSessionAge(entry.since, now, t, locale);
}

export function agentSessionRowTitle(entry: AgentAttentionItem, t: TFunction): string {
  const { session } = entry.item;
  const title = sessionTitle(session, t);
  return session.archivedAt == null ? title : `${title} · ${t("agents.session.archived")}`;
}

/** The key the Pinned group folds under, beside the status and folder keys. */
export const AGENT_PINNED_GROUP_KEY = "pinned";

export type AgentDrawerEntry =
  | { kind: "archive"; key: string; label: string; collapsed: boolean }
  | { kind: "pinned"; key: string; label: string; collapsed: boolean }
  | {
      kind: "group";
      key: string;
      label: string;
      state: AgentSessionState;
      collapsed: boolean;
    }
  | {
      kind: "workspace";
      key: string;
      group: WorkspaceGroup;
      /** The most urgent state among the folder's sessions. */
      state: AgentSessionState;
      collapsed: boolean;
    }
  | {
      kind: "session";
      key: string;
      entry: AgentAttentionItem;
      context: AgentSessionRowContext;
    }
  | { kind: "more"; key: string; hidden: number; expanded: boolean }
  | { kind: "empty"; key: string; text: string };

export type AgentDrawerOptions = {
  grouping: AgentDrawerGrouping;
  archiveOpen?: boolean;
  /** Keys of folded status groups or workspaces. */
  collapsed: readonly string[];
  /** Whether Done lists every session. */
  showAllDone: boolean;
  /** The open session stays listed even when Done is shortened. */
  activeSessionId: string | null;
};

/**
 * The rows of the Agents drawer as one flat list, so a virtualized list can
 * render status groups and folders alike.
 */
export function agentDrawerEntries(
  groups: readonly WorkspaceGroup[],
  options: AgentDrawerOptions,
  t: TFunction,
): AgentDrawerEntry[] {
  const entries = [
    ...pinnedEntries(groups, options, t),
    ...(options.grouping === "workspace"
      ? workspaceEntries(groups, options, t)
      : statusEntries(groups, options, t)),
  ];
  const archived = archivedAgentSessions(groups);
  if (archived.length) {
    const collapsed = !options.archiveOpen;
    entries.push({ kind: "archive", key: "archive", label: t("agents.session.archiveCount", { count: archived.length }), collapsed });
    if (!collapsed) {
      for (const entry of archived) entries.push({ kind: "session", key: entry.item.session.id, entry, context: "all" });
    }
  }
  if (entries.length) return entries;
  return [
    {
      kind: "empty",
      key: "empty",
      text:
        options.grouping === "workspace"
          ? t("agents.mobile.drawer.noWorkspacesYet")
          : t("sidebar.agents.noSessionsYet"),
    },
  ];
}

/**
 * The Pinned group, which leads either grouping in the order its owner
 * arranged. Pinned sessions are listed here and nowhere below.
 */
function pinnedEntries(
  groups: readonly WorkspaceGroup[],
  options: AgentDrawerOptions,
  t: TFunction,
): AgentDrawerEntry[] {
  const pinned = pinnedAgentSessions(groups);
  if (pinned.length === 0) return [];
  const collapsed = options.collapsed.includes(AGENT_PINNED_GROUP_KEY);
  const entries: AgentDrawerEntry[] = [
    {
      kind: "pinned",
      key: AGENT_PINNED_GROUP_KEY,
      label: t("sidebar.sections.pinned"),
      collapsed,
    },
  ];
  if (collapsed) return entries;
  for (const entry of pinned) {
    entries.push({
      kind: "session",
      key: entry.item.session.id,
      entry,
      context: "all",
    });
  }
  return entries;
}

function statusEntries(
  groups: readonly WorkspaceGroup[],
  options: AgentDrawerOptions,
  t: TFunction,
): AgentDrawerEntry[] {
  const sections = agentAttentionSections(groups, null, { withoutPinned: true });
  const entries: AgentDrawerEntry[] = [];
  for (const { key, state } of AGENT_ATTENTION_SECTIONS) {
    const items = sections[key];
    if (items.length === 0) continue;
    const collapsed = options.collapsed.includes(key);
    entries.push({
      kind: "group",
      key,
      label: agentAttentionSectionLabel(key, t),
      state,
      collapsed,
    });
    if (collapsed) continue;
    const shown =
      key === "done" && !options.showAllDone
        ? items.filter(
            (entry, index) =>
              index < AGENT_SESSION_PREVIEW_COUNT ||
              entry.item.session.id === options.activeSessionId,
          )
        : items;
    for (const entry of shown) {
      entries.push({
        kind: "session",
        key: entry.item.session.id,
        entry,
        context: "all",
      });
    }
    if (key === "done" && items.length > AGENT_SESSION_PREVIEW_COUNT) {
      entries.push({
        kind: "more",
        key: "done-more",
        hidden: items.length - shown.length,
        expanded: options.showAllDone,
      });
    }
  }
  return entries;
}

function workspaceEntries(
  groups: readonly WorkspaceGroup[],
  options: AgentDrawerOptions,
  t: TFunction,
): AgentDrawerEntry[] {
  const entries: AgentDrawerEntry[] = [];
  for (const group of groups) {
    const sections = agentAttentionSections([group], null, { withoutPinned: true });
    const items = Object.values(sections).flat();
    const holdsActive = items.some(
      (entry) => entry.item.session.id === options.activeSessionId,
    );
    // The open session's folder stays open, as a project does for its chat.
    const collapsed = options.collapsed.includes(group.key) && !holdsActive;
    entries.push({
      kind: "workspace",
      key: group.key,
      group,
      state: mostUrgentAgentSessionState(items.map(({ item }) => item.session)),
      collapsed,
    });
    if (collapsed) continue;
    // A folder whose only sessions are pinned lists none; one whose sessions
    // are all archived has nothing left to list.
    const hasSessions = group.sessions.some(
      ({ session }) => session.archivedAt == null,
    );
    if (!hasSessions) {
      entries.push({
        kind: "empty",
        key: `${group.key}:empty`,
        text: t("sidebar.agents.noSessionsYet"),
      });
      continue;
    }
    for (const entry of items) {
      entries.push({
        kind: "session",
        key: entry.item.session.id,
        entry,
        context: "workspace",
      });
    }
  }
  return entries;
}
