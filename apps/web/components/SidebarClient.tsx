"use client";

import { Link, useLocation, useRouter } from "@tanstack/react-router";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Menu } from "@base-ui/react/menu";
import {
  Activity,
  Archive,
  CalendarClock,
  Check,
  CheckCheck,
  ChevronRight,
  ListFilter,
  GripVertical,
  FolderPlus,
  History,
  Library,
  MoreHorizontal,
  PanelLeft,
  Pencil,
  RefreshCw,
  Search,
  SquarePen,
} from "lucide-react";
import type {
  AgentConnectionListItem,
  AgentProviderId,
} from "@overtchat/agent-bridge";
import { agentProviderMetadata } from "@overtchat/agent-bridge";
import { SidebarChatList, SidebarItem } from "@/components/SidebarChatList";
import {
  SidebarProjects,
  CreateProjectDialog,
} from "@/components/SidebarProjects";
import { archivedAgentSessions } from "@overtchat/shared/agent-attention";
import { AgentSessionGroup } from "@/components/agents/AgentSessionGroup";
import { AgentSessionRow } from "@/components/agents/AgentSessionRow";
import { useLocalStorage } from "@/lib/useLocalStorage";
import { useNow } from "@/lib/useNow";
import { SidebarAgentWorkspaces } from "@/components/SidebarAgentWorkspaces";
import { SidebarAgentStatusList } from "@/components/SidebarAgentStatusList";
import {
  useAgentSidebarGrouping,
  type AgentSidebarGrouping,
} from "@/components/agents/useAgentSidebarGrouping";
import {
  SidebarModeToggle,
  useSidebarMode,
} from "@/components/SidebarModeToggle";
import {
  agentAttentionCounts,
  agentAttentionSections,
} from "@/lib/agents/attention";
import { groupAgentWorkspaces } from "@/lib/agents/workspaces";
import { useSetAgentSessionRead } from "@/lib/queries/agentSessionRead";
import { useSidebar } from "@/components/sidebar-context";
import {
  useScheduledTaskRunActivity,
  useScheduledTasksSupported,
} from "@/components/scheduled/ScheduledTaskActivity";
import { unreadRunChatIds } from "@overtchat/shared";
import { useActiveChatIds, useChats } from "@/lib/queries/chats";
import { usePublicCapabilities } from "@/lib/queries/capabilities";
import { useProjects } from "@/lib/queries/projects";
import {
  useAgentConnections,
  useRefreshAllAgentWorkspaces,
} from "@/lib/queries/agentConnections";
import { LinkPendingIndicator } from "@/components/ui/link-pending-indicator";
import { toast } from "@/components/ui/toast";
import { motionClasses } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

