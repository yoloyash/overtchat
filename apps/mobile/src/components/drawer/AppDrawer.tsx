import { useTranslation } from "react-i18next";
import { i18n } from "@overtchat/shared/i18n";
import { Ionicons } from "@expo/vector-icons";
import type { BottomSheetModal } from "@gorhom/bottom-sheet";
import { FlashList } from "@shopify/flash-list";
import * as Haptics from "expo-haptics";
import { router, usePathname } from "expo-router";
import {
  useDrawerStatus,
  type DrawerContentComponentProps,
} from "expo-router/drawer";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { agentAttentionCounts } from "@overtchat/shared/agent-attention";
import { unreadRunChatIds } from "@overtchat/shared";
import { UserAvatar } from "@/components/ui/UserAvatar";
import { useMeasuredPopoverAnchor } from "@/components/ui/useMeasuredPopoverAnchor";
import {
  sidebarModeHref,
  useSidebarMode,
  type SidebarMode,
} from "@/lib/agents/sidebarMode";
import { getApiBase } from "@/lib/api";
import { queryKeys } from "@/lib/queries/keys";
import { getAuthClient } from "@/lib/auth/client";
import { useChatSession } from "@/lib/chat/session";
import { DATE_BUCKET_KEYS, groupByDate } from "@/lib/dateGroups";
import {
  useChatReplyWatch,
  useChats,
  type ChatListItem,
} from "@/lib/queries/chats";
import {
  useCreateProject,
  useProjects,
  type ProjectListItem,
} from "@/lib/queries/projects";
import { useAgentConnections } from "@/lib/queries/agents";
import { useCapabilities } from "@/lib/queries/capabilities";
import {
  useScheduledTaskActivity,
  useScheduledTasksSupported,
} from "@/lib/queries/scheduledTasks";
import { useTheme } from "@/lib/theme";
import { useAppActive } from "@/lib/useAppActive";
import { useWindowControlsInset } from "@/lib/windowControls";
import { toastError } from "@/lib/toast";
import { useChatActions } from "@/components/chat/useChatActions";
import { AgentsDrawer } from "./AgentsDrawer";
import { ChatRowMenu } from "./ChatRowMenu";
import { CreateProjectSheet, type ProjectDetails } from "./CreateProjectSheet";
import { ProjectIcon } from "@/components/projects/ProjectIcon";
import { agentSessionStateColor } from "@/components/agents/AgentSessionStatus";
import { DrawerModeToggle } from "./DrawerModeToggle";

/** How old the chat list may be when the drawer opens before it is asked for again. */
const DRAWER_OPEN_REFRESH_MS = 5_000;

// The list keeps the rows on screen where they are by default, which leaves
// rows that arrive above them (projects that load after the chats, a new
// chat) out of view above the top. A sidebar shows them instead.
const LIST_POSITION = { disabled: true } as const;

type ListEntry =
  | { kind: "section"; key: string; label: string }
  | { kind: "project-row"; key: string; project: ProjectListItem; expanded: boolean; isActive: boolean }
  | { kind: "project-chat"; key: string; chat: ChatListItem; isActive: boolean }
  | { kind: "pinned-chat"; key: string; chat: ChatListItem; isActive: boolean }
  | { kind: "project-empty"; key: string }
  | { kind: "new-project"; key: string }
  | { kind: "date-header"; key: string; label: string }
  | { kind: "chat-row"; key: string; chat: ChatListItem; isActive: boolean };

