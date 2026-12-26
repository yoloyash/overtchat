import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, Keyboard, StyleSheet, Text, View } from "react-native";
import { router, Stack, useLocalSearchParams, useNavigation } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  KeyboardAvoidingView,
  useKeyboardState,
} from "react-native-keyboard-controller";
import { randomUUID } from "expo-crypto";
import { Ionicons } from "@expo/vector-icons";
import {
  agentProviderMetadata,
  agentPromptWithHistory,
  isAgentProviderId,
  type AgentProviderId,
  type AgentSessionLaunchConfig,
} from "@overtchat/agent-bridge";
import { resolveAgentSessionDraftSelection } from "@overtchat/shared/agent-creation";
import { AgentProviderIcon } from "@/components/agents/AgentProviderIcon";
import { AgentHistoryText } from "@/components/agents/AgentAttachedHistory";
import { AgentComposer } from "@/components/agents/AgentComposer";
import {
  AgentControls,
  type AgentSettingsPanel,
} from "@/components/agents/AgentControls";
import {
  AgentSetupPicker,
  type AgentSetupPickerPanel,
} from "@/components/agents/AgentSetupPicker";
import {
  AgentButton,
  AgentFeedback,
  AgentNotice,
  AgentText,
} from "@/components/agents/AgentPrimitives";
import { ErrorNotice } from "@/components/ErrorNotice";
import { thinkingLabel } from "@/lib/agents/model";
import { recentAgentSetups, type AgentSetup } from "@/lib/agents/setups";
import { toastError } from "@/lib/toast";
import { useTheme } from "@/lib/theme";
import { useAgentConnections, useAgentCatalog } from "@/lib/queries/agents";
import { useAgentDraft } from "@/lib/agents/drafts";
import {
  readAgentProviderPreferences,
  rememberAgentProviderPreferences,
} from "@/lib/agents/createPreferences";
import { composerColumn } from "@/lib/layout";
import { agentJson } from "@/lib/agents/api";
import { getAuthClient } from "@/lib/auth/client";

/**
 * The Agents home: a new session with the agent and workspace used most
 * recently, or the ones the opener named. Pills above the composer switch
 * the machine, folder and agent; the draft follows the switch.
 */
export default function NewAgentScreen() {
  const { t } = useTranslation();
  const params = useLocalSearchParams<{
    workspace?: string;
    provider?: string;
    fork?: string;
    chooseWorkspace?: string;
    handoff?: string;
  }>();
  const { colors } = useTheme();
  const connections = useAgentConnections();
  const setups = useMemo(
    () => recentAgentSetups(connections.data ?? [], t),
    [connections.data, t],
  );
  const requested =
    params.workspace && isAgentProviderId(params.provider ?? "")
      ? { workspaceId: params.workspace, provider: params.provider as AgentProviderId }
      : null;
  // An agent without its own record of a folder starts from another agent's
  // record, so the folder is looked up by id alone.
  const folder = requested
    ? setups.find((setup) => setup.workspaceId === requested.workspaceId)
    : setups[0];
  const provider = requested?.provider ?? folder?.provider;
  // Opened without a setup, the screen writes the most recent one into its
  // route, as the web does, so activity elsewhere while a message is typed
  // cannot switch the folder or agent underneath it.
  const navigation = useNavigation<{
    setParams: (params: { workspace: string; provider: string }) => void;
  }>();
  const pin = requested ? undefined : setups[0];
  const pinWorkspace = pin?.workspaceId;
  const pinProvider = pin?.provider;
  useEffect(() => {
    if (!pinWorkspace || !pinProvider) return;
    navigation.setParams({ workspace: pinWorkspace, provider: pinProvider });
  }, [navigation, pinWorkspace, pinProvider]);

  if (!folder || !provider) {
    if (connections.isPending) {
      return (
        <View style={[styles.centered, { backgroundColor: colors.background }]}>
          <Stack.Screen options={{ title: t("agents.mobile.newSession.title") }} />
          <ActivityIndicator
            accessibilityLabel={t("agents.mobile.newSession.loadingWorkspaces")}
            color={colors.mutedForeground}
          />
        </View>
      );
    }
    if (connections.error) {
      return (
        <View style={{ flex: 1, backgroundColor: colors.background }}>
          <Stack.Screen options={{ title: t("agents.mobile.newSession.title") }} />
          <AgentFeedback
            error={connections.error.message}
            retry={() => void connections.refetch()}
          />
        </View>
      );
    }
    if (requested) {
      return (
        <View style={{ flex: 1, backgroundColor: colors.background }}>
          <Stack.Screen options={{ title: t("agents.mobile.newSession.title") }} />
          <AgentFeedback
            error={t("agents.mobile.errors.workspaceUnavailableDrawer")}
          />
        </View>
      );
    }
    return (
      <View style={[styles.centered, { backgroundColor: colors.background, gap: 12, padding: 24 }]}>
        <Stack.Screen options={{ title: t("agents.mobile.newSession.title") }} />
        <Ionicons name="folder-open-outline" size={32} color={colors.mutedForeground} />
        <AgentText title>{t("agents.mobile.newSession.emptyTitle")}</AgentText>
        <AgentText muted>
          {t("agents.mobile.newSession.emptyDescription")}
        </AgentText>
        <AgentButton
          label={t("agents.mobile.newSession.agentConnections")}
          icon="settings-outline"
          onPress={() => router.push("/settings/connections")}
        />
      </View>
    );
  }
  return (
    <NewAgent
      key={`${folder.workspaceId}:${provider}:${params.fork ?? ""}`}
      setups={setups}
      workspace={folder.workspaceId}
      provider={provider}
      folder={folder}
      chooseWorkspace={params.chooseWorkspace === "1"}
      fork={params.fork}
      handoff={params.handoff === "1"}
    />
  );
}