export function SidebarClient({ isAdmin }: { isAdmin: boolean }) {
  const { t } = useTranslation();
  const { closeMobile, closeSidebar, openPalette, pinFocusRef } = useSidebar();
  const [creatingProject, setCreatingProject] = useState(false);
  const router = useRouter();
  const pathname = useLocation({ select: (location) => location.pathname });

  const { data: capabilities } = usePublicCapabilities();
  const pinningSupported = capabilities?.capabilities.chatPinning === true;
  const { data: chats = [] } = useChats();
  const { data: activeChatIds = [] } = useActiveChatIds();
  const { data: projects = [] } = useProjects();
  const activeChats = useMemo(() => new Set(activeChatIds), [activeChatIds]);
  const scheduledTasksSupported = useScheduledTasksSupported();
  const { data: scheduledRuns } = useScheduledTaskRunActivity();
  const unreadRunChats = useMemo(
    () => unreadRunChatIds(scheduledRuns),
    [scheduledRuns],
  );
  // A run's result is unread until its chat is opened, on any server; a
  // reply's own marker comes with the chat.
  const unreadChats = useMemo(() => {
    const ids = new Set(unreadRunChats);
    for (const chat of chats) if (chat.unread) ids.add(chat.id);
    return ids;
  }, [chats, unreadRunChats]);

  // Run after React commits the refetched lists, when the destination row exists.
  useLayoutEffect(() => {
    const request = pinFocusRef.current;
    if (!request) return;
    const chat = chats.find((item) => item.id === request.id);
    if (chat ? chat.pinned !== request.pinned : request.pinned) return;
    pinFocusRef.current = null;
    if (!request.fromMenu && request.row.isConnected) return;
    const focused = document.activeElement;
    if (
      focused !== document.body && focused !== request.focusedElement &&
      !request.row.contains(focused)
    ) return;
    const target = request.sidebar.querySelector<HTMLAnchorElement>(
      `[data-chat-id="${CSS.escape(request.id)}"] a`,
    );
    (target ?? request.sidebar.querySelector<HTMLButtonElement>(
      'button[aria-label="Search chats"]',
    ))?.focus();
  }, [chats, pinFocusRef]);

  const projectOptions = useMemo(
    () => projects.map((p) => ({ id: p.id, name: p.name })),
    [projects],
  );

  const unprojected = useMemo(
    () =>
      chats
        .filter((c) => c.projectId == null && !c.pinned)
        .map((c) => ({
          id: c.id,
          title: c.title,
          pinned: c.pinned,
          kind: c.kind,
          updatedAt: c.updatedAt,
          scheduledTaskName: c.scheduledTaskName,
        })),
    [chats],
  );

  const projectsWithChats = useMemo(() => {
    const byProject = new Map<
      string,
      {
        id: string;
        title: string | null;
        kind: "text" | "voice";
        pinned?: boolean;
        scheduledTaskName?: string;
      }[]
    >();
    for (const c of chats) {
      if (!c.projectId) continue;
      const list = byProject.get(c.projectId) ?? [];
      list.push({
        id: c.id,
        title: c.title,
        kind: c.kind,
        pinned: c.pinned,
        scheduledTaskName: c.scheduledTaskName,
      });
      byProject.set(c.projectId, list);
    }
    return projectOptions.map((p) => ({
      ...p,
      chats: byProject.get(p.id) ?? [],
    }));
  }, [chats, projectOptions]);

  const chatSidebar = (
    <>
      <nav className="flex flex-col gap-0.5 py-1">
        <Link
          to="/"
          onClick={(e) => {
            closeMobile();
            if (pathname === "/") {
              // Reloading `/` starts a new draft and keeps its project.
              e.preventDefault();
              void router.invalidate();
            }
          }}
          className="group flex items-center gap-2 rounded-md px-2 py-1.5 text-sm motion-colors hover:bg-sidebar-accent"
        >
          <Pencil className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate">{t("sidebar.nav.newChat")}</span>
          <Shortcut keys={["Ctrl", "Shift", "O"]} />
          <LinkPendingIndicator to="/" />
        </Link>
        <button
          type="button"
          onClick={() => {
            closeMobile();
            openPalette();
          }}
          className="group flex items-center gap-2 rounded-md px-2 py-1.5 text-sm motion-colors hover:bg-sidebar-accent"
        >
          <Search className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate text-left">{t("sidebar.nav.searchChats")}</span>
          <Shortcut keys={["Ctrl", "K"]} />
        </button>
        <Link
          to="/library"
          onClick={closeMobile}
          aria-current={pathname === "/library" ? "page" : undefined}
          className={cn(
            "flex items-center gap-2 rounded-md px-2 py-1.5 text-sm motion-colors hover:bg-sidebar-accent",
            pathname === "/library" && "bg-sidebar-accent",
          )}
        >
          <Library className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate">{t("sidebar.nav.library")}</span>
          <LinkPendingIndicator to="/library" />
        </Link>
        {scheduledTasksSupported && (
          <Link
            to="/scheduled"
            onClick={closeMobile}
            aria-current={pathname === "/scheduled" ? "page" : undefined}
            className={cn(
              "flex items-center gap-2 rounded-md px-2 py-1.5 text-sm motion-colors hover:bg-sidebar-accent",
              pathname === "/scheduled" && "bg-sidebar-accent",
            )}
          >
            <CalendarClock className="size-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate">{t("scheduled.page.title")}</span>
            {unreadRunChats.size > 0 && (
              <span
                role="img"
                aria-label={t("sidebar.nav.newResults", { count: unreadRunChats.size })}
                className="size-1.5 rounded-full bg-green-600 dark:bg-green-500"
              />
            )}
            <LinkPendingIndicator to="/scheduled" />
          </Link>
        )}
        <Link
          to="/activity"
          onClick={closeMobile}
          className={cn(
            "flex items-center gap-2 rounded-md px-2 py-1.5 text-sm motion-colors hover:bg-sidebar-accent",
            pathname.startsWith("/activity") && "bg-sidebar-accent",
          )}
        >
          <Activity className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate">{t("sidebar.nav.activity")}</span>
          <LinkPendingIndicator to="/activity" />
        </Link>
      </nav>

      {chats.some((chat) => chat.pinned) && (
        <section aria-label={t("sidebar.sections.pinnedChatsLabel")}>
          <SectionLabel>{t("sidebar.sections.pinned")}</SectionLabel>
          <ul className="flex flex-col gap-0.5">
            {chats.filter((chat) => chat.pinned).map((chat) => (
              <SidebarItem
                key={chat.id}
                chat={chat}
                projects={projectOptions}
                currentProjectId={chat.projectId}
                generating={activeChats.has(chat.id)}
                unread={unreadChats.has(chat.id)}
                pinningSupported={pinningSupported}
              />
            ))}
          </ul>
        </section>
      )}

      <SectionLabel>{t("sidebar.sections.projects")}</SectionLabel>
      <SidebarProjects
        projects={projectsWithChats}
        activeChatIds={activeChats}
        unreadChatIds={unreadChats}
        pinningSupported={pinningSupported}
      />
      <button
        type="button"
        onClick={() => setCreatingProject(true)}
        className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-sm text-muted-foreground motion-colors hover:bg-sidebar-accent hover:text-foreground"
      >
        <FolderPlus className="size-4 shrink-0" />
        <span>{t("sidebar.sections.newProject")}</span>
      </button>


      <SidebarChatList
        chats={unprojected}
        emptyMessage={
          chats.length > 0
            ? t("sidebar.sections.noRecentChats")
            : t("sidebar.sections.noChatsYet")
        }
        projects={projectOptions}
        activeChatIds={activeChats}
        unreadChatIds={unreadChats}
        pinningSupported={pinningSupported}
      />
    </>
  );

  return (
    <>
      <div data-titlebar data-titlebar-inset className="flex h-12 shrink-0 items-center justify-between px-3">
        {/* eslint-disable-next-line i18next/no-literal-string -- product name */}
        <span className="font-brand text-sm font-semibold tracking-tight">overtchat</span>
        <button
          type="button"
          onClick={closeSidebar}
          aria-label={t("sidebar.toggle.collapse")}
          className="rounded-md p-1.5 text-muted-foreground hover:bg-sidebar-accent hover:text-foreground max-md:p-2.5"
        >
          <PanelLeft className="size-4" />
        </button>
      </div>

      {isAdmin ? (
        <AdminSidebarBody chat={chatSidebar} unreadChats={unreadChats.size} />
      ) : (
        <div className="flex-1 overflow-y-auto px-2 pb-2">{chatSidebar}</div>
      )}

      <CreateProjectDialog
        open={creatingProject}
        onClose={() => setCreatingProject(false)}
      />
    </>
  );
}

