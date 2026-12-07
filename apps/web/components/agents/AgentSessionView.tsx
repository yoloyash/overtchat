"use client";

import { AlertsIntro } from "@/components/AlertsIntro";
import { ErrorNotice } from "@/components/ui/error-notice";
import { generateId } from "ai";
import { agentRewindOptions } from "@overtchat/shared/agent-presentation";

import { isAgentQuestion } from "@overtchat/shared/agent-interaction";
import { AgentQuestionCard } from "./AgentQuestionCard";
import { AgentApprovalCard } from "./AgentApprovalCard";

import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  Loader2,
  LockKeyhole,
  RefreshCw,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { SidebarToggle } from "@/components/SidebarToggle";
import { toast } from "@/components/ui/toast";
import { AGENT_GOAL_STATUSES } from "@overtchat/agent-bridge";
import type {
  AgentCollaborationMode,
  AgentGoal,
  AgentMode,
  AgentPromptImage,
  AgentProviderId,
  AgentRuntimeSnapshot,
  AgentSessionCommand,
  AgentUsageSnapshot,
} from "@overtchat/agent-bridge";
import { agentProviderMetadata } from "@overtchat/agent-bridge";
import {
  useAgentSession,
  useAgentSessionCommand,
  useAgentSessionUsage,
} from "@/lib/queries/agentSessions";
import { agentConnectionListQuery } from "@/lib/queries/agentConnections";
import { commandForAgentSessionSubmit } from "@/lib/agents/sessionCommands";
import { latestAgentTaskList } from "@/lib/agents/presentation";
import {
  agentForkDraftKey,
  agentSessionDraftRestoreKey,
  resolveAgentSessionThinking,
} from "@/lib/agents/sessionDraft";
import { agentComposerDraftScope } from "@/lib/chat/composer-drafts";
import {
  AGENT_CREATE_PREFERENCES_KEY,
  DEFAULT_AGENT_CREATE_PREFERENCES,
  mergeAgentProviderPreferences,
  parseAgentCreatePreferences,
} from "@/lib/agents/createPreferences";
import { motionClasses } from "@/lib/motion";
import { useLocalStorage } from "@/lib/useLocalStorage";
import { usePaneResize } from "@/lib/usePaneResize";
import { cn } from "@/lib/utils";
import { AgentComposer, type AgentComposerHandle } from "./AgentComposer";
import { FileDropZone } from "@/components/chat/FileDropZone";
import { agentImageDropLabels } from "@/lib/agents/imageDrop";
import { terminalOutputQuote } from "./terminal-presentation";
import {
  AgentInteractionDialog,
  AgentSessionStatsDialog,
  AgentUsageDialog,
  CompactAgentSessionDialog,
  RenameAgentSessionDialog,
} from "./AgentSessionDialogs";
import { AgentMessageList } from "./AgentMessageList";
import { MiniSpeechPlayer } from "@/components/chat/MiniSpeechPlayer";
import { useSpeech } from "@/lib/useSpeech";
import { authClient } from "@/lib/auth/client";
import {
  agentSessionCanPin,
  agentSessionIsPinned,
} from "@/lib/agents/attention";
import { useSetAgentSessionPin } from "@/lib/queries/agentSessionPin";
import {
  useAgentSessionListItem,
  useMarkAgentSessionSeen,
} from "@/lib/queries/agentSessionRead";
import type { AgentRunActivity } from "./AgentActivity";
import { AgentSessionContext } from "./AgentSessionContext";
import { AgentSessionHeader } from "./AgentSessionHeader";
import { AgentWorkspacePane } from "./AgentWorkspacePane";
import {
  AgentWorkspaceNavigationProvider,
  type AgentWorkspaceFileSelection,
} from "./AgentWorkspaceNavigationContext";

type UnknownRecord = Record<string, unknown>;

const DEFAULT_WORKSPACE_PANE_WIDTH = 512;
const MIN_WORKSPACE_PANE_WIDTH = 352;
const MAX_WORKSPACE_PANE_WIDTH = 960;
const MIN_TRANSCRIPT_WIDTH = 480;
const WORKSPACE_PANE_WIDTH_KEY = "overtchat:agent-workspace-pane-width";
const DEFAULT_TERMINAL_PANE_HEIGHT = 288;
const MIN_TERMINAL_PANE_HEIGHT = 160;
const MAX_TERMINAL_PANE_HEIGHT = 720;
const MIN_TRANSCRIPT_HEIGHT = 240;
const TERMINAL_PANE_HEIGHT_KEY = "overtchat:agent-terminal-pane-height";

const AgentTerminalPane = lazy(
  () =>
    import("./AgentTerminalPane").then((module) => ({ default: module.AgentTerminalPane })),
);

function recordOf(value: unknown): UnknownRecord | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as UnknownRecord)
    : null;
}