export function AppDrawer({
  pinned = false,
  ...props
}: DrawerContentComponentProps & { pinned?: boolean }) {
  const theme = useTheme();
  const { colors, radii, fonts } = theme;
  const { t } = useTranslation();
  const {
    activeChatId: sessionChatId,
    openChat: openSession,
    startNewChat: startSessionNewChat,
  } = useChatSession();
  const pathname = usePathname();
  const activeChatId = pathname === "/chat" ? sessionChatId : null;
  const {
    data: chats,
    isPending,
    isFetching,
    error: refreshError,
    refetch,
  } = useChats();
  // A refresh that fails leaves the list it was refreshing on the screen.
  const error = chats ? null : refreshError;
  const { data: projects } = useProjects();
  const { data: capabilities } = useCapabilities();
  const pinningSupported = capabilities?.capabilities.chatPinning === true;
  const scheduledTasksSupported = useScheduledTasksSupported();
  const { data: scheduledRuns } = useScheduledTaskActivity();
  // Chats that finished scheduled runs wrote and nobody has opened.
  const unreadRunChats = useMemo(() => unreadRunChatIds(scheduledRuns), [scheduledRuns]);
  // Those, and chats where a reply ended that nobody has seen. The one on
  // screen is being read, and its marker clears as soon as it is.
  const unreadChats = useMemo(() => {
    const ids = new Set(unreadRunChats);
    for (const chat of chats ?? []) if (chat.unread) ids.add(chat.id);
    if (activeChatId) ids.delete(activeChatId);
    return ids;
  }, [activeChatId, chats, unreadRunChats]);
  const unreadColor = agentSessionStateColor("unread", theme);
  const session = getAuthClient().useSession();
  const user = session.data?.user;
  // Agents are an administrator's feature, as on the web; everyone else keeps
  // the chat drawer alone.
  const isAdmin =
    (user as { role?: string | null } | undefined)?.role === "admin";
  // Each account on each server returns to its own screens.
  const sidebarMode = useSidebarMode(user ? `${getApiBase()}:${user.id}` : null);
  const mode: SidebarMode = isAdmin ? sidebarMode : "chat";
  // The list is only read while the drawer is visible: open on phones, always
  // on tablets where it is a permanent sidebar.
  const drawerStatus = useDrawerStatus();
  const open = pinned || drawerStatus === "open";
  const queryClient = useQueryClient();
  const agentConnections = useAgentConnections({ enabled: isAdmin && open });
  const agentCounts = useMemo(
    () => agentAttentionCounts(agentConnections.data ?? []),
    [agentConnections.data],
  );
  function switchMode(next: SidebarMode) {
    if (next === mode) return;
    props.navigation.closeDrawer();
    // Each half returns to the screen it was left on, or its home.
    router.navigate(sidebarModeHref(next));
  }

  const createProjectMutation = useCreateProject();
  const createProjectSheetRef = useRef<BottomSheetModal>(null);

  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const chatActions = useChatActions({
    onMoved: (projectId) => {
      if (projectId) {
        // Reveal the chat in its new home.
        setExpanded((prev) => ({ ...prev, [projectId]: true }));
      }
    },
  });

  const userRefreshing = useRef(false);
  const [pulling, setPulling] = useState(false);
  const wasFetching = useRef(false);
  useEffect(() => {
    if (wasFetching.current && !isFetching && userRefreshing.current) {
      if (refreshError)
        toastError(i18n.t("sidebar.mobile.refreshChatsError"), refreshError);
      userRefreshing.current = false;
      setPulling(false);
    }
    wasFetching.current = isFetching;
  }, [isFetching, refreshError]);

  function onPullToRefresh() {
    userRefreshing.current = true;
    setPulling(true);
    refetch();
  }

  // The drawer is where unread dots are read, and a reply can end in a chat
  // that is no longer on screen: opening the drawer asks what is new, and so
  // does coming back to an app whose drawer was left open.
  const appActive = useAppActive();
  const windowControls = useWindowControlsInset();
  const reading = open && appActive;
  useEffect(() => {
    if (!reading) return;
    void queryClient.refetchQueries({
      queryKey: queryKeys.chats(),
      predicate: (query) =>
        Date.now() - query.state.dataUpdatedAt > DRAWER_OPEN_REFRESH_MS,
    });
  }, [reading, queryClient]);
  // A permanent sidebar is never opened, so it watches for replies ending.
  useChatReplyWatch(pinned && appActive, activeChatId);

  // Chats grouped by project, plus the unprojected list.
  const { chatsByProject, unprojected } = useMemo(() => {
    const byProject = new Map<string, ChatListItem[]>();
    const flat: ChatListItem[] = [];
    if (chats) {
      for (const c of chats) {
        if (c.projectId) {
          const list = byProject.get(c.projectId) ?? [];
          list.push(c);
          byProject.set(c.projectId, list);
        } else if (!c.pinned) {
          flat.push(c);
        }
      }
    }
    return { chatsByProject: byProject, unprojected: flat };
  }, [chats]);

  // Auto-expand the project containing the active chat (matches web's hasActiveChat).
  const activeProjectId = useMemo(() => {
    if (!activeChatId || !chats) return null;
    return chats.find((c) => c.id === activeChatId)?.projectId ?? null;
  }, [activeChatId, chats]);

  useEffect(() => {
    if (activeProjectId && !expanded[activeProjectId]) {
      setExpanded((prev) => ({ ...prev, [activeProjectId]: true }));
    }
  }, [activeProjectId, expanded]);

  const entries = useMemo<ListEntry[]>(() => {
    const out: ListEntry[] = [];
    const projectList = projects ?? [];

    const pinned = (chats ?? []).filter((chat) => chat.pinned);
    if (pinned.length > 0) {
      out.push({ kind: "section", key: "s-pinned", label: t("sidebar.sections.pinned") });
      for (const chat of pinned) {
        out.push({
          kind: "pinned-chat",
          key: `pin-${chat.id}`,
          chat,
          isActive: chat.id === activeChatId,
        });
      }
    }

    if (projectList.length > 0) {
      out.push({ kind: "section", key: "s-projects", label: t("sidebar.sections.projects") });
      for (const p of projectList) {
        const isOpen = !!expanded[p.id];
        const isActive = activeProjectId === p.id;
        out.push({
          kind: "project-row",
          key: `p-${p.id}`,
          project: p,
          expanded: isOpen,
          isActive,
        });
        if (isOpen) {
          const inside = chatsByProject.get(p.id) ?? [];
          if (inside.length === 0) {
            out.push({ kind: "project-empty", key: `pe-${p.id}` });
          } else {
            for (const c of inside) {
              out.push({
                kind: "project-chat",
                key: `pc-${c.id}`,
                chat: c,
                isActive: c.id === activeChatId,
              });
            }
          }
        }
      }
    }

    out.push({ kind: "new-project", key: "new-project" });

    if (unprojected.length > 0) {
      for (const g of groupByDate(unprojected)) {
        out.push({
          kind: "date-header",
          key: `dh-${g.bucket}`,
          label: t(DATE_BUCKET_KEYS[g.bucket]),
        });
        for (const c of g.items) {
          out.push({
            kind: "chat-row",
            key: c.id,
            chat: c,
            isActive: c.id === activeChatId,
          });
        }
      }
    }

    return out;
  }, [chats, projects, expanded, chatsByProject, unprojected, activeChatId, activeProjectId, t]);

  function toggleProject(id: string) {
    setExpanded((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  function openProject(id: string) {
    props.navigation.closeDrawer();
    router.push(`/projects/${id}`);
  }

  function openChat(item: ChatListItem) {
    openSession(item.id);
    props.navigation.closeDrawer();
    router.navigate("/chat");
  }

  function startNewChatHere() {
    startSessionNewChat(null);
    props.navigation.closeDrawer();
    router.navigate("/chat");
  }

  function startNewChatInProject(projectId: string) {
    startSessionNewChat(projectId);
    props.navigation.closeDrawer();
    router.navigate("/chat");
  }

  function submitCreateProject(details: ProjectDetails) {
    createProjectMutation.mutate(
      details,
      {
        onSuccess: ({ id }) => {
          createProjectSheetRef.current?.dismiss();
          props.navigation.closeDrawer();
          router.push(`/projects/${id}`);
        },
        onError: (e) => toastError(t("sidebar.mobile.createProjectError"), e),
      },
    );
  }

  return (
    <SafeAreaView
      edges={["top", "bottom"]}
      // The drawer's top-left corner is the window's: its first row starts
      // below an iPad's window controls.
      style={[
        styles.root,
        { backgroundColor: colors.card, paddingTop: windowControls.top },
      ]}
    >
      {isAdmin && (
        <DrawerModeToggle
          mode={mode}
          agentCounts={agentCounts}
          unreadChats={unreadChats.size}
          onSelect={switchMode}
        />
      )}
      {mode === "agents" ? (
        <AgentsDrawer
          connections={agentConnections}
          pathname={pathname}
          onNavigate={() => props.navigation.closeDrawer()}
        />
      ) : (
        <>
          <View style={styles.header}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("sidebar.nav.newChat")}
              onPress={startNewChatHere}
              style={({ pressed }) => [
                styles.newChat,
                {
                  backgroundColor: pressed ? colors.accent : "transparent",
                  borderRadius: radii.md,
                },
              ]}
            >
              <Ionicons name="create-outline" size={20} color={colors.foreground} />
              <Text
                style={[
                  styles.newChatText,
                  { color: colors.foreground, fontFamily: fonts.sansSemiBold },
                ]}
              >
                {t("sidebar.nav.newChat")}
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("sidebar.nav.searchChats")}
              onPress={() => {
                props.navigation.closeDrawer();
                router.push("/search");
              }}
              hitSlop={8}
              style={({ pressed }) => [
                styles.searchBtn,
                {
                  backgroundColor: pressed ? colors.accent : "transparent",
                  borderRadius: radii.pill,
                },
              ]}
            >
              <Ionicons
                name="search-outline"
                size={20}
                color={colors.foreground}
              />
            </Pressable>
          </View>

          {scheduledTasksSupported && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                unreadRunChats.size > 0
                  ? t("sidebar.mobile.scheduledUnread", { count: unreadRunChats.size })
                  : t("scheduled.page.title")
              }
              onPress={() => {
                props.navigation.closeDrawer();
                router.push("/scheduled");
              }}
              style={({ pressed }) => [
                styles.scheduled,
                {
                  backgroundColor: pressed ? colors.accent : "transparent",
                  borderRadius: radii.md,
                },
              ]}
            >
              <Ionicons name="calendar-outline" size={20} color={colors.foreground} />
              <Text
                style={[
                  styles.newChatText,
                  { flex: 1, color: colors.foreground, fontFamily: fonts.sansSemiBold },
                ]}
              >
                {t("scheduled.page.title")}
              </Text>
              {unreadRunChats.size > 0 && (
                <View style={[styles.unreadDot, { backgroundColor: unreadColor }]} />
              )}
            </Pressable>
          )}

          <View style={[styles.divider, { backgroundColor: colors.border }]} />

          <View style={styles.list}>
            <FlashList<ListEntry>
              data={isPending || error ? [] : entries}
              ListEmptyComponent={
                isPending ? (
                  <ActivityIndicator color={colors.mutedForeground} style={{ marginTop: 24 }} />
                ) : error ? (
                  <Text style={[styles.empty, { color: colors.destructive, fontFamily: fonts.sansRegular }]}>
                    {t("sidebar.mobile.loadChatsError")}
                  </Text>
                ) : null
              }
              ListFooterComponent={
                !isPending && !error && entries.length === 1 ? (
                  <Text style={[styles.empty, { color: colors.mutedForeground, fontFamily: fonts.sansRegular }]}>
                    {t("sidebar.sections.noChatsYet")}
                  </Text>
                ) : null
              }
              keyExtractor={(e) => e.key}
              getItemType={(e) => e.kind}
              extraData={unreadChats}
              maintainVisibleContentPosition={LIST_POSITION}
              contentContainerStyle={styles.listContent}
              showsVerticalScrollIndicator={false}
              refreshing={pulling}
              onRefresh={onPullToRefresh}
              renderItem={({ item: entry }) => {
                switch (entry.kind) {
                  case "section":
                    return (
                      <Text
                        style={[
                          styles.sectionLabel,
                          {
                            color: colors.mutedForeground,
                            fontFamily: fonts.sansMedium,
                          },
                        ]}
                      >
                        {entry.label}
                      </Text>
                    );
                  case "project-row":
                    return (
                      <ProjectRow
                        project={entry.project}
                        expanded={entry.expanded}
                        isActive={entry.isActive}
                        unread={
                          entry.expanded
                            ? 0
                            : (chatsByProject.get(entry.project.id) ?? []).filter(
                                (chat) => unreadChats.has(chat.id),
                              ).length
                        }
                        onToggle={() => toggleProject(entry.project.id)}
                        onOpen={() => openProject(entry.project.id)}
                        onNewChat={() => startNewChatInProject(entry.project.id)}
                      />
                    );
                  case "project-chat":
                    return (
                      <ChatRow
                        item={entry.chat}
                        isActive={entry.isActive}
                        indented
                        onTap={openChat}
                        onRename={chatActions.openRename}
                        onPin={chatActions.togglePin}
                        pinPending={chatActions.pinPending}
                        pinningSupported={pinningSupported}
                        unread={unreadChats.has(entry.chat.id)}
                        onMove={chatActions.openMove}
                        onDelete={chatActions.openDeleteConfirm}
                      />
                    );
                  case "project-empty":
                    return (
                      <Text
                        style={[
                          styles.projectEmpty,
                          {
                            color: colors.mutedForeground,
                            fontFamily: fonts.sansRegular,
                          },
                        ]}
                      >
                        {t("sidebar.sections.noChatsYet")}
                      </Text>
                    );
                  case "new-project":
                    return (
                      <NewProjectButton
                        onPress={() => createProjectSheetRef.current?.present()}
                      />
                    );
                  case "date-header":
                    return (
                      <Text
                        style={[
                          styles.groupLabel,
                          {
                            color: colors.mutedForeground,
                            fontFamily: fonts.sansMedium,
                          },
                        ]}
                      >
                        {entry.label}
                      </Text>
                    );
                  case "pinned-chat":
                  case "chat-row":
                    return (
                      <ChatRow
                        item={entry.chat}
                        isActive={entry.isActive}
                        onTap={openChat}
                        onRename={chatActions.openRename}
                        onPin={chatActions.togglePin}
                        pinPending={chatActions.pinPending}
                        pinningSupported={pinningSupported}
                        unread={unreadChats.has(entry.chat.id)}
                        onMove={chatActions.openMove}
                        onDelete={chatActions.openDeleteConfirm}
                      />
                    );
                }
              }}
            />
          </View>
        </>
      )}

      <View style={[styles.footer, { borderTopColor: colors.border }]}>
        <UserAvatar name={user?.name} email={user?.email} image={user?.image} />
        <View style={styles.userInfo}>
          {user?.name ? (
            <Text
              numberOfLines={1}
              style={[
                styles.userName,
                { color: colors.foreground, fontFamily: fonts.sansSemiBold },
              ]}
            >
              {user.name}
            </Text>
          ) : null}
          <Text
            numberOfLines={1}
            style={[
              styles.userEmail,
              { color: colors.mutedForeground, fontFamily: fonts.sansRegular },
            ]}
          >
            {user?.email ?? t("sidebar.mobile.signedInFallback")}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("app.pages.settings.title")}
          onPress={() => {
            props.navigation.closeDrawer();
            router.push("/settings");
          }}
          hitSlop={10}
          style={({ pressed }) => [styles.gearBtn, { opacity: pressed ? 0.7 : 1 }]}
        >
          <Ionicons name="settings-outline" size={20} color={colors.foreground} />
        </Pressable>
      </View>

      {chatActions.sheets}
      <CreateProjectSheet
        ref={createProjectSheetRef}
        submitting={createProjectMutation.isPending}
        onSubmit={submitCreateProject}
      />
    </SafeAreaView>
  );
}

