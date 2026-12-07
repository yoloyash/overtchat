"use client";

import { useId, useMemo, useState } from "react";
import { useLocation } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import type {
  AgentConnectionListItem,
  AgentProviderId,
} from "@overtchat/agent-bridge";
import { AgentSessionGroup } from "@/components/agents/AgentSessionGroup";
import { AgentSessionStatusIcon } from "@/components/agents/AgentSessionStatus";
import {
  AgentSessionListToggle,
  AgentSessionRow,
} from "@/components/agents/AgentSessionRow";
import { SidebarAgentPinned } from "@/components/SidebarAgentPinned";
import {
  agentAttentionSections,
  pinnedAgentSessions,
  type AgentAttentionSections,
} from "@/lib/agents/attention";
import { AGENT_SESSION_PREVIEW_COUNT } from "@/lib/agents/sidebar";
import { groupAgentWorkspaces } from "@/lib/agents/workspaces";
import { useLocalStorage } from "@/lib/useLocalStorage";
import { useNow } from "@/lib/useNow";

const COLLAPSED_GROUPS_KEY = "overtchat:agent-status-collapsed";
const NO_COLLAPSED_GROUPS: string[] = [];

type StatusGroupKey = keyof AgentAttentionSections;

const STATUS_GROUPS: {
  key: StatusGroupKey;
  labelKey:
    | "sidebar.agents.statusGroups.needsInput"
    | "sidebar.agents.statusGroups.failed"
    | "sidebar.agents.statusGroups.ready"
    | "sidebar.agents.statusGroups.working"
    | "sidebar.agents.statusGroups.done";
  icon: React.ReactNode;
}[] = [
  // Each header wears the mark its rows do.
  { key: "needsInput", labelKey: "sidebar.agents.statusGroups.needsInput", icon: <AgentSessionStatusIcon state="approval" /> },
  { key: "failed", labelKey: "sidebar.agents.statusGroups.failed", icon: <AgentSessionStatusIcon state="failed" /> },
  { key: "ready", labelKey: "sidebar.agents.statusGroups.ready", icon: <AgentSessionStatusIcon state="unread" /> },
  { key: "working", labelKey: "sidebar.agents.statusGroups.working", icon: <AgentSessionStatusIcon state="working" /> },
  { key: "done", labelKey: "sidebar.agents.statusGroups.done", icon: <AgentSessionStatusIcon state="idle" /> },
];

/** Pinned sessions, then every other one grouped by what it needs from its owner. */
export function SidebarAgentStatusList({
  connections,
  providerFilter,
}: {
  connections: AgentConnectionListItem[];
  providerFilter: AgentProviderId | null;
}) {
  const { t } = useTranslation();
  const groups = useMemo(() => groupAgentWorkspaces(connections), [connections]);
  const pinned = useMemo(
    () => pinnedAgentSessions(groups, providerFilter),
    [groups, providerFilter],
  );
  const sections = useMemo(
    () => agentAttentionSections(groups, providerFilter, { withoutPinned: true }),
    [groups, providerFilter],
  );
  const [storedCollapsed, setStoredCollapsed] = useLocalStorage<unknown>(
    COLLAPSED_GROUPS_KEY,
    NO_COLLAPSED_GROUPS,
  );
  const collapsed = Array.isArray(storedCollapsed) ? storedCollapsed : NO_COLLAPSED_GROUPS;
  const [showAllDone, setShowAllDone] = useState(false);
  const doneListId = useId();
  // Running times tick each second; ages only need the minute.
  const now = useNow(
    sections.working.length > 0 ||
      pinned.some(({ state }) => state === "working")
      ? 1_000
      : 30_000,
  );
  const pathname = useLocation({ select: (location) => location.pathname });
  // Only Done is shortened, and the open session stays listed when it is older.
  const done = showAllDone
    ? sections.done
    : sections.done.filter(
        ({ item }, index) =>
          index < AGENT_SESSION_PREVIEW_COUNT ||
          pathname === `/agents/${item.session.id}`,
      );

  if (
    pinned.length === 0 &&
    Object.values(sections).every((items) => items.length === 0)
  ) {
    const hasArchive = groups.some(group => group.sessions.some(
      ({ session, provider }) => session.archivedAt != null && (!providerFilter || provider === providerFilter),
    ));
    if (hasArchive) return null;
    return (
      <p className="px-2 py-1.5 text-xs text-muted-foreground">
        {t("sidebar.agents.noSessionsYet")}
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-3 pb-1">
      <SidebarAgentPinned items={pinned} now={now} />
      {STATUS_GROUPS.map(({ key, labelKey, icon }) =>
        sections[key].length === 0 ? null : (
          <AgentSessionGroup
            key={key}
            label={t(labelKey)}
            icon={icon}
            collapsed={collapsed.includes(key)}
            onToggle={() =>
              setStoredCollapsed(
                collapsed.includes(key)
                  ? collapsed.filter((item) => item !== key)
                  : [...collapsed, key],
              )
            }
            listId={key === "done" ? doneListId : undefined}
          >
            {(key === "done" ? done : sections[key]).map((entry) => (
              <AgentSessionRow
                key={entry.item.session.id}
                entry={entry}
                now={now}
                context="all"
              />
            ))}
            {key === "done" &&
              sections.done.length > AGENT_SESSION_PREVIEW_COUNT && (
                <AgentSessionListToggle
                  expanded={showAllDone}
                  hiddenCount={sections.done.length - done.length}
                  onToggle={() => setShowAllDone((current) => !current)}
                  controls={doneListId}
                />
              )}
          </AgentSessionGroup>
        ),
      )}
    </div>
  );
}
