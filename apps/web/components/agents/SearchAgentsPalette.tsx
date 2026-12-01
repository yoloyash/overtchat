"use client";

import { useCallback, useMemo, useState } from "react";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { SquarePen } from "lucide-react";
import { useTranslation } from "react-i18next";
import { agentProviderMetadata } from "@overtchat/agent-bridge";
import { Palette, type PaletteRow } from "@/components/Palette";
import {
  AgentProviderLogo,
  AgentSessionStatusIcon,
  agentSessionStateLabel,
} from "@/components/agents/AgentSessionStatus";
import { agentSessionRowTitle } from "@/components/agents/AgentSessionRow";
import { HighlightedText } from "@/components/ui/highlighted-text";
import type { AgentAttentionItem } from "@/lib/agents/attention";
import {
  agentSessionLineMarks,
  agentSessionSnippet,
  agentSessionTitleMarks,
  rankAgentSessions,
} from "@/lib/agents/search";
import { agentSessionDisplayTitle } from "@/lib/agents/sidebar";
import { agentSessionIdForPath } from "@/lib/agents/sidebarMode";
import { agentHostLabel, groupAgentWorkspaces } from "@/lib/agents/workspaces";
import { groupByDate } from "@/lib/dateGroups";
import { useAgentConnections } from "@/lib/queries/agentConnections";
import { cn } from "@/lib/utils";

// More rows than anyone reads; typing narrows the rest into reach.
const ROW_LIMIT = 50;

/**
 * Switches to an agent session by typing part of what it is called. It finds
 * what History finds, lists the closest match first, and opens the first row
 * on Enter. With nothing typed it lists the sessions last active.
 */
export function SearchAgentsPalette({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const pathname = useLocation({ select: (location) => location.pathname });
  const { data: connections = [], isPending } = useAgentConnections();
  const [query, setQuery] = useState("");
  const q = query.trim();

  const close = useCallback(() => {
    setQuery("");
    onOpenChange(false);
  }, [onOpenChange]);

  const groups = useMemo(() => groupAgentWorkspaces(connections), [connections]);
  const ranked = useMemo(() => rankAgentSessions(groups, q, t), [groups, q, t]);

  const rows: PaletteRow[] = useMemo(() => {
    const session = (
      entry: AgentAttentionItem,
      said: boolean,
    ): PaletteRow => ({
      kind: "item",
      id: `session:${entry.item.session.id}`,
      className: "flex items-start gap-2",
      content: <SessionRow entry={entry} query={q} said={said} />,
      onSelect: () => {
        close();
        void navigate({
          to: "/agents/$id",
          params: { id: entry.item.session.id },
        });
      },
    });

    if (q) {
      if (ranked.length === 0) return [];
      return [
        {
          kind: "label",
          id: "label:results",
          label: t("sidebar.searchPalette.results"),
        },
        ...ranked.slice(0, ROW_LIMIT).map((entry) => session(entry, entry.said)),
      ];
    }

    const out: PaletteRow[] = [
      {
        kind: "item",
        id: "new",
        className: "flex items-center gap-2",
        content: (
          <>
            <SquarePen className="size-4 shrink-0 text-muted-foreground" />
            <span>{t("sidebar.nav.newAgent")}</span>
          </>
        ),
        onSelect: () => {
          close();
          void navigate({ to: "/agents" });
        },
      },
    ];
    // The session on screen is not somewhere to switch to.
    const current = agentSessionIdForPath(pathname);
    const recent = ranked
      .filter((entry) => entry.item.session.id !== current)
      .slice(0, ROW_LIMIT)
      .map((entry) => ({ entry, updatedAt: entry.since }));
    for (const bucket of groupByDate(recent, t)) {
      out.push({ kind: "label", id: `label:${bucket.key}`, label: bucket.label });
      for (const { entry } of bucket.items) out.push(session(entry, false));
    }
    return out;
  }, [close, navigate, pathname, q, ranked, t]);

  return (
    <Palette
      open={open}
      onOpenChange={(next) => (next ? onOpenChange(true) : close())}
      title={t("sidebar.nav.searchAgents")}
      placeholder={t("sidebar.agentPalette.placeholder")}
      query={query}
      onQueryChange={setQuery}
      rows={rows}
    >
      {q && !isPending && ranked.length === 0 && (
        <p className="px-2 py-4 text-center text-xs text-muted-foreground">
          {t("sidebar.agentPalette.noMatches", { query: q })}
        </p>
      )}
    </Palette>
  );
}

/**
 * A session as History shows it, without the time: its state and title, then
 * the agent, folder and machine. A session found through what it says also
 * shows the line that holds the words.
 */
function SessionRow({
  entry,
  query,
  said,
}: {
  entry: AgentAttentionItem;
  query: string;
  /** Whether a word of the search is only in the session's messages. */
  said: boolean;
}) {
  const { t } = useTranslation();
  const { item, group, state } = entry;
  const title = agentSessionRowTitle(entry, t);
  const agent = agentProviderMetadata(item.provider).label;
  const setup = `${agent} · ${group.name} · ${agentHostLabel(group.host, t)}`;
  const snippet = said ? agentSessionSnippet(entry, query, t) : null;
  return (
    <>
      <span className="flex h-5 w-4 shrink-0 items-center justify-center">
        <AgentSessionStatusIcon state={state} />
        {state !== "idle" && (
          <span className="sr-only">
            {t("agents.sessionState.prefix", {
              state: agentSessionStateLabel(state, t),
            })}
          </span>
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span
          className={cn(
            "block truncate",
            state !== "idle" && state !== "working" && "font-medium",
          )}
        >
          <HighlightedText
            text={title}
            // A session with no title shows a placeholder the search never read.
            ranges={
              agentSessionDisplayTitle(item.session)
                ? agentSessionTitleMarks(query, title)
                : []
            }
          />
        </span>
        <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
          <AgentProviderLogo provider={item.provider} />
          <span className="truncate">
            <HighlightedText
              text={setup}
              // The folder is the name in this line; it follows the agent.
              ranges={agentSessionLineMarks(query, setup, {
                text: group.name,
                at: agent.length + 3,
              })}
            />
          </span>
        </span>
        {snippet && snippet.marks.length > 0 && (
          <span className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">
            <HighlightedText text={snippet.text} ranges={snippet.marks} />
          </span>
        )}
      </span>
    </>
  );
}