/** Admins switch between chats and agents; agent state shows in both. */
function AdminSidebarBody({
  chat,
  unreadChats,
}: {
  chat: React.ReactNode;
  unreadChats: number;
}) {
  const mode = useSidebarMode();
  const { data: connections = [], isPending } = useAgentConnections();
  const agentCounts = useMemo(
    () => agentAttentionCounts(connections),
    [connections],
  );
  return (
    <>
      <SidebarModeToggle
        mode={mode}
        agentCounts={agentCounts}
        unreadChats={unreadChats}
      />
      <div className="flex-1 overflow-y-auto px-2 pb-2">
        {mode === "agents" ? (
          <AgentsSidebar connections={connections} isPending={isPending} />
        ) : (
          chat
        )}
      </div>
    </>
  );
}

function AgentsSidebar({
  connections,
  isPending,
}: {
  connections: AgentConnectionListItem[];
  isPending: boolean;
}) {
  const { t } = useTranslation();
  const { closeMobile, openPalette } = useSidebar();
  const pathname = useLocation({ select: (location) => location.pathname });
  return (
    <>
      <nav aria-label={t("sidebar.nav.agentsNavLabel")} className="flex flex-col gap-0.5 py-1">
        <Link
          to="/agents"
          onClick={closeMobile}
          className="group flex items-center gap-2 rounded-md px-2 py-1.5 text-sm motion-colors hover:bg-sidebar-accent"
        >
          <SquarePen className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate">{t("sidebar.nav.newAgent")}</span>
          <LinkPendingIndicator to="/agents" />
        </Link>
        <button
          type="button"
          onClick={() => {
            closeMobile();
            openPalette();
          }}
          className="group flex items-center gap-2 rounded-md px-2 py-1.5 text-sm motion-colors hover:bg-sidebar-accent"
        >
          <Search className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate text-left">{t("sidebar.nav.searchAgents")}</span>
          <Shortcut keys={["Ctrl", "K"]} />
        </button>
        <Link
          to="/agents/history"
          onClick={closeMobile}
          aria-current={pathname === "/agents/history" ? "page" : undefined}
          className={cn(
            "group flex items-center gap-2 rounded-md px-2 py-1.5 text-sm motion-colors hover:bg-sidebar-accent",
            pathname === "/agents/history" && "bg-sidebar-accent",
          )}
        >
          <History className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate">{t("sidebar.nav.history")}</span>
          <LinkPendingIndicator to="/agents/history" />
        </Link>
      </nav>
      <AgentSessionList connections={connections} isPending={isPending} />
    </>
  );
}