function NewAgent({
  setups,
  workspace,
  provider,
  folder,
  fork,
  chooseWorkspace,
  handoff = false,
}: {
  setups: AgentSetup[];
  workspace: string;
  provider: AgentProviderId;
  folder: AgentSetup;
  fork?: string;
  chooseWorkspace?: boolean;
  /** The draft is a chat handoff, whose agent stays open. */
  handoff?: boolean;
}) {
  const { t } = useTranslation();
  const { colors, fonts } = useTheme();
  const authSession = getAuthClient().useSession();
  const isAdmin =
    (authSession.data?.user as { role?: string | null } | undefined)?.role ===
    "admin";
  const insets = useSafeAreaInsets();
  const headerHeight = useHeaderHeight();
  const keyboard = useKeyboardState((state) => state.isVisible);
  const name = folder.workspaceName;
  const [picker, setPicker] = useState<AgentSetupPickerPanel | null>(
    chooseWorkspace ? "workspace" : null,
  );
  const catalog = useAgentCatalog(workspace, provider);
  // One draft for the whole screen, as on the web, so switching the setup
  // keeps what was typed. A fork carries its own history instead.
  const { draft, setDraft, storageError, saveDraftToSession } = useAgentDraft(
    fork ? `fork:${fork}` : "new:agent",
  );
  const [config, setConfig] = useState<AgentSessionLaunchConfig>(
    draft.forkContext?.launchConfig ?? {},
  );
  const [settings, setSettings] = useState<AgentSettingsPanel | null>(null);
  const [pending, setPending] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const lock = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [error, setError] = useState<string>();
  // The screen is keyed by provider, so the choices last made for it are read
  // once; picks made here take precedence anyway.
  const [preferences] = useState(() => readAgentProviderPreferences(provider));
  const selection = resolveAgentSessionDraftSelection({
    provider,
    catalog: catalog.data,
    preferences,
    modelId: config.model ?? "",
    thinkingOptionId: config.thinkingOptionId ?? "",
    modeId: config.modeId ?? "",
  });
  const model = selection.model;

  async function send() {
    if (
      lock.current ||
      !catalog.data ||
      !model ||
      (!draft.message.trim() && !draft.images.length)
    )
      return;
    lock.current = true;
    setPending(true);
    setError(undefined);
    let sessionId: string | undefined;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 150_000);
    const images = draft.images.map(({ uploadId, filename, mediaType }) => ({
      uploadId,
      filename,
      mediaType,
    }));
    let message: string;
    try {
      message = agentPromptWithHistory(
        draft.message.trim(),
        draft.forkContext?.text,
      );
    } catch (cause) {
      setError(String(cause));
      lock.current = false;
      setPending(false);
      clearTimeout(timer);
      return;
    }
    const command = {
      type: "prompt" as const,
      message,
      ...(images.length ? { images } : {}),
      clientMessageId: randomUUID(),
    };
    rememberAgentProviderPreferences(provider, {
      model: model.id,
      ...(selection.modeId ? { mode: selection.modeId } : {}),
      ...(selection.thinkingOptionId
        ? { thinkingByModel: { [model.id]: selection.thinkingOptionId } }
        : {}),
    });
    try {
      const result = await agentJson<{ session: { id: string } }>(
        `/api/agent-workspaces/${encodeURIComponent(workspace)}/sessions`,
        {
          provider,
          launchConfig: {
            model: model.id,
            ...(selection.thinkingOptionId
              ? { thinkingOptionId: selection.thinkingOptionId }
              : {}),
            ...(selection.modeId ? { modeId: selection.modeId } : {}),
          },
        },
        controller.signal,
      );
      sessionId = result.session.id;
      // Preserve the first prompt and its identity in the new chat before sending.
      // If delivery fails, retry from that chat instead of creating another session.
      if (!mounted.current) {
        saveDraftToSession(sessionId, {
          ...draft,
          message,
          forkContext: undefined,
          pending: undefined,
        });
        return;
      }
      const submittedDraft = {
        ...draft,
        message,
        forkContext: undefined,
        pending: { fingerprint: JSON.stringify({ message, images }), command },
      };
      saveDraftToSession(sessionId, submittedDraft);
      // Name the session before its first prompt, or the agent titles it from
      // the attached history. A failed rename must not block the conversation.
      if (draft.forkContext?.title) {
        await agentJson(
          `/api/agent-sessions/${encodeURIComponent(sessionId)}`,
          { type: "set_session_name", name: draft.forkContext.title },
          controller.signal,
        ).catch(() => undefined);
      }
      await agentJson(
        `/api/agent-sessions/${encodeURIComponent(sessionId)}`,
        command,
        controller.signal,
      );
      saveDraftToSession(sessionId, (current) =>
        current === submittedDraft ? { message: "", images: [] } : current,
      );
    } catch (cause) {
      if (!mounted.current) return;
      if (!sessionId)
        setError(
          t("agents.mobile.errors.startSessionFailedHint", {
            message:
              cause instanceof Error
                ? cause.message
                : t("agents.mobile.errors.startSessionFailed"),
          }),
        );
      else
        toastError(
          t("agents.mobile.errors.firstMessageUnconfirmed"),
          cause,
        );
    } finally {
      clearTimeout(timer);
      if (sessionId) {
        setDraft(
          (current) =>
            current === draft ? { message: "", images: [] } : current,
          true,
        );
        if (mounted.current) {
          // The conversation lives beside the chat screen, outside this
          // stack, so a replace would leave this screen behind: pop it first.
          if (router.canGoBack()) router.back();
          router.navigate({
            pathname: "/agent/[id]",
            params: { id: sessionId, workspace, name },
          });
        }
      }
      lock.current = false;
      if (mounted.current) setPending(false);
    }
  }
  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.background }}
      behavior="padding"
      keyboardVerticalOffset={headerHeight}
    >
      <Stack.Screen options={{ title: t("agents.mobile.newSession.title") }} />
      <View style={styles.hero}>
        <AgentProviderIcon provider={provider} size={40} />
        <AgentText title>
          {t("agents.newSession.heading", {
            provider: agentProviderMetadata(provider).label,
          })}
        </AgentText>
        <Text
          numberOfLines={1}
          style={{
            color: colors.mutedForeground,
            fontFamily: fonts.sansRegular,
            fontSize: 14,
          }}
        >
          {name} · {folder.hostLabel}
        </Text>
      </View>
      <View
        style={{
          ...composerColumn,
          paddingHorizontal: 12,
          paddingTop: 8,
          paddingBottom: keyboard ? 8 : 12 + insets.bottom,
          gap: 8,
        }}
      >
        {catalog.isPending && (
          <ActivityIndicator
            accessibilityLabel={t("agents.mobile.newSession.loadingModels")}
            color={colors.mutedForeground}
          />
        )}
        {!!(
          error ||
          storageError ||
          catalog.error ||
          (catalog.data && !model)
        ) && (
          <ErrorNotice
            message={
              error ??
              storageError ??
              catalog.error?.message ??
              t("agents.mobile.errors.noModelsAvailable")
            }
            action={
              catalog.error
                ? { label: t("common.actions.retry"), onPress: () => void catalog.refetch() }
                : undefined
            }
          />
        )}
        {draft.forkContext && (
          <AgentNotice
            icon="git-branch-outline"
            message={t("agents.mobile.newSession.chatHistoryAttachedIn", {
              workspace: name,
            })}
            actions={[
              {
                label: t(
                  historyOpen
                    ? "common.actions.showLess"
                    : "common.actions.showMore",
                ),
                onPress: () => setHistoryOpen((current) => !current),
              },
              {
                label: t("agents.mobile.newSession.changeWorkspace"),
                onPress: () => setPicker("workspace"),
              },
              {
                label: t("agents.mobile.newSession.removeHistory"),
                onPress: () =>
                  setDraft(
                    ({ forkContext: _context, ...current }) => current,
                    true,
                  ),
              },
            ]}
          />
        )}
        {draft.forkContext && historyOpen && (
          <AgentHistoryText text={draft.forkContext.text} />
        )}
        <AgentSetupPicker
          setups={setups}
          workspaceId={workspace}
          provider={provider}
          // A fork keeps its agent: history only reads back on the same one.
          // A handoff may still choose another agent.
          lockedProvider={draft.forkContext && !handoff ? provider : null}
          open={picker}
          onOpen={setPicker}
          onChange={(setup) =>
            router.setParams({
              workspace: setup.workspaceId,
              provider: setup.provider,
              chooseWorkspace: "0",
            })
          }
        />
        <AgentComposer
          draft={draft}
          setDraft={setDraft}
          commands={[]}
          provider={provider}
          supportsImages={model?.input.includes("image") === true}
          disabled={!catalog.data || !model}
          sending={pending}
          running={false}
          isAdmin={isAdmin}
          modelLabel={model?.label ?? t("agents.composer.loadingModel")}
          thinkingLabel={thinkingLabel(model ?? undefined, selection.thinkingOptionId)}
          permission={(() => {
            const mode = selection.modes.find((item) => item.id === selection.modeId);
            return mode ? { label: mode.label, dangerous: mode.dangerous === true } : undefined;
          })()}
          onSettings={() => {
            Keyboard.dismiss();
            setSettings("settings");
          }}
          onPermissions={() => {
            Keyboard.dismiss();
            setSettings("permissions");
          }}
          onSend={() => void send()}
          onStop={() => {}}
        />
      </View>
      <AgentControls
        visible={settings !== null}
        initialPanel={settings ?? "settings"}
        provider={provider}
        onClose={() => setSettings(null)}
        models={catalog.data?.models ?? []}
        modelId={model?.id ?? ""}
        modes={selection.modes}
        modeId={selection.modeId}
        thinking={selection.thinkingOptionId}
        disabled={pending}
        onModel={(next) => {
          setConfig((value) => ({
            ...value,
            model: next.id,
            thinkingOptionId: undefined,
          }));
          rememberAgentProviderPreferences(provider, { model: next.id });
        }}
        onMode={(mode) => {
          setConfig((value) => ({ ...value, modeId: mode.id }));
          rememberAgentProviderPreferences(provider, { mode: mode.id });
        }}
        onThinking={(option) => {
          setConfig((value) => ({ ...value, thinkingOptionId: option.id }));
          if (model)
            rememberAgentProviderPreferences(provider, {
              model: model.id,
              thinkingByModel: { [model.id]: option.id },
            });
        }}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  centered: { flex: 1, alignItems: "center", justifyContent: "center" },
  hero: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    gap: 10,
    padding: 24,
  },
});