function NewProjectButton({ onPress }: { onPress: () => void }) {
  const { colors, radii, fonts } = useTheme();
  const { t } = useTranslation();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("sidebar.sections.newProject")}
      onPress={onPress}
      style={({ pressed }) => [
        styles.newProject,
        {
          backgroundColor: pressed ? colors.accent : "transparent",
          borderRadius: radii.md,
        },
      ]}
    >
      <Ionicons name="add-circle-outline" size={18} color={colors.mutedForeground} />
      <Text
        style={[
          styles.newProjectText,
          { color: colors.mutedForeground, fontFamily: fonts.sansRegular },
        ]}
      >
        {t("sidebar.sections.newProject")}
      </Text>
    </Pressable>
  );
}

function ProjectRow({
  project,
  expanded,
  isActive,
  unread,
  onToggle,
  onOpen,
  onNewChat,
}: {
  project: ProjectListItem;
  expanded: boolean;
  isActive: boolean;
  /** Unread chats inside, counted while the project is closed and hides them. */
  unread: number;
  onToggle: () => void;
  onOpen: () => void;
  onNewChat: () => void;
}) {
  const theme = useTheme();
  const { colors, radii, fonts } = theme;
  const { t } = useTranslation();
  return (
    <View style={styles.projectRow}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          expanded
            ? t("sidebar.mobile.collapseProject")
            : t("sidebar.mobile.expandProject")
        }
        onPress={onToggle}
        hitSlop={6}
        style={({ pressed }) => [
          styles.chevronBtn,
          {
            backgroundColor: pressed ? colors.muted : "transparent",
            borderRadius: radii.sm,
          },
        ]}
      >
        <Ionicons
          name={expanded ? "chevron-down" : "chevron-forward"}
          size={14}
          color={colors.mutedForeground}
        />
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          unread > 0
            ? `${t("sidebar.mobile.openProject", { name: project.name })}, ${t("sidebar.projects.unreadChats", { count: unread })}`
            : t("sidebar.mobile.openProject", { name: project.name })
        }
        onPress={onOpen}
        style={({ pressed }) => [
          styles.projectName,
          {
            backgroundColor: isActive
              ? colors.accent
              : pressed
                ? colors.muted
                : "transparent",
            borderRadius: radii.md,
          },
        ]}
      >
        <ProjectIcon project={project} />
        <Text
          numberOfLines={1}
          style={[
            styles.projectNameText,
            {
              color: isActive ? colors.accentForeground : colors.foreground,
              fontFamily: fonts.sansRegular,
            },
          ]}
        >
          {project.name}
        </Text>
        {unread > 0 && (
          <View
            testID="project-unread"
            style={[
              styles.unreadDot,
              { backgroundColor: agentSessionStateColor("unread", theme) },
            ]}
          />
        )}
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("projects.actions.newChatIn", { name: project.name })}
        onPress={onNewChat}
        // The chip is smaller than a fingertip; the slop makes up the rest.
        hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
        style={({ pressed }) => [
          styles.projectAddBtn,
          {
            backgroundColor: pressed ? colors.accent : colors.muted,
            borderColor: colors.border,
            transform: [{ scale: pressed ? 0.94 : 1 }],
          },
        ]}
      >
        <Ionicons name="add" size={18} color={colors.foreground} />
      </Pressable>
    </View>
  );
}