/** The agent sessions, grouped by status or by workspace. */
function AgentSessionList({
  connections,
  isPending,
}: {
  connections: AgentConnectionListItem[];
  isPending: boolean;
}) {
  const [grouping, setGrouping] = useAgentSidebarGrouping();
  const refresh = useRefreshAllAgentWorkspaces();
  const [organizing, setOrganizing] = useState(false);
  const doneRef = useRef<HTMLButtonElement>(null);
  const optionsRef = useRef<HTMLButtonElement>(null);
  const previousOrganizing = useRef(organizing);
  useEffect(() => {
    if (previousOrganizing.current === organizing) return;
    previousOrganizing.current = organizing;
    (organizing ? doneRef : optionsRef).current?.focus();
  }, [organizing]);
  const { t } = useTranslation();
  const { closeMobile, drawerRef } = useSidebar();
  const [providerFilter, setProviderFilter] = useState<AgentProviderId | null>(
    null,
  );
  const hasWorkspaces = connections.some(
    (connection) => connection.workspaces.length > 0,
  );
  const providers = useMemo(
    () =>
      [
        ...new Set(
          connections
            .filter((connection) => connection.workspaces.length > 0)
            .map((connection) => connection.provider),
        ),
      ].sort(),
    [connections],
  );
  const activeProviderFilter =
    providerFilter && providers.includes(providerFilter)
      ? providerFilter
      : null;
  const setRead = useSetAgentSessionRead();
  const groups = useMemo(() => groupAgentWorkspaces(connections), [connections]);
  const archived = useMemo(
    () => archivedAgentSessions(groups, activeProviderFilter),
    [groups, activeProviderFilter],
  );
  const [archiveOpen, setArchiveOpen] = useLocalStorage("overtchat:agent-archive-open", false);
  const now = useNow(30_000);
  const readySessionIds = useMemo(
    () =>
      agentAttentionSections(
        groups,
        activeProviderFilter,
      ).ready.map(({ item }) => item.session.id),
    [groups, activeProviderFilter],
  );

  if (!hasWorkspaces) {
    return (
      <>
        <AgentListLabel>{t("sidebar.agents.workspacesHeading")}</AgentListLabel>
        {isPending ? (
          <p className="px-2 py-1.5 text-xs text-muted-foreground">
            {t("sidebar.agents.loadingWorkspaces")}
          </p>
        ) : (
          <>
            <p className="px-2 py-1 text-xs text-muted-foreground">
              {t("sidebar.agents.emptyWorkspaces")}
            </p>
            <Link
              to="/settings/connections"
              search={{ add: "1" }}
              onClick={closeMobile}
              className="flex min-h-8 items-center gap-2 rounded-md px-2 py-1.5 text-sm text-muted-foreground motion-colors hover:bg-sidebar-accent hover:text-foreground max-md:min-h-11"
            >
              <FolderPlus aria-hidden="true" className="size-4 shrink-0" />
              <span>{t("sidebar.agents.addWorkspace")}</span>
            </Link>
          </>
        )}
      </>
    );
  }

  async function refreshSessions() {
    try {
      const result = await refresh.mutateAsync();
      const synced = result.created + result.refreshed;
      if (synced === 0) {
        toast.error({
          title: t("agents.refresh.failedTitle"),
          description: result.failures[0]?.message,
        });
      } else if (result.failures.length > 0) {
        toast.warning({
          title: t("agents.refresh.partialTitle"),
          description: t("agents.refresh.syncedWithFailures", {
            count: synced,
            failed: result.failures.length,
          }),
        });
      } else {
        toast.success({
          title: t("agents.refresh.successTitle"),
          description: t("agents.refresh.synced", { count: synced }),
        });
      }
    } catch (error) {
      toast.error({
        title: t("agents.refresh.failedTitle"),
        description:
          error instanceof Error
            ? error.message
            : t("agents.refresh.failedFallback"),
      });
    }
  }

  return (
    <>
      <AgentListLabel
        action={
          organizing ? (
            <Button
              variant="ghost"
              size="sm"
              className="h-6 px-2 text-xs normal-case tracking-normal"
              ref={doneRef}
              onClick={() => setOrganizing(false)}
            >
              {t("common.actions.done")}
            </Button>
          ) : (
            <span className="flex items-center gap-0.5">
              <Menu.Root>
                <Menu.Trigger
                  ref={optionsRef}
                  aria-label={
                    activeProviderFilter
                      ? t("sidebar.agents.listOptionsFilteredLabel", {
                          provider: agentProviderMetadata(activeProviderFilter).label,
                        })
                      : t("sidebar.agents.listOptionsLabel")
                  }
                  title={
                    activeProviderFilter
                      ? t("sidebar.agents.listOptionsFilteredTitle", {
                          provider: agentProviderMetadata(activeProviderFilter).label,
                        })
                      : t("sidebar.agents.listOptionsTitle")
                  }
                  className={cn(
                    "relative flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground motion-colors hover:bg-sidebar-accent hover:text-foreground",
                    activeProviderFilter && "bg-sidebar-accent text-foreground",
                  )}
                >
                  <MoreHorizontal aria-hidden="true" className="size-3.5" />
                  {activeProviderFilter && (
                    <span
                      aria-hidden="true"
                      className="absolute top-0.5 right-0.5 size-1.5 rounded-full bg-primary"
                    />
                  )}
                </Menu.Trigger>
                <Menu.Portal container={drawerRef}>
                  <Menu.Positioner side="bottom" align="end" sideOffset={6}>
                    <Menu.Popup
                      className={cn(
                        "z-50 w-48 rounded-lg border bg-popover p-1 text-sm text-popover-foreground shadow-md outline-none",
                        motionClasses.popup,
                      )}
                    >
                      <Menu.RadioGroup
                        value={grouping}
                        onValueChange={(value) =>
                          setGrouping(value as AgentSidebarGrouping)
                        }
                      >
                        <Menu.GroupLabel className="px-2 pt-1 pb-0.5 text-xs text-muted-foreground">
                          {t("sidebar.agents.groupBy")}
                        </Menu.GroupLabel>
                        <RadioMenuItem value="status" label={t("sidebar.agents.groupByStatus")} />
                        <RadioMenuItem
                          value="workspace"
                          label={t("sidebar.agents.groupByWorkspace")}
                        />
                      </Menu.RadioGroup>
                      {providers.length > 1 && (
                        <Menu.SubmenuRoot>
                          <Menu.SubmenuTrigger className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 outline-none motion-colors data-[highlighted]:bg-accent data-[popup-open]:bg-accent">
                            <ListFilter className="size-3.5 text-muted-foreground" />
                            <span>{t("sidebar.agents.filterByAgent")}</span>
                            <ChevronRight className="ml-auto size-3.5 text-muted-foreground" />
                          </Menu.SubmenuTrigger>
                          <Menu.Portal container={drawerRef}>
                            <Menu.Positioner
                              side="right"
                              align="start"
                              sideOffset={6}
                            >
                              <Menu.Popup
                                className={cn(
                                  "z-50 w-48 rounded-lg border bg-popover p-1 text-sm text-popover-foreground shadow-md outline-none",
                                  motionClasses.popup,
                                )}
                              >
                                <Menu.RadioGroup
                                  value={activeProviderFilter ?? "all"}
                                  onValueChange={(value) =>
                                    setProviderFilter(
                                      value === "all"
                                        ? null
                                        : (value as AgentProviderId),
                                    )
                                  }
                                >
                                  <RadioMenuItem
                                    value="all"
                                    label={t("sidebar.agents.allAgents")}
                                  />
                                  {providers.map((provider) => (
                                    <RadioMenuItem
                                      key={provider}
                                      value={provider}
                                      label={
                                        agentProviderMetadata(provider).label
                                      }
                                    />
                                  ))}
                                </Menu.RadioGroup>
                              </Menu.Popup>
                            </Menu.Positioner>
                          </Menu.Portal>
                        </Menu.SubmenuRoot>
                      )}
                      <Menu.Separator className="mx-1 my-1 h-px bg-border" />
                      {readySessionIds.length > 0 && (
                        <Menu.Item
                          onClick={() => {
                            for (const sessionId of readySessionIds) {
                              setRead.mutate({ sessionId, read: true });
                            }
                          }}
                          className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 outline-none motion-colors data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground"
                        >
                          <CheckCheck className="size-3.5 text-muted-foreground" />
                          <span>{t("sidebar.agents.markAllAsRead")}</span>
                        </Menu.Item>
                      )}
                      {grouping === "workspace" && (
                        <Menu.Item
                          onClick={() => setOrganizing(true)}
                          className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 outline-none motion-colors data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground"
                        >
                          <GripVertical className="size-3.5 text-muted-foreground" />
                          <span>{t("sidebar.agents.organizeWorkspaces")}</span>
                        </Menu.Item>
                      )}
                      <Menu.Item
                        render={
                          <Link
                            to="/settings/connections"
                            search={{ add: "1" }}
                            onClick={closeMobile}
                          />
                        }
                        className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 outline-none motion-colors data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground"
                      >
                        <FolderPlus className="size-3.5 text-muted-foreground" />
                        <span>{t("sidebar.agents.addWorkspaceEllipsis")}</span>
                      </Menu.Item>
                      <Menu.Item
                        disabled={refresh.isPending}
                        onClick={() => void refreshSessions()}
                        className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 outline-none motion-colors data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50 data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground"
                      >
                        <RefreshCw
                          className={cn(
                            "size-3.5 shrink-0 text-muted-foreground",
                            refresh.isPending &&
                              "animate-spin motion-reduce:animate-none",
                          )}
                        />
                        <span>{t("sidebar.agents.refreshSessions")}</span>
                      </Menu.Item>
                    </Menu.Popup>
                  </Menu.Positioner>
                </Menu.Portal>
              </Menu.Root>
            </span>
          )
        }
      >
        {grouping === "workspace" ? t("sidebar.agents.workspacesHeading") : t("sidebar.agents.sessionsHeading")}
      </AgentListLabel>
      {grouping === "workspace" ? (
        <SidebarAgentWorkspaces
          connections={connections}
          providerFilter={activeProviderFilter}
          organizing={organizing}
        />
      ) : (
        <SidebarAgentStatusList
          connections={connections}
          providerFilter={activeProviderFilter}
        />
      )}
      {archived.length > 0 && (
        <AgentSessionGroup
          label={t("agents.session.archiveCount", { count: archived.length })}
          className="mt-3"
          icon={<Archive aria-hidden="true" className="size-3.5" />}
          collapsed={!archiveOpen}
          onToggle={() => setArchiveOpen(!archiveOpen)}
        >
          {archived.map((entry) => (
            <AgentSessionRow key={entry.item.session.id} entry={entry} now={now} context="all" />
          ))}
        </AgentSessionGroup>
      )}
    </>
  );
}

