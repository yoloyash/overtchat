"use client";

import type { Ref } from "react";
import { Link, useLocation } from "@tanstack/react-router";
import { ChevronDown, ChevronUp } from "lucide-react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { agentProviderMetadata } from "@overtchat/agent-bridge";
import { useFormatLocale } from "@/components/I18nProvider";
import {
  AgentProviderLogo,
  AgentSessionReadToggle,
  AgentSessionStatusIcon,
  agentSessionCanToggleRead,
  agentSessionStateLabel,
} from "@/components/agents/AgentSessionStatus";
import { AgentSessionRowMenu } from "@/components/agents/AgentSessionRowMenu";
import { useSidebar } from "@/components/sidebar-context";
import {
  formatAgentSessionAge,
  formatAgentWorkingTime,
  type AgentAttentionItem,
} from "@/lib/agents/attention";
import { agentHostLabel } from "@/lib/agents/workspaces";
import { agentSessionDisplayTitle } from "@/lib/agents/sidebar";
import { cn } from "@/lib/utils";

/**
 * Where a row is listed: among every workspace, where the second line names
 * the workspace, or under its own workspace, where it names the agent.
 */
export type AgentSessionRowContext = "all" | "workspace";

export function agentSessionRowTitle(
  entry: AgentAttentionItem,
  t: TFunction,
): string {
  const { session } = entry.item;
  const title = agentSessionDisplayTitle(session) || t("agents.session.newSession");
  return session.archivedAt == null ? title : `${title} · ${t("agents.session.archived")}`;
}

/** The second line of a row: what the session is asking, or where it runs. */
export function agentSessionRowMeta(
  entry: AgentAttentionItem,
  context: AgentSessionRowContext,
  t: TFunction,
): string {
  const { item, group } = entry;
  const { attention } = item.session;
  if (attention) {
    return [attention.title, attention.detail].filter(Boolean).join(" · ");
  }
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

/** One agent session in the sidebar, in either grouping. */
export function AgentSessionRow({
  entry,
  now,
  context,
  onNavigate,
  rowRef,
  dragging = false,
}: {
  entry: AgentAttentionItem;
  now: number;
  context: AgentSessionRowContext;
  onNavigate?: () => void;
  /** Set by a list whose rows can be dragged into another order. */
  rowRef?: Ref<HTMLLIElement>;
  dragging?: boolean;
}) {
  const { t } = useTranslation();
  const locale = useFormatLocale();
  const pathname = useLocation({ select: (location) => location.pathname });
  const { closeMobile } = useSidebar();
  const { item, group, state } = entry;
  const { session, provider } = item;
  const title = agentSessionRowTitle(entry, t);
  const active = pathname === `/agents/${session.id}`;
  const toggleable = agentSessionCanToggleRead(session, state);
  return (
    <AgentSessionRowMenu
      entry={entry}
      rowRef={rowRef}
      dragging={dragging}
      className={cn(
        "group relative",
        dragging && "z-10 rounded-lg bg-sidebar shadow-md",
      )}
    >
      <Link
        to="/agents/$id"
        params={{ id: session.id }}
        // The browser would otherwise drag the link itself.
        draggable={rowRef ? false : undefined}
        onClick={() => {
          onNavigate?.();
          closeMobile();
        }}
        aria-current={active ? "page" : undefined}
        title={`${title} · ${agentProviderMetadata(provider).label} · ${group.name} · ${agentHostLabel(group.host, t)}`}
        className={cn(
          // The row stays lit while its menu is open.
          "flex min-w-0 items-start gap-2 rounded-lg py-2 pr-2 pl-4 outline-none motion-colors hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring group-data-[popup-open]:bg-sidebar-accent",
          active && "bg-sidebar-accent",
        )}
      >
        {state !== "idle" && (
          <span className="sr-only">
            {t("agents.sessionState.prefix", {
              state: agentSessionStateLabel(state, t),
            })}
          </span>
        )}
        <span className="flex h-5 w-3.5 shrink-0 items-center justify-center">
          <AgentSessionStatusIcon state={state} />
        </span>
        <span className="block min-w-0 flex-1">
          <span className="flex min-w-0 items-start gap-2">
            <span
              className={cn(
                "min-w-0 flex-1 truncate text-sm leading-5 text-sidebar-foreground/75 motion-colors group-hover:text-sidebar-foreground",
                active && "text-sidebar-foreground",
              )}
            >
              {title}
            </span>
            <span
              className={cn(
                "shrink-0 text-xs leading-5 tabular-nums text-muted-foreground/70",
                // Hovering swaps the time for marking the session read or unread.
                toggleable &&
                  "group-has-[:focus-visible]:invisible [@media(hover:hover)]:group-hover:invisible [@media(hover:none)]:group-has-[:focus-visible]:visible",
              )}
            >
              {agentSessionRowTime(entry, now, t, locale)}
            </span>
          </span>
          <span className="flex min-w-0 items-center gap-1.5 text-xs leading-4 text-muted-foreground">
            <AgentProviderLogo provider={provider} className="size-3" />
            <span className="truncate">{agentSessionRowMeta(entry, context, t)}</span>
          </span>
        </span>
      </Link>
      {toggleable && (
        <span className="absolute top-2 right-1 flex size-5 items-center justify-center">
          <AgentSessionReadToggle session={session} state={state} title={title} />
        </span>
      )}
    </AgentSessionRowMenu>
  );
}

/** Ends a shortened list of rows, in the rows' own geometry. */
export function AgentSessionListToggle({
  expanded,
  hiddenCount,
  onToggle,
  controls,
}: {
  expanded: boolean;
  hiddenCount: number;
  onToggle: () => void;
  controls?: string;
}) {
  const { t } = useTranslation();
  const Icon = expanded ? ChevronUp : ChevronDown;
  return (
    <li>
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={controls}
        onClick={onToggle}
        className="flex w-full items-center gap-2 rounded-lg py-1.5 pr-2 pl-4 text-left text-sm text-muted-foreground outline-none motion-colors hover:bg-sidebar-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-md:min-h-11"
      >
        <span className="flex w-3.5 shrink-0 justify-center">
          <Icon aria-hidden="true" className="size-3.5" />
        </span>
        <span>
          {expanded
            ? t("common.actions.showLess")
            : t("common.actions.showCountMore", { count: hiddenCount })}
        </span>
      </button>
    </li>
  );
}
