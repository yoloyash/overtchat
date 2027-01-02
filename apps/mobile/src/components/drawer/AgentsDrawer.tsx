import type { BottomSheetModal } from "@gorhom/bottom-sheet";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import { FlashList } from "@shopify/flash-list";
import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import * as SecureStore from "expo-secure-store";
import { useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { agentProviderMetadata } from "@overtchat/agent-bridge";
import {
  agentAttentionSections,
  agentSessionDisplayTitle,
  type AgentSessionState,
} from "@overtchat/shared/agent-attention";
import {
  AgentMenu,
  type AgentMenuItem,
  type AgentMenuSection,
} from "@/components/agents/AgentMenu";
import { AgentSessionRow } from "@/components/agents/AgentNavigation";
import { AgentSessionStatusIcon } from "@/components/agents/AgentSessionStatus";
import { RenameSheet } from "@/components/ui/RenameSheet";
import { useMeasuredPopoverAnchor } from "@/components/ui/useMeasuredPopoverAnchor";
import {
  agentDrawerEntries,
  type AgentAttentionItem,
  type AgentDrawerEntry,
  type AgentDrawerGrouping,
} from "@/lib/agents/attention";
import {
  agentHostLabel,
  groupWorkspaces,
  workspaceNewSessionParams,
  type WorkspaceGroup,
} from "@/lib/agents/workspaces";
import {
  useAgentCommand,
  useAgentConnections,
  useSetAgentSessionPin,
  useSetAgentSessionRead,
  useSyncAgentWorkspaces,
} from "@/lib/queries/agents";
import { useTheme } from "@/lib/theme";
import { toastError, toastSuccess } from "@/lib/toast";
import { useNow } from "@/lib/useNow";
import { agentSessionRowMenuItems } from "./agentSessionRowMenu";

// Kept per device, like the web sidebar's grouping and folded groups.
const GROUPING_KEY = "overtchat.drawer.agentGrouping";
const COLLAPSED_KEY = "overtchat.drawer.agentGroupsCollapsed";

// The list keeps the rows on screen where they are by default, which leaves a
// session that arrives above them (a new one, one that now needs input) out
// of view above the top. A sidebar shows it instead.
const LIST_POSITION = { disabled: true } as const;

function readGrouping(): AgentDrawerGrouping {
  return SecureStore.getItem(GROUPING_KEY) === "workspace" ? "workspace" : "status";
}

function readCollapsed(): string[] {
  try {
    const value = JSON.parse(SecureStore.getItem(COLLAPSED_KEY) ?? "[]");
    return Array.isArray(value) ? value.filter((key) => typeof key === "string") : [];
  } catch {
    return [];
  }
}

/** The session an agent screen shows, or null elsewhere. */
export function agentSessionIdForPath(pathname: string): string | null {
  const match = /^\/agent\/([^/]+)$/.exec(pathname);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
}

/**
 * The Agents half of the drawer: a new session, history, then every session
 * grouped by what it needs from you, or by folder.
 */
export function AgentsDrawer({
  connections,
  pathname,
  onNavigate,
}: {
  connections: ReturnType<typeof useAgentConnections>;
  pathname: string;
  onNavigate: () => void;
}) {
  const { colors, fonts, radii } = useTheme();
  const { t } = useTranslation();
  const [grouping, setGroupingState] = useState<AgentDrawerGrouping>(readGrouping);
  const [collapsed, setCollapsedState] = useState<string[]>(readCollapsed);
  const [showAllDone, setShowAllDone] = useState(false);
  const activeSessionId = agentSessionIdForPath(pathname);
  const groups = useMemo(
    () => groupWorkspaces(connections.data ?? []),
    [connections.data],
  );
  const entries = useMemo(
    () =>
      agentDrawerEntries(
        groups,
        {
          grouping,
          collapsed,
          showAllDone,
          activeSessionId,
        },
        t,
      ),
    [groups, grouping, collapsed, showAllDone, activeSessionId, t],
  );
  const sections = useMemo(() => agentAttentionSections(groups), [groups]);
  const working = useMemo(
    () => groups.some((group) => group.sessions.some(({ session }) => session.runtimeStatus === "running")),
    [groups],
  );
  // Running times tick each second; ages only need the minute.
  const now = useNow(working ? 1_000 : 30_000);
  const setRead = useSetAgentSessionRead();
  const setPin = useSetAgentSessionPin();
  const sync = useSyncAgentWorkspaces();
  const renameRef = useRef<BottomSheetModal>(null);
  const [renameTarget, setRenameTarget] = useState<{
    sessionId: string;
    provider: AgentAttentionItem["item"]["provider"];
    title: string | null;
  } | null>(null);

  function setGrouping(next: AgentDrawerGrouping) {
    SecureStore.setItem(GROUPING_KEY, next);
    setGroupingState(next);
  }
  function toggleCollapsed(key: string) {
    const next = collapsed.includes(key)
      ? collapsed.filter((item) => item !== key)
      : [...collapsed, key];
    SecureStore.setItem(COLLAPSED_KEY, JSON.stringify(next));
    setCollapsedState(next);
  }
  function openSession(entry: AgentAttentionItem) {
    onNavigate();
    router.navigate({
      pathname: "/agent/[id]",
      params: {
        id: entry.item.session.id,
        workspace: entry.item.workspaceId,
        name: entry.group.name,
      },
    });
  }
  function openWorkspace(group: WorkspaceGroup) {
    onNavigate();
    router.push({
      pathname: "/agents/workspace",
      params: { workspace: group.targets[0]!.workspace.id, name: group.name },
    });
  }
  function openRename(entry: AgentAttentionItem) {
    setRenameTarget({
      sessionId: entry.item.session.id,
      provider: entry.item.provider,
      title: agentSessionDisplayTitle(entry.item.session),
    });
    renameRef.current?.present();
  }
  function startSession(group?: WorkspaceGroup) {
    onNavigate();
    if (!group) {
      router.navigate("/agents");
      return;
    }
    router.navigate({ pathname: "/agents", params: workspaceNewSessionParams(group) });
  }
  function markAllRead() {
    for (const entry of sections.ready) {
      setRead.mutate({ sessionId: entry.item.session.id, read: true });
    }
  }
  function refresh() {
    sync.mutate(undefined, {
      onSuccess: (result) => {
        if (result.failures.length) {
          toastError(
            t("sidebar.mobile.agents.partialRefreshError"),
            new Error(result.failures.map((failure) => failure.message).join("\n")),
          );
        } else {
          toastSuccess(t("agents.refresh.successTitle"));
        }
      },
      onError: (error) => toastError(t("sidebar.mobile.agents.refreshError"), error),
    });
  }

  const readyCount = sections.ready.length;
  const listActions: AgentMenuItem[] = [];
  if (readyCount > 0) {
    listActions.push({
      key: "read-all",
      label: t("sidebar.agents.markAllAsRead"),
      icon: "checkmark-done-outline",
      onSelect: markAllRead,
    });
  }
  listActions.push(
    {
      key: "add-workspace",
      label: t("sidebar.agents.addWorkspaceEllipsis"),
      icon: "add-circle-outline",
      onSelect: () => {
        onNavigate();
        router.push("/settings/connections");
      },
    },
    {
      key: "refresh",
      label: t("sidebar.agents.refreshSessions"),
      icon: "refresh-outline",
      disabled: sync.isPending,
      onSelect: refresh,
    },
  );
  const listOptions: AgentMenuSection[] = [
    {
      items: [
        grouping === "status"
          ? {
              key: "group-workspace",
              label: t("sidebar.mobile.agents.groupByWorkspace"),
              icon: "folder-outline",
              onSelect: () => setGrouping("workspace"),
            }
          : {
              key: "group-status",
              label: t("sidebar.mobile.agents.groupByStatus"),
              icon: "pulse-outline",
              onSelect: () => setGrouping("status"),
            },
      ],
    },
    { items: listActions },
  ];

  return (
    <>
      <View style={styles.header}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("sidebar.nav.newAgent")}
          onPress={() => startSession()}
          style={({ pressed }) => [
            styles.newAgent,
            {
              backgroundColor: pressed ? colors.accent : "transparent",
              borderRadius: radii.md,
            },
          ]}
        >
          <Ionicons name="create-outline" size={20} color={colors.foreground} />
          <Text
            style={[
              styles.newAgentText,
              { color: colors.foreground, fontFamily: fonts.sansSemiBold },
            ]}
          >
            {t("sidebar.nav.newAgent")}
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("sidebar.mobile.agents.searchSessionsLabel")}
          onPress={() => {
            onNavigate();
            router.push({ pathname: "/agents/history", params: { focus: "1" } });
          }}
          hitSlop={8}
          style={({ pressed }) => [
            styles.iconButton,
            {
              backgroundColor: pressed ? colors.accent : "transparent",
              borderRadius: radii.pill,
            },
          ]}
        >
          <Ionicons name="search-outline" size={20} color={colors.foreground} />
        </Pressable>
      </View>
      <View style={[styles.divider, { backgroundColor: colors.border }]} />
      <View style={styles.list}>
        <FlashList<AgentDrawerEntry>
          // A refresh that fails keeps the sessions already listed; the next
          // poll tries again. Only a list that never loaded shows the error.
          data={connections.data ? entries : []}
          keyExtractor={(entry) => entry.key}
          getItemType={(entry) => entry.kind}
          maintainVisibleContentPosition={LIST_POSITION}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          refreshing={connections.refreshing}
          onRefresh={() => void connections.refresh()}
          ListHeaderComponent={
            <ListLabel
              label={
                grouping === "workspace"
                  ? t("sidebar.agents.workspacesHeading")
                  : t("sidebar.agents.sessionsHeading")
              }
              options={listOptions}
            />
          }
          ListEmptyComponent={
            connections.isPending ? (
              <ActivityIndicator color={colors.mutedForeground} style={{ marginTop: 24 }} />
            ) : connections.error ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("sidebar.mobile.agents.retryLoadLabel")}
                onPress={() => void connections.refetch()}
                style={{ padding: 16 }}
              >
                <Text
                  style={[
                    styles.empty,
                    { color: colors.destructive, fontFamily: fonts.sansRegular },
                  ]}
                >
                  {t("sidebar.mobile.agents.loadError")}
                </Text>
              </Pressable>
            ) : null
          }
          renderItem={({ item: entry }) => {
            switch (entry.kind) {
              case "pinned":
                return (
                  <GroupHeader
                    label={entry.label}
                    collapsed={entry.collapsed}
                    onToggle={() => toggleCollapsed(entry.key)}
                  />
                );
              case "group":
                return (
                  <GroupHeader
                    label={entry.label}
                    state={entry.state}
                    collapsed={entry.collapsed}
                    onToggle={() => toggleCollapsed(entry.key)}
                  />
                );
              case "workspace":
                return (
                  <WorkspaceHeader
                    group={entry.group}
                    state={entry.state}
                    collapsed={entry.collapsed}
                    onToggle={() => toggleCollapsed(entry.key)}
                    onOpen={() => openWorkspace(entry.group)}
                    onNewSession={() => startSession(entry.group)}
                  />
                );
              case "session":
                return (
                  <SessionRow
                    entry={entry.entry}
                    context={entry.context}
                    now={now}
                    selected={entry.entry.item.session.id === activeSessionId}
                    onOpen={() => openSession(entry.entry)}
                    onRename={() => openRename(entry.entry)}
                    onOpenWorkspace={() => openWorkspace(entry.entry.group)}
                    onSetRead={(read) =>
                      setRead.mutate({ sessionId: entry.entry.item.session.id, read })
                    }
                    onSetPinned={(pinned) =>
                      setPin.mutate(
                        { sessionId: entry.entry.item.session.id, change: { pinned } },
                        {
                          onError: (error) =>
                            toastError(t("agents.errors.pinSaveFailed"), error),
                        },
                      )
                    }
                  />
                );
              case "more":
                return (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={
                      entry.expanded
                        ? t("sidebar.mobile.agents.showFewerSessions")
                        : t("sidebar.mobile.agents.showMoreSessions", {
                            count: entry.hidden,
                          })
                    }
                    accessibilityState={{ expanded: entry.expanded }}
                    onPress={() => setShowAllDone((current) => !current)}
                    style={({ pressed }) => [
                      styles.more,
                      {
                        borderRadius: radii.md,
                        backgroundColor: pressed ? colors.muted : "transparent",
                      },
                    ]}
                  >
                    <Ionicons
                      name={entry.expanded ? "chevron-up" : "chevron-down"}
                      size={14}
                      color={colors.mutedForeground}
                    />
                    <Text
                      style={[
                        styles.moreText,
                        { color: colors.mutedForeground, fontFamily: fonts.sansRegular },
                      ]}
                    >
                      {entry.expanded
                        ? t("common.actions.showLess")
                        : t("common.actions.showCountMore", {
                            count: entry.hidden,
                          })}
                    </Text>
                  </Pressable>
                );
              case "empty":
                return (
                  <Text
                    style={[
                      styles.emptyRow,
                      { color: colors.mutedForeground, fontFamily: fonts.sansRegular },
                    ]}
                  >
                    {entry.text}
                  </Text>
                );
            }
          }}
        />
      </View>
      <AgentSessionRenameSheet sheetRef={renameRef} target={renameTarget} />
    </>
  );
}