function RadioMenuItem({
  value,
  label,
}: {
  value: string;
  label: string;
}) {
  return (
    <Menu.RadioItem
      value={value}
      closeOnClick
      className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 outline-none motion-colors data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground"
    >
      <span>{label}</span>
      <span className="ml-auto flex size-4 items-center justify-center">
        <Menu.RadioItemIndicator>
          <Check className="size-3.5" />
        </Menu.RadioItemIndicator>
      </span>
    </Menu.RadioItem>
  );
}

function SectionLabel({
  children,
  badge,
  action,
}: {
  children: React.ReactNode;
  badge?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="mt-4 mb-1 flex min-h-6 items-center gap-2 px-2">
      <div className="flex min-w-0 flex-1 items-center gap-1.5">
        <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
          {children}
        </span>
        {badge}
      </div>
      {action}
    </div>
  );
}

function AgentListLabel({
  children,
  action,
}: {
  children: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="mt-3 mb-0.5 flex min-h-6 items-center gap-2 px-2">
      <h2 className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
        {children}
      </h2>
      {action}
    </div>
  );
}

/**
 * A key hint shown while its row is hovered. It takes no room until then, so
 * a label longer than the English one keeps the row's full width.
 */
function Shortcut({ keys }: { keys: string[] }) {
  return (
    <span className="hidden shrink-0 items-center gap-0.5 text-[10px] text-muted-foreground group-hover:flex">
      {keys.map((k) => (
        <kbd
          key={k}
          className="rounded border border-sidebar-border bg-sidebar-accent/50 px-1 py-px font-sans leading-none"
        >
          {k}
        </kbd>
      ))}
    </span>
  );
}