function ChatRow({
  item,
  isActive,
  indented = false,
  onTap,
  onRename,
  onPin,
  pinPending,
  pinningSupported,
  unread = false,
  onMove,
  onDelete,
}: {
  item: ChatListItem;
  isActive: boolean;
  indented?: boolean;
  onTap: (item: ChatListItem) => void;
  onRename: (item: ChatListItem) => void;
  onPin: (item: ChatListItem) => void;
  pinPending: boolean;
  pinningSupported: boolean;
  /** A reply or a scheduled result here has not been seen. */
  unread?: boolean;
  onMove: (item: ChatListItem) => void;
  onDelete: (item: ChatListItem) => void;
}) {
  const theme = useTheme();
  const { colors, radii, fonts } = theme;
  const { t } = useTranslation();
  const menu = useMeasuredPopoverAnchor();

  return (
    <View ref={menu.anchorRef} collapsable={false}>
      <Pressable
        onPress={() => onTap(item)}
        onLongPress={() => {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
          menu.open();
        }}
        delayLongPress={300}
        style={({ pressed }) => [
          styles.row,
          indented && styles.rowIndented,
          {
            backgroundColor: isActive
              ? colors.accent
              : pressed
                ? colors.muted
                : "transparent",
            borderRadius: radii.md,
          },
        ]}
      >
        {unread && (
          <View
            accessible
            accessibilityLabel={
              item.scheduledTaskName
                ? t("sidebar.chat.newResult")
                : t("sidebar.chat.newReply")
            }
            style={[
              styles.unreadDot,
              { backgroundColor: agentSessionStateColor("unread", theme) },
            ]}
          />
        )}
        {item.scheduledTaskName && (
          <Ionicons
            name="calendar-outline"
            size={14}
            color={colors.mutedForeground}
            accessibilityLabel={t("sidebar.chat.scheduledTask")}
          />
        )}
        <Text
          numberOfLines={1}
          style={[
            styles.rowText,
            {
              color: isActive ? colors.accentForeground : colors.foreground,
              fontFamily: unread ? fonts.sansSemiBold : fonts.sansRegular,
            },
          ]}
        >
          {item.title?.trim() || t("common.states.untitled")}
        </Text>
        {item.pinned && (
          <Ionicons
            name="pin"
            size={14}
            color={colors.mutedForeground}
            accessibilityLabel={t("sidebar.mobile.pinnedChatLabel")}
          />
        )}
      </Pressable>
      <ChatRowMenu
        from={menu.anchorRect}
        visible={menu.visible}
        title={item.title}
        pinned={!!item.pinned}
        pinPending={pinPending}
        pinningSupported={pinningSupported}
        onClose={menu.close}
        onSelect={(action) => {
          if (action === "rename") onRename(item);
          else if (action === "pin" || action === "unpin") onPin(item);
          else if (action === "move") onMove(item);
          else onDelete(item);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 8,
    paddingVertical: 6,
    gap: 4,
  },
  newChat: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 8,
    paddingVertical: 10,
  },
  newChatText: { fontSize: 15 },
  searchBtn: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
  },
  divider: { height: StyleSheet.hairlineWidth, marginHorizontal: 12 },
  list: { flex: 1 },
  listContent: { paddingHorizontal: 8, paddingBottom: 16 },
  sectionLabel: {
    fontSize: 11,
    textTransform: "uppercase",
    letterSpacing: 0.6,
    paddingHorizontal: 12,
    paddingTop: 16,
    paddingBottom: 6,
  },
  groupLabel: {
    fontSize: 11,
    textTransform: "uppercase",
    letterSpacing: 0.6,
    paddingHorizontal: 12,
    paddingTop: 16,
    paddingBottom: 6,
  },
  projectRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    paddingRight: 4,
  },
  chevronBtn: {
    width: 28,
    height: 28,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 2,
  },
  projectName: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 6,
    paddingVertical: 8,
  },
  projectNameText: { flexShrink: 1, fontSize: 14 },
  projectAddBtn: {
    minWidth: 40,
    height: 28,
    marginLeft: 4,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  projectEmpty: {
    fontSize: 12,
    paddingHorizontal: 28,
    paddingVertical: 6,
  },
  newProject: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginTop: 4,
  },
  newProjectText: { fontSize: 14 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  rowIndented: { marginLeft: 24 },
  unreadDot: { width: 7, height: 7, borderRadius: 4 },
  scheduled: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginHorizontal: 8,
    marginBottom: 6,
    paddingHorizontal: 8,
    paddingVertical: 10,
  },
  rowText: { flex: 1, fontSize: 14 },
  empty: { fontSize: 13, paddingHorizontal: 16, paddingVertical: 24, textAlign: "center" },
  footer: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  userInfo: { flex: 1 },
  userName: { fontSize: 14 },
  userEmail: { fontSize: 12 },
  gearBtn: { padding: 8 },
});