function currentModel(
  snapshot: AgentRuntimeSnapshot,
): { provider: string; id: string } | null {
  const model = recordOf(snapshot.state.model);
  return typeof model?.provider === "string" &&
    typeof model.id === "string"
    ? { provider: model.provider, id: model.id }
    : null;
}

function sessionName(snapshot: AgentRuntimeSnapshot): string {
  const value = snapshot.state.sessionName;
  return typeof value === "string" ? value : "";
}

function collaborationModes(
  snapshot: AgentRuntimeSnapshot,
): AgentCollaborationMode[] {
  const value = snapshot.state.collaborationModes;
  if (!Array.isArray(value)) return [];
  return value.filter(
    (mode): mode is AgentCollaborationMode =>
      mode === "default" || mode === "plan",
  );
}

function currentCollaborationMode(
  snapshot: AgentRuntimeSnapshot,
): AgentCollaborationMode {
  return snapshot.state.collaborationMode === "plan" ? "plan" : "default";
}

function agentModes(snapshot: AgentRuntimeSnapshot): AgentMode[] {
  const value = snapshot.state.modes;
  if (!Array.isArray(value)) return [];
  return value.flatMap((value) => {
    const mode = recordOf(value);
    return typeof mode?.id === "string" &&
      typeof mode.label === "string" &&
      typeof mode.description === "string"
      ? [{
          id: mode.id,
          label: mode.label,
          description: mode.description,
          ...(mode.dangerous === true ? { dangerous: true } : {}),
        }]
      : [];
  });
}

function currentModeId(snapshot: AgentRuntimeSnapshot): string {
  return typeof snapshot.state.modeId === "string"
    ? snapshot.state.modeId
    : "";
}

function currentGoal(snapshot: AgentRuntimeSnapshot): AgentGoal | null {
  const goal = recordOf(snapshot.state.goal);
  if (
    typeof goal?.objective !== "string" ||
    typeof goal.status !== "string" ||
    !AGENT_GOAL_STATUSES.includes(goal.status as AgentGoal["status"])
  ) {
    return null;
  }
  return {
    objective: goal.objective,
    status: goal.status as AgentGoal["status"],
    tokenBudget:
      typeof goal.tokenBudget === "number" ? goal.tokenBudget : null,
    tokensUsed: typeof goal.tokensUsed === "number" ? goal.tokensUsed : 0,
    timeUsedSeconds:
      typeof goal.timeUsedSeconds === "number" ? goal.timeUsedSeconds : 0,
    createdAt: typeof goal.createdAt === "number" ? goal.createdAt : 0,
    updatedAt: typeof goal.updatedAt === "number" ? goal.updatedAt : 0,
  };
}

function workspaceFileSelection(value: unknown): AgentWorkspaceFileSelection | null {
  const record = recordOf(value);
  if (!record || typeof record.path !== "string" || !record.path) return null;
  const lineStart =
    typeof record.lineStart === "number" && record.lineStart > 0
      ? record.lineStart
      : undefined;
  const lineEnd =
    typeof record.lineEnd === "number" && record.lineEnd >= (lineStart ?? 1)
      ? record.lineEnd
      : undefined;
  const gitIgnored = record.gitIgnored === true;
  return {
    path: record.path,
    ...(lineStart ? { lineStart } : {}),
    ...(lineEnd ? { lineEnd } : {}),
    ...(gitIgnored ? { gitIgnored: true } : {}),
  };
}

function workspaceFileSelections(value: unknown): AgentWorkspaceFileSelection[] {
  if (!Array.isArray(value)) return [];
  const selections = value.flatMap((entry) => {
    const selection = workspaceFileSelection(entry);
    return selection ? [selection] : [];
  });
  return selections.filter(
    (selection, index) =>
      selections.findIndex((candidate) => candidate.path === selection.path) ===
      index,
  );
}