/** The list's heading, with its options behind a kebab as on the web. */
function ListLabel({
  label,
  options,
}: {
  label: string;
  options: AgentMenuSection[];
}) {
  const { colors, fonts, radii } = useTheme();
  const { t } = useTranslation();
  const menu = useMeasuredPopoverAnchor();
  return (
    <View style={styles.listLabel}>
      <Text
        accessibilityRole="header"
        style={[
          styles.sectionLabel,
          { color: colors.mutedForeground, fontFamily: fonts.sansMedium },
        ]}
      >
        {label}
      </Text>
      <View ref={menu.anchorRef} collapsable={false}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("sidebar.agents.listOptionsLabel")}
          onPress={menu.open}
          hitSlop={8}
          style={({ pressed }) => [
            styles.optionsButton,
            {
              borderRadius: radii.sm,
              backgroundColor: pressed ? colors.muted : "transparent",
            },
          ]}
        >
          <Ionicons name="ellipsis-horizontal" size={16} color={colors.mutedForeground} />
        </Pressable>
      </View>
      <AgentMenu
        from={menu.anchorRect}
        visible={menu.visible}
        title={t("sidebar.agents.listOptionsTitle")}
        sections={options}
        onClose={menu.close}
      />
    </View>
  );
}

/**
 * A group's heading, which folds. A status group wears the mark its rows do;
 * the Pinned group, whose rows are in any state, wears a pin.
 */