export function AgentSessionView({
  sessionId,
  provider,
  workspaceId,
  workspaceName,
  workspacePath,
  initialSessionName,
  hostLabel,
}: {
  sessionId: string;
  provider: AgentProviderId;
  workspaceId: string;
  workspaceName: string;
  workspacePath: string;
  initialSessionName: string;
  hostLabel: string;
}) {
  const { t } = useTranslation();
  const providerLabel = agentProviderMetadata(provider).label;
  const navigate = useNavigate();
  const session = useAgentSession(sessionId);
  useMarkAgentSessionSeen(sessionId);
  const listed = useAgentSessionListItem(sessionId);
  const setPin = useSetAgentSessionPin();
  const speech = useSpeech();
  const stopSpeech = speech.stop;
  useEffect(() => () => stopSpeech(), [sessionId, stopSpeech]);
  const { data: authSession } = authClient.useSession();
  const isAdmin = authSession?.user.role === "admin";
  const command = useAgentSessionCommand(sessionId);
  const usageCommand = useAgentSessionUsage(sessionId);
  // Read from the shared connection list, which refreshes after a rewind or
  // edit swaps the provider session behind this chat.
  const providerSessionId = useQuery({
    ...agentConnectionListQuery,
    select: (connections) =>
      connections
        .flatMap((connection) => connection.workspaces)
        .flatMap((workspace) => workspace.sessions)
        .find((item) => item.id === sessionId)?.providerSessionId ?? null,
  }).data ?? null;
  const [storedPreferences, setStoredPreferences] = useLocalStorage<unknown>(
    AGENT_CREATE_PREFERENCES_KEY,
    DEFAULT_AGENT_CREATE_PREFERENCES,
  );
  const preferences = useMemo(
    () => parseAgentCreatePreferences(storedPreferences),
    [storedPreferences],
  );
  const [renameOpen, setRenameOpen] = useState(false);
  const [compactOpen, setCompactOpen] = useState(false);
  const [usage, setUsage] = useState<AgentUsageSnapshot | null>(null);
  const [usageOpen, setUsageOpen] = useState(false);
  const [usageError, setUsageError] = useState("");
  const [sessionUsageOpen, setSessionUsageOpen] = useState(false);
  const [dialogError, setDialogError] = useState("");
  const [composerMenuOpen, setComposerMenuOpen] = useState(false);
  const [terminalExpanded, setTerminalExpanded] = useState(false);
  const [terminalDraft, setTerminalDraft] = useState<{ sessionId: string; text: string; revision: number } | null>(null);
  const consumeTerminalDraft = useCallback(() => setTerminalDraft(null), []);
  const terminalDraftRevision = useRef(0);
  const [restoredDraft, setRestoredDraft] = useState<{
    revision: number;
    text: string;
  } | null>(null);
  const [filesOpen, setFilesOpen] = useLocalStorage<boolean>(
    `overtchat:agent-workspace-pane:${sessionId}`,
    false,
  );
  const [terminalOpen, setTerminalOpen] = useLocalStorage<boolean>(
    `overtchat:agent-terminal-pane:${sessionId}`,
    false,
  );
  const [storedFileSelection, setStoredFileSelection] =
    useLocalStorage<unknown>(
      `overtchat:agent-workspace-file:${sessionId}`,
      null,
    );
  const [storedOpenFiles, setStoredOpenFiles] = useLocalStorage<unknown>(
    `overtchat:agent-workspace-tabs:${sessionId}`,
    [],
  );
  const selectedFile = useMemo(
    () => workspaceFileSelection(storedFileSelection),
    [storedFileSelection],
  );
  const openFiles = useMemo(
    () => workspaceFileSelections(storedOpenFiles),
    [storedOpenFiles],
  );
  const [viewportWidth, setViewportWidth] = useState(1440);
  const [viewportHeight, setViewportHeight] = useState(900);
  const [openedTerminalSession, setOpenedTerminalSession] = useState<string | null>(
    terminalOpen ? sessionId : null,
  );
  const paneResize = usePaneResize({
    storageKey: WORKSPACE_PANE_WIDTH_KEY,
    defaultSize: DEFAULT_WORKSPACE_PANE_WIDTH,
    minSize: MIN_WORKSPACE_PANE_WIDTH,
    maxSize: Math.min(
      MAX_WORKSPACE_PANE_WIDTH,
      viewportWidth - MIN_TRANSCRIPT_WIDTH,
    ),
    edge: "left",
  });
  const terminalResize = usePaneResize({
    storageKey: TERMINAL_PANE_HEIGHT_KEY,
    defaultSize: DEFAULT_TERMINAL_PANE_HEIGHT,
    minSize: MIN_TERMINAL_PANE_HEIGHT,
    maxSize: Math.min(
      MAX_TERMINAL_PANE_HEIGHT,
      viewportHeight - MIN_TRANSCRIPT_HEIGHT,
    ),
    edge: "top",
  });

  useEffect(() => {
    const updateViewport = () => {
      setViewportWidth(window.innerWidth);
      setViewportHeight(window.innerHeight);
    };
    updateViewport();
    window.addEventListener("resize", updateViewport);
    return () => window.removeEventListener("resize", updateViewport);
  }, []);

  useEffect(() => {
    if (
      !selectedFile ||
      openFiles.some((candidate) => candidate.path === selectedFile.path)
    ) {
      return;
    }
    setStoredOpenFiles([...openFiles, selectedFile]);
  }, [openFiles, selectedFile, setStoredOpenFiles]);

  const openWorkspaceFile = useCallback(
    (selection: AgentWorkspaceFileSelection) => {
      const existing = openFiles.findIndex(
        (candidate) => candidate.path === selection.path,
      );
      const next = [...openFiles];
      if (existing >= 0) {
        next[existing] = {
          ...selection,
          ...(selection.gitIgnored === undefined &&
            openFiles[existing]?.gitIgnored
            ? { gitIgnored: true }
            : {}),
        };
      } else next.push(selection);
      const selected = existing >= 0 ? next[existing] : selection;
      setStoredOpenFiles(next);
      setStoredFileSelection(selected);
      setFilesOpen(true);
    },
    [openFiles, setFilesOpen, setStoredFileSelection, setStoredOpenFiles],
  );
  const activateWorkspaceFile = useCallback(
    (path: string) => {
      const selection = openFiles.find((candidate) => candidate.path === path);
      if (selection) setStoredFileSelection(selection);
    },
    [openFiles, setStoredFileSelection],
  );
  const closeWorkspaceFile = useCallback(
    (path: string) => {
      const index = openFiles.findIndex((candidate) => candidate.path === path);
      if (index < 0) return;
      const next = openFiles.filter((candidate) => candidate.path !== path);
      setStoredOpenFiles(next);
      if (selectedFile?.path === path) {
        setStoredFileSelection(next[index] ?? next[index - 1] ?? null);
      }
    },
    [openFiles, selectedFile?.path, setStoredFileSelection, setStoredOpenFiles],
  );

  const workspaceNavigation = useMemo(
    () => ({ openFile: openWorkspaceFile }),
    [openWorkspaceFile],
  );
  const snapshot = session.data;

  useEffect(() => {
    const title = snapshot
      ? sessionName(snapshot) || initialSessionName
      : initialSessionName;
    document.title = `${title.trim() || workspaceName} · ${providerLabel}`;
  }, [initialSessionName, providerLabel, snapshot, workspaceName]);

  async function run(
    input: AgentSessionCommand,
    options: {
      chooseWorkspace?: boolean;
      closeRename?: boolean;
      closeCompact?: boolean;
      toastTitle?: string;
    } = {},
  ): Promise<boolean> {
    setDialogError("");
    try {
      const result = await command.mutateAsync(input);
      if (result.notice) {
        toast.warning(result.notice.message);
      }
      if (input.type === "fork_message") {
        if (!result.forkContext)
          throw new Error(t("agents.session.noForkHistory"));
        const draftId = generateId();
        window.sessionStorage.setItem(
          agentForkDraftKey(draftId),
          JSON.stringify(result.forkContext),
        );
        void navigate({
          to: "/agents/new",
          search: {
            workspaceId,
            provider,
            fork: draftId,
            chooseWorkspace: options.chooseWorkspace ? "1" : undefined,
          },
        });
        return true;
      }
      if (input.type === "rewind" || input.type === "edit_message") {
        if (!result.sessionId) {
          throw new Error(
            t("agents.session.noUpdatedSession", { provider: providerLabel }),
          );
        }
        const draft = result.draft;
        if (draft !== undefined) {
          if (result.sessionId === sessionId) {
            setRestoredDraft((current) => ({
              revision: (current?.revision ?? 0) + 1,
              text: draft,
            }));
            return true;
          }
          window.sessionStorage.setItem(
            agentSessionDraftRestoreKey(result.sessionId),
            draft,
          );
        }
        void navigate({ to: "/agents/$id", params: { id: result.sessionId } });
        return true;
      }
      if (input.type === "new_session") {
        if (!result.sessionId) {
          throw new Error(
            t("agents.session.noNewSession", { provider: providerLabel }),
          );
        }
        void navigate({ to: "/agents/$id", params: { id: result.sessionId } });
        return true;
      }
      if (options.closeRename) setRenameOpen(false);
      if (options.closeCompact) setCompactOpen(false);
      if (options.toastTitle) toast.success({ title: options.toastTitle });
      return true;
    } catch (cause) {
      const message =
        cause instanceof Error
          ? cause.message
          : t("agents.session.commandFailedPeriod", {
              provider: providerLabel,
            });
      if (renameOpen || compactOpen || snapshot?.pendingInteraction) {
        setDialogError(message);
      } else {
        toast.error({
          title: t("agents.session.commandFailed", { provider: providerLabel }),
          description: message,
        });
      }
      return false;
    }
  }

  async function showUsage(): Promise<boolean> {
    if (usageCommand.isPending) return false;
    setUsage(null);
    setUsageError("");
    setUsageOpen(true);
    try {
      setUsage(await usageCommand.mutateAsync());
      return true;
    } catch (cause) {
      setUsageError(
        cause instanceof Error
          ? cause.message
          : t("agents.session.codexUsageLoadFailed"),
      );
      return false;
    }
  }

  async function submit(
    message: string,
    images: AgentPromptImage[],
  ): Promise<boolean> {
    let input: AgentSessionCommand;
    try {
      input = commandForAgentSessionSubmit(snapshot!, message, images);
    } catch (cause) {
      toast.error({
        title: t("agents.session.commandFailed", { provider: providerLabel }),
        description:
          cause instanceof Error
            ? cause.message
            : t("agents.session.invalidCommand", { provider: providerLabel }),
      });
      return false;
    }

    if (input.type === "show_usage") return showUsage();
    if (input.type === "compact") {
      // Some providers answer a manual compaction only when it finishes.
      // Release the composer now so follow-up messages queue behind it.
      void run(input);
      return true;
    }

    const toastTitle =
      input.type === "set_session_name"
        ? t("agents.session.renamedToast")
        : input.type === "set_auto_compaction"
          ? input.enabled
            ? t("agents.session.autoCompactionEnabled")
            : t("agents.session.autoCompactionDisabled")
          : undefined;
    return run(input, { toastTitle });
  }

  const composerRef = useRef<AgentComposerHandle>(null);

  if (session.isPending) {
    return <AgentSessionLoading providerLabel={providerLabel} />;
  }
  if (!snapshot) {
    return (
      <div className="flex flex-1 flex-col overflow-hidden">
        <header data-titlebar className="flex h-12 shrink-0 items-center border-b px-3">
          <SidebarToggle />
        </header>
        <div className="flex flex-1 items-center justify-center px-6">
          <ErrorNotice
            className="max-w-md"
            title={t("agents.session.openErrorTitle", {
              provider: providerLabel,
            })}
            message={session.error}
            fallback={t("agents.session.connectionFailedFallback")}
          />
        </div>
      </div>
    );
  }

  const running = snapshot.status === "running";
  const exited = snapshot.status === "exited";
  const readOnly = snapshot.readOnly;
  const model = currentModel(snapshot);
  const selectedModel = model
    ? snapshot.models.find(
        (candidate) =>
          candidate.provider === model.provider &&
          candidate.id === model.id,
      )
    : undefined;
  const thinking = resolveAgentSessionThinking(
    selectedModel,
    snapshot.state.thinkingLevel,
  );
  const currentName = sessionName(snapshot) || initialSessionName;
  const availableCollaborationModes = collaborationModes(snapshot);
  const collaborationMode = currentCollaborationMode(snapshot);
  const fastModeEnabled = snapshot.state.fastModeEnabled === true;
  const fastModeAvailable = snapshot.state.fastModeAvailable === true;
  const availableModes = agentModes(snapshot);
  const modeId = currentModeId(snapshot);
  const goal = currentGoal(snapshot);
  const tasks = latestAgentTaskList(snapshot.messages);
  const runtimeError =
    snapshot.error ??
    (session.error instanceof Error ? session.error.message : undefined);
  const pendingCommand = command.isPending ? command.variables?.type : null;
  const compacting =
    pendingCommand === "compact" || snapshot.state.isCompacting === true;
  const activity: AgentRunActivity | null =
    pendingCommand === "abort"
      ? "stopping"
      : compacting
        ? "compacting"
        : session.streamStatus === "reconnecting"
          ? "reconnecting"
          : running
            ? "working"
            : null;
  const activityStartedAt =
    activity === "working"
      ? snapshot.activeTurn?.startedAt ?? null
      : activity === "compacting"
        ? snapshot.activeTurn?.startedAt ??
          (command.submittedAt > 0 ? command.submittedAt : null)
        : activity === "stopping" && command.submittedAt > 0
          ? command.submittedAt
          : null;
  const composerDisabled =
    exited || Boolean(readOnly) || Boolean(snapshot.pendingInteraction);
  const controlsDisabled = composerDisabled || command.isPending;
  // Compaction is a turn: the composer keeps accepting input and queues it,
  // the same as while the agent is working.
  const composerPending = command.isPending && pendingCommand !== "compact";
  const supportsImages = selectedModel?.input.includes("image") === true;

  return (
    <AgentWorkspaceNavigationProvider value={workspaceNavigation}>
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <FileDropZone
          data-titlebar-interior={filesOpen || undefined}
          className="flex min-w-0 flex-1 flex-col overflow-hidden"
          disabled={composerDisabled}
          accepting={supportsImages}
          kind="images"
          onFiles={(files) => composerRef.current?.addFiles(files)}
          {...agentImageDropLabels(providerLabel, t)}
        >
          <AgentSessionHeader
            provider={provider}
            workspaceId={workspaceId}
            workspacePath={workspacePath}
            providerSessionId={providerSessionId}
            running={running}
            commandPending={command.isPending}
            readOnly={Boolean(readOnly)}
            sessionId={sessionId}
            archivedAt={listed?.archivedAt}
            awaitingInput={Boolean(snapshot.pendingInteraction || listed?.attention)}
            pinned={
              listed && agentSessionCanPin(listed)
                ? agentSessionIsPinned(listed)
                : undefined
            }
            onSetPinned={(pinned) =>
              setPin.mutate(
                { sessionId, change: { pinned } },
                { onError: (error) => toast.error({ title: error.message }) },
              )
            }
            accountUsageAvailable={snapshot.capabilities.usage === true}
            accountUsagePending={usageCommand.isPending}
            filesOpen={filesOpen}
            onToggleFiles={() => setFilesOpen(!filesOpen)}
            terminalOpen={terminalOpen}
            onToggleTerminal={() => { setOpenedTerminalSession(sessionId); setTerminalOpen(!terminalOpen); }}
            onShowWorkspaceChanges={() => {
              setStoredFileSelection(null);
              setFilesOpen(true);
            }}
            onShowSessionUsage={() => setSessionUsageOpen(true)}
            onShowAccountUsage={() => void showUsage()}
            onRename={() => {
              setDialogError("");
              setRenameOpen(true);
            }}
            onCompact={() => {
              setDialogError("");
              setCompactOpen(true);
            }}
          />

          <div className="flex min-h-0 flex-1 flex-col" inert={terminalOpen && terminalExpanded}>
          {readOnly && (
            <section
              aria-label={t("agents.session.readOnlyLabel", {
                provider: providerLabel,
              })}
              className="border-b bg-muted/30 px-4 py-3"
            >
              <div className="mx-auto flex max-w-3xl items-start gap-3">
                <LockKeyhole className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                <p className="min-w-0 flex-1 text-sm text-muted-foreground">
                  {readOnly.reason}
                </p>
                {readOnly.retryable && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={command.isPending}
                    onClick={() => void run({ type: "retry_interactive" })}
                  >
                    <RefreshCw
                      className={
                        pendingCommand === "retry_interactive"
                          ? motionClasses.spinner
                          : undefined
                      }
                    />
                    {t("common.actions.retry")}
                  </Button>
                )}
              </div>
            </section>
          )}

          <AgentMessageList
            sessionId={sessionId}
            history={{ hasOlder: Boolean(snapshot.history?.beforeCursor), anchor: snapshot.history?.beforeCursor, loading: session.history.isPending, error: session.history.error?.message, load: () => session.history.mutate() }}
            speech={speech}
            question={snapshot.pendingInteraction?.approvalKind === "tool" ? (
              <AgentApprovalCard
                key={snapshot.pendingInteraction.id}
                request={snapshot.pendingInteraction}
                pending={command.isPending || Boolean(readOnly) || exited}
                error={dialogError}
                onRespond={(response) => void run({ type: "interaction_response", id: snapshot.pendingInteraction!.id, ...response })}
              />
            ) : isAgentQuestion(snapshot.pendingInteraction) && snapshot.pendingInteraction ? (
              <AgentQuestionCard
                key={snapshot.pendingInteraction.id}
                request={snapshot.pendingInteraction}
                pending={command.isPending || Boolean(readOnly) || exited}
                error={dialogError}
                onRespond={(response) => void run({ type: "interaction_response", id: snapshot.pendingInteraction!.id, ...response })}
              />
            ) : undefined}
            providerLabel={providerLabel}
            messages={snapshot.messages}
            streaming={running}
            activity={activity}
            activityStartedAt={activityStartedAt}
            error={runtimeError}
            workspaceName={workspaceName}
            rewindOptions={agentRewindOptions(snapshot.capabilities, t)}
            canForkMessages={snapshot.capabilities.forkMessages === true}
            actionsDisabled={
              exited ||
              Boolean(readOnly) ||
              command.isPending ||
              Boolean(snapshot.pendingInteraction)
            }
            suppressScrollButton={composerMenuOpen}
            onRewindMessage={async (messageId, mode) => {
              await run({ type: "rewind", messageId, mode });
            }}
            onForkMessage={(messageId, chooseWorkspace) =>
              void run({ type: "fork_message", messageId }, { chooseWorkspace })
            }
            onImplementPlan={(plan) =>
              void run({ type: "implement_plan", plan })
            }
          />

          <MiniSpeechPlayer speech={speech} isAdmin={isAdmin} />
          <div className="px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
            <div className="mx-auto max-w-3xl">
              {!readOnly && <AlertsIntro agents />}
              <AgentSessionContext
                goal={goal}
                tasks={tasks}
                goalActionsDisabled={Boolean(readOnly) || command.isPending}
                onPauseGoal={() =>
                  void run(
                    { type: "update_goal", action: "pause" },
                    { toastTitle: t("agents.session.goalPaused") },
                  )
                }
                onResumeGoal={() =>
                  void run(
                    { type: "update_goal", action: "resume" },
                    { toastTitle: t("agents.session.goalResumed") },
                  )
                }
                onClearGoal={() =>
                  void run(
                    { type: "update_goal", action: "clear" },
                    { toastTitle: t("agents.session.goalCleared") },
                  )
                }
              />
              <AgentComposer
                key={sessionId}
                ref={composerRef}
                appendedDraft={terminalDraft?.sessionId === sessionId ? terminalDraft : null}
                onAppendedDraftConsumed={consumeTerminalDraft}
                providerLabel={providerLabel}
                commands={snapshot.commands}
                queuedMessages={snapshot.queuedMessages}
                supportsSteer={snapshot.capabilities.steer}
                supportsImages={supportsImages}
                running={running}
                pending={composerPending}
                stopping={pendingCommand === "abort"}
                disabled={composerDisabled}
                isAdmin={isAdmin}
                onBeforeDictate={stopSpeech}
                controls={{
                  providerLabel,
                  models: snapshot.models,
                  currentModel: model,
                  thinkingLevel: thinking,
                  thinkingOptions: selectedModel?.thinkingOptions ?? [],
                  collaborationMode,
                  collaborationModes: availableCollaborationModes,
                  fastModeEnabled,
                  fastModeAvailable,
                  modeId,
                  modes: availableModes,
                  disabled: controlsDisabled,
                  onSelectModel: (selected) => {
                    void run({
                      type: "set_model",
                      modelId: selected.id,
                    }).then((changed) => {
                      if (!changed) return;
                      setStoredPreferences(
                        mergeAgentProviderPreferences({
                          preferences,
                          provider,
                          updates: { model: selected.id },
                        }),
                      );
                    });
                  },
                  onSelectThinking: (level) => {
                    if (selectedModel) {
                      setStoredPreferences(
                        mergeAgentProviderPreferences({
                          preferences,
                          provider,
                          updates: {
                            model: selectedModel.id,
                            thinkingByModel: { [selectedModel.id]: level },
                          },
                        }),
                      );
                    }
                    void run({ type: "set_thinking_level", level });
                  },
                  onSelectCollaborationMode: (mode) =>
                    void run({ type: "set_collaboration_mode", mode }),
                  onToggleFastMode: (enabled) =>
                    void run({ type: "set_fast_mode", enabled }),
                  onSelectMode: (selectedModeId) => {
                    setStoredPreferences(
                      mergeAgentProviderPreferences({
                        preferences,
                        provider,
                        updates: { mode: selectedModeId },
                      }),
                    );
                    if (running && provider !== "omp") {
                      toast.success(t("agents.session.permissionModeNextTurn"));
                    }
                    void run({ type: "set_mode", modeId: selectedModeId });
                  },
                  onMenuOpenChange: setComposerMenuOpen,
                }}
                contextUsage={snapshot.stats.contextUsage}
                onSubmit={submit}
                onStop={() => void run({ type: "abort" })}
                onEditQueued={(id) =>
                  run({ type: "remove_queued_message", id })
                }
                onDeleteQueued={(id) =>
                  run({ type: "remove_queued_message", id })
                }
                onSteerQueued={(id) =>
                  run({ type: "steer_queued_message", id })
                }
                restoreDraftKey={agentSessionDraftRestoreKey(sessionId)}
                restoredDraft={restoredDraft}
                draftUserId={authSession?.user.id}
                draftScope={agentComposerDraftScope(sessionId)}
              />
            </div>
          </div>

          </div>
          {(terminalOpen || openedTerminalSession === sessionId) && (
            <div
              data-testid="agent-terminal-pane"
              style={terminalExpanded ? undefined : { height: `${terminalResize.size}px` }}
              className={cn("shrink-0 border-t bg-background", terminalExpanded ? "absolute inset-x-0 top-12 bottom-0 z-20" : "relative", !terminalOpen && "hidden")}
            >
              <div
                {...terminalResize.separatorProps}
                aria-label={t("agents.session.resizeTerminal")}
                tabIndex={0}
                className={cn(
                  "group absolute inset-x-0 top-0 z-10 h-2 -translate-y-1/2 touch-none cursor-row-resize outline-none select-none",
                  terminalExpanded && "hidden",
                )}
              >
                <span
                  className={cn(
                    "absolute inset-x-0 top-1/2 h-px bg-border motion-colors group-hover:bg-primary/70 group-focus-visible:h-0.5 group-focus-visible:bg-primary",
                    terminalResize.resizing && "h-0.5 bg-primary",
                  )}
                />
              </div>
              <Suspense
                fallback={
                  <div className="p-3 text-xs text-muted-foreground">
                    {t("agents.session.openingTerminal")}
                  </div>
                }
              >
              <AgentTerminalPane
                key={sessionId}
                sessionId={sessionId}
                hostLabel={hostLabel}
                workspacePath={workspacePath}
                expanded={terminalExpanded}
                onToggleExpanded={() => setTerminalExpanded(!terminalExpanded)}
                onAddToChat={composerDisabled ? undefined : (selection) => {
                  setTerminalExpanded(false);
                  setTerminalDraft({ sessionId, revision: ++terminalDraftRevision.current, text: terminalOutputQuote(selection) });
                }}
                active={terminalOpen}
                onClose={() => { setOpenedTerminalSession(sessionId); setTerminalOpen(false); }}
              />
              </Suspense>
            </div>
          )}

          <RenameAgentSessionDialog
            providerLabel={providerLabel}
            open={renameOpen}
            initialName={currentName}
            pending={command.isPending}
            error={dialogError}
            onOpenChange={(open) => {
              setDialogError("");
              setRenameOpen(open);
            }}
            onSubmit={(name) =>
              void run(
                { type: "set_session_name", name },
                { closeRename: true, toastTitle: t("agents.session.renamedToast") },
              )
            }
          />
          <CompactAgentSessionDialog
            providerLabel={providerLabel}
            supportsCustomInstructions={
              snapshot.capabilities.customCompactionInstructions === true
            }
            open={compactOpen}
            pending={command.isPending}
            error={dialogError}
            onOpenChange={(open) => {
              setDialogError("");
              setCompactOpen(open);
            }}
            onSubmit={(customInstructions) =>
              void run(
                {
                  type: "compact",
                  ...(customInstructions ? { customInstructions } : {}),
                },
                { closeCompact: true },
              )
            }
          />
          <AgentInteractionDialog
            providerLabel={providerLabel}
            request={isAgentQuestion(snapshot.pendingInteraction) || snapshot.pendingInteraction?.approvalKind === "tool" ? undefined : snapshot.pendingInteraction}
            pending={command.isPending}
            error={dialogError}
            onRespond={(response) =>
              void run({
                type: "interaction_response",
                id: snapshot.pendingInteraction!.id,
                ...response,
              })
            }
          />
          <AgentUsageDialog
            open={usageOpen}
            providerLabel={providerLabel}
            usage={usage}
            pending={usageCommand.isPending}
            error={usageError}
            onOpenChange={(open) => {
              setUsageOpen(open);
              if (!open) {
                setUsage(null);
                setUsageError("");
              }
            }}
          />
          <AgentSessionStatsDialog
            open={sessionUsageOpen}
            stats={snapshot.stats}
            onOpenChange={setSessionUsageOpen}
          />
        </FileDropZone>

        <button
          type="button"
          aria-label={t("agents.session.closeFiles")}
          tabIndex={filesOpen ? 0 : -1}
          onClick={() => setFilesOpen(false)}
          className={cn(
            "absolute inset-0 z-20 bg-black/35 motion-overlay xl:hidden",
            filesOpen ? "opacity-100" : "pointer-events-none opacity-0",
          )}
        />
        <div
          aria-hidden={!filesOpen}
          inert={!filesOpen}
          style={
            {
              "--workspace-pane-width": `${paneResize.size}px`,
            } as CSSProperties
          }
          className={cn(
            "absolute inset-y-0 right-0 z-30 w-[min(34rem,calc(100%-1rem))] overflow-hidden xl:relative xl:z-auto xl:w-0 xl:shrink-0 xl:shadow-none",
            !paneResize.resizing && "xl:motion-width",
            filesOpen
              ? "pointer-events-auto xl:w-(--workspace-pane-width)"
              : "pointer-events-none xl:w-0",
          )}
        >
          <div
            {...paneResize.separatorProps}
            aria-label={t("agents.session.resizeFiles")}
            tabIndex={filesOpen ? 0 : -1}
            data-testid="agent-workspace-resize-handle"
            className="group absolute inset-y-0 left-0 z-40 hidden w-2 touch-none cursor-col-resize outline-none select-none xl:block"
          >
            <span
              className={cn(
                "absolute inset-y-0 left-0 w-px bg-border motion-colors group-hover:bg-primary/70 group-focus-visible:w-0.5 group-focus-visible:bg-primary",
                paneResize.resizing && "w-0.5 bg-primary",
              )}
            />
          </div>
          <div
            className={cn(
              "absolute inset-y-0 right-0 h-full w-full bg-background shadow-xl motion-transform xl:w-(--workspace-pane-width) xl:shadow-none",
              filesOpen ? "translate-x-0" : "translate-x-full",
            )}
          >
            <AgentWorkspacePane
              workspaceId={workspaceId}
              workspaceName={workspaceName}
              active={filesOpen}
              selection={selectedFile}
              openFiles={openFiles}
              running={running}
              onSelect={openWorkspaceFile}
              onActivateFiles={() => setStoredFileSelection(null)}
              onActivateFile={activateWorkspaceFile}
              onCloseFile={closeWorkspaceFile}
              onClose={() => setFilesOpen(false)}
            />
          </div>
        </div>
      </div>
    </AgentWorkspaceNavigationProvider>
  );
}

function AgentSessionLoading({ providerLabel }: { providerLabel: string }) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <div data-titlebar className="flex h-12 shrink-0 items-center gap-3 border-b px-3">
        <div data-titlebar-leading className="size-8 rounded-md motion-skeleton" />
        <div className="h-4 w-48 rounded motion-skeleton" />
      </div>
      <div className="flex flex-1 items-center justify-center">
        <Loader2
          className={`size-5 text-muted-foreground ${motionClasses.spinner}`}
          aria-label={t("agents.session.openingSession", {
            provider: providerLabel,
          })}
        />
      </div>
      <div className="px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto h-24 max-w-3xl rounded-3xl motion-skeleton" />
      </div>
    </div>
  );
}