function GroupHeader({
  label,
  state,
  collapsed,
  onToggle,
}: {
  label: string;
  state?: AgentSessionState;
  collapsed: boolean;
  onToggle: () => void;
}) {
  const { colors, fonts, radii } = useTheme();
  const { t } = useTranslation();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={
        collapsed
          ? t("sidebar.mobile.agents.expandGroup", { name: label })
          : t("sidebar.mobile.agents.collapseGroup", { name: label })
      }
      accessibilityState={{ expanded: !collapsed }}
      onPress={onToggle}
      style={({ pressed }) => [
        styles.groupHeader,
        {
          borderRadius: radii.md,
          backgroundColor: pressed ? colors.muted : "transparent",
        },
      ]}
    >
      <View style={styles.groupMark}>
        {collapsed ? (
          <Ionicons name="chevron-forward" size={13} color={colors.mutedForeground} />
        ) : state ? (
          <AgentSessionStatusIcon state={state} />
        ) : (
          <Ionicons name="pin-outline" size={13} color={colors.mutedForeground} />
        )}
      </View>
      <Text
        numberOfLines={1}
        style={[
          styles.groupLabel,
          { color: colors.mutedForeground, fontFamily: fonts.sansMedium },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

/**
 * A folder's heading in the workspace grouping. Closed, it shows the most
 * urgent state of its sessions; a long press opens the folder's own screen.
 */
function WorkspaceHeader({
  group,
  state,
  collapsed,
  onToggle,
  onOpen,
  onNewSession,
}: {
  group: WorkspaceGroup;
  state: AgentSessionState;
  collapsed: boolean;
  onToggle: () => void;
  onOpen: () => void;
  onNewSession: () => void;
}) {
  const { colors, fonts, radii } = useTheme();
  const { t } = useTranslation();
  const count = group.sessions.length;
  return (
    <View style={styles.workspaceRow}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          collapsed
            ? t("sidebar.agents.expandWorkspace", { name: group.name })
            : t("sidebar.agents.collapseWorkspace", { name: group.name })
        }
        accessibilityState={{ expanded: !collapsed }}
        accessibilityHint={t("sidebar.mobile.agents.workspaceLongPressHint")}
        onPress={onToggle}
        onLongPress={() => {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
          onOpen();
        }}
        delayLongPress={300}
        style={({ pressed }) => [
          styles.workspaceHeader,
          {
            borderRadius: radii.md,
            backgroundColor: pressed ? colors.muted : "transparent",
          },
        ]}
      >
        <View style={styles.groupMark}>
          {collapsed && state !== "idle" ? (
            <AgentSessionStatusIcon state={state} />
          ) : (
            <Ionicons
              name={collapsed ? "chevron-forward" : "chevron-down"}
              size={13}
              color={colors.mutedForeground}
            />
          )}
        </View>
        <View style={styles.workspaceBody}>
          <Text
            numberOfLines={1}
            style={[
              styles.workspaceName,
              { color: colors.foreground, fontFamily: fonts.sansMedium },
            ]}
          >
            {group.name}
          </Text>
          <Text
            numberOfLines={1}
            style={[
              styles.workspaceMeta,
              { color: colors.mutedForeground, fontFamily: fonts.sansRegular },
            ]}
          >
            {t("sidebar.mobile.agents.workspaceMeta", {
              host: agentHostLabel(group.host, t),
              count,
            })}
          </Text>
        </View>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("sidebar.agents.newSessionIn", { name: group.name })}
        onPress={onNewSession}
        hitSlop={8}
        style={({ pressed }) => [
          styles.workspaceAdd,
          {
            borderRadius: radii.sm,
            backgroundColor: pressed ? colors.muted : "transparent",
          },
        ]}
      >
        <Ionicons name="add" size={18} color={colors.mutedForeground} />
      </Pressable>
    </View>
  );
}

/** A session row whose long press offers read state, pinning and its workspace. */
function SessionRow({
  entry,
  context,
  now,
  selected,
  onOpen,
  onRename,
  onOpenWorkspace,
  onSetRead,
  onSetPinned,
}: {
  entry: AgentAttentionItem;
  context: "all" | "workspace";
  now: number;
  selected: boolean;
  onOpen: () => void;
  onRename: () => void;
  onOpenWorkspace: () => void;
  onSetRead: (read: boolean) => void;
  onSetPinned: (pinned: boolean) => void;
}) {
  const menu = useMeasuredPopoverAnchor();
  const { t } = useTranslation();
  const sections: AgentMenuSection[] = [
    {
      items: agentSessionRowMenuItems(
        {
          entry,
          renameSupported:
            agentProviderMetadata(entry.item.provider).capabilities
              .renameSession !== false,
          onSetRead,
          onSetPinned,
          onRename,
          onOpenWorkspace,
        },
        t,
      ),
    },
  ];
  return (
    <View ref={menu.anchorRef} collapsable={false}>
      <AgentSessionRow
        entry={entry}
        context={context}
        now={now}
        selected={selected}
        onPress={onOpen}
        onLongPress={() => {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
          menu.open();
        }}
      />
      <AgentMenu
        from={menu.anchorRect}
        visible={menu.visible}
        title={
          entry.item.session.name ||
          entry.item.session.firstMessage ||
          t("agents.session.newSession")
        }
        sections={sections}
        onClose={menu.close}
      />
    </View>
  );
}

/**
 * Rename for a drawer row. The name lives in the agent's own session, so this
 * goes through the connector, which starts the session if it is idle; the row
 * cannot own the sheet because a renamed session changes group.
 */
function AgentSessionRenameSheet({
  sheetRef,
  target,
}: {
  sheetRef: React.RefObject<BottomSheetModal | null>;
  target: {
    sessionId: string;
    provider: AgentAttentionItem["item"]["provider"];
    title: string | null;
  } | null;
}) {
  const { t } = useTranslation();
  const command = useAgentCommand(target?.sessionId ?? "");
  const provider = target ? agentProviderMetadata(target.provider) : null;

  async function submit(_id: string, name: string) {
    try {
      await command.mutateAsync({ type: "set_session_name", name });
      toastSuccess(t("agents.mobile.session.renamedToast"));
    } catch (error) {
      toastError(
        t("agents.session.commandFailed", { provider: provider?.label ?? "" }),
        error,
      );
    }
  }

  return (
    <RenameSheet
      ref={sheetRef}
      targetId={target?.sessionId ?? null}
      initialTitle={target?.title ?? null}
      heading={t("agents.session.rename")}
      placeholder={t("agents.mobile.session.namePlaceholder")}
      maxLength={120}
      onSubmit={submit}
    />
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 8,
    paddingVertical: 6,
    gap: 4,
  },
  newAgent: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 8,
    paddingVertical: 10,
  },
  newAgentText: { fontSize: 15 },
  iconButton: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
  },
  divider: { height: StyleSheet.hairlineWidth, marginHorizontal: 12 },
  list: { flex: 1 },
  listContent: { paddingHorizontal: 8, paddingBottom: 16 },
  listLabel: {
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: 12,
    paddingRight: 4,
    paddingTop: 12,
    paddingBottom: 2,
    gap: 8,
  },
  sectionLabel: {
    flex: 1,
    fontSize: 11,
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  optionsButton: {
    width: 28,
    height: 28,
    alignItems: "center",
    justifyContent: "center",
  },
  groupHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: 40,
    paddingLeft: 10,
    paddingRight: 12,
    marginTop: 6,
  },
  groupMark: { width: 14, alignItems: "center", justifyContent: "center" },
  groupLabel: { flex: 1, fontSize: 13 },
  workspaceRow: { flexDirection: "row", alignItems: "center", marginTop: 4 },
  workspaceHeader: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: 48,
    paddingLeft: 10,
    paddingRight: 4,
    paddingVertical: 6,
  },
  workspaceBody: { flex: 1, minWidth: 0, gap: 2 },
  workspaceName: { fontSize: 14, lineHeight: 18 },
  workspaceMeta: { fontSize: 12, lineHeight: 16 },
  workspaceAdd: {
    width: 32,
    height: 32,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 4,
  },
  more: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: 40,
    paddingLeft: 10,
    paddingRight: 12,
  },
  moreText: { fontSize: 13 },
  empty: { fontSize: 13, textAlign: "center" },
  emptyRow: { fontSize: 13, paddingHorizontal: 12, paddingVertical: 8 },
});
