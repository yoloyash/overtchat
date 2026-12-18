"use client";

import type { OpenUIAction, PanelFile } from "@overtchat/shared";

import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "@tanstack/react-router";
import { useChat } from "@ai-sdk/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { generateId, type FileUIPart, type UIMessage } from "ai";
import {
  chatMcpServers,
  conversationFiles,
  documentIdOf,
  findDocumentPart,
  followLiveDocuments,
  hasScheduledTaskChange,
  hasSuccessfulMemoryMutation,
  isDocumentToolPart,
  modelSupportsChatReasoningLevel,
  modelSupportsToolCalling,
  toggleChatMcpServer,
  imageOptionsFromMetadata,
  ChatReplyTransport,
  ROUTER_MODEL_CONFIG_ID,
  type ImageGenerationOptions,
  type ChatReasoningLevel,
  type ChatRequestAction,
  type ModelSelectionMode,
} from "@overtchat/shared";
import { useSelectedModel } from "@/lib/model-config/client";
import { useModelConfigs } from "@/lib/queries/modelConfigs";
import { useRoutingSettings } from "@/lib/queries/routing";
import { useOptionalProject } from "@/lib/queries/projects";
import { ProjectSaveProvider } from "@/components/projects/ProjectSaveContext";
import { useProjectFiles } from "@/lib/queries/project-files";
import {
  activityKeys,
  chatKeys,
  libraryKeys,
  personalizationKeys,
  scheduledTaskKeys,
} from "@/lib/queries/keys";
import { usePublicCapabilities } from "@/lib/queries/capabilities";
import type { IntegrationId } from "@/lib/integrations/schema";
import { useIntegrations } from "@/lib/queries/integrations";
import {
  useChats,
  setActiveChatInCache,
  useChatUsage,
  useForkChat,
  useLoadOlderChatMessages,
  type ChatListItem,
} from "@/lib/queries/chats";
import { useChatReplyAlert } from "@/lib/notifications/useChatReplyAlert";
import { useLocalStorage } from "@/lib/useLocalStorage";
import { useSpeech } from "@/lib/useSpeech";
import {
  DEFAULT_WEB_SEARCH_ENABLED,
  WEB_SEARCH_ENABLED_STORAGE_KEY,
  DEFAULT_OPENUI_ENABLED,
  OPENUI_ENABLED_STORAGE_KEY,
} from "@/lib/tool-preferences";
import { authClient } from "@/lib/auth/client";
import {
  readMessageStats,
  readStoredMessageStats,
  writeStoredMessageStats,
  type StoredMessageStats,
} from "@/lib/chat/stats";
import {
  CHAT_MESSAGE_MAX_PAGE_SIZE,
  messagesForChatRequest,
} from "@/lib/chat/history";
import { useMessageTimes } from "@/lib/chat/message-times";
import { queuedUserMessage, useChatQueue } from "@/lib/chat/useChatQueue";
import { replyLifecycle } from "@/lib/chat/replyLifecycle";
import { useChatGeneration } from "@/lib/chat/useChatGeneration";
import {
  CONTEXT_METER_STORAGE_KEY,
  DEFAULT_CONTEXT_METER_ENABLED,
} from "@/lib/chat/context-meter";
import {
  DEFAULT_SESSION_COST_ENABLED,
  SESSION_COST_STORAGE_KEY,
} from "@/lib/chat/session-cost";
import { FileDropOverlay, useFileDropZone } from "@/components/chat/FileDropZone";
import {
  INFERENCE_ACTIVITY_DATA_TYPE,
  isInferenceActivity,
  type InferenceActivity,
} from "@/lib/chat/inference-activity";
import {
  CONTEXT_STATUS_DATA_TYPE,
  isContextStatus,
  type ContextStatus,
} from "@overtchat/shared";
import {
  chatComposerDraftScope,
  newChatComposerDraftScope,
} from "@/lib/chat/composer-drafts";
import { AdminOnboardingCard } from "@/components/AdminOnboardingCard";
import { useSidebar } from "@/components/sidebar-context";
import { AlertsIntro } from "@/components/AlertsIntro";
import { toast } from "@/components/ui/toast";
import { ChatFilesPanel } from "./ChatFiles";
import { ChatHeader } from "./ChatHeader";
import { DocumentPanel } from "./DocumentPanel";
import { DocumentPanelProvider } from "./DocumentPanelContext";
import { FilePanel } from "./FilePanel";
import { FilePanelProvider } from "./FilePanelContext";
import { CHAT_CONNECTORS } from "./chat-connectors";
import { useAvailableMcpServers } from "@/lib/queries/mcpServers";
import { Composer, type ComposerHandle } from "./Composer";
import { MessageList } from "./MessageList";
import { MiniSpeechPlayer } from "./MiniSpeechPlayer";
import {
  RealtimeVoiceSession,
  type RealtimeVoiceSessionHandle,
} from "./RealtimeVoiceSession";
import { apiUrl } from "@/lib/api-url";
import type {
  AgentConnectionListItem,
  AgentForkContext,
} from "@overtchat/agent-bridge";
import { buildChatHandoffContext } from "@overtchat/shared";
import { agentConnectionListQuery } from "@/lib/queries/agentConnections";
import { hasSeveralAgentFolders, recentAgentSetups } from "@/lib/agents/setups";
import { agentForkDraftKey } from "@/lib/agents/sessionDraft";

const MESSAGE_STATS_STORAGE_KEY = "overtchat_stats_for_nerds";
const REASONING_LEVELS_STORAGE_KEY = "overtchat_reasoning_levels";

function shouldAutofocusComposer() {
  return window.matchMedia("(hover: hover) and (pointer: fine)").matches;
}

/** Wide enough to show a document beside the chat without covering it. */
function documentPanelDocks() {
  return window.matchMedia("(min-width: 1024px)").matches;
}

type PanelView =
  | { kind: "files" }
  | { kind: "file"; file: PanelFile }
  | { kind: "document"; toolCallId: string };

interface Props {
  chatId: string;
  initialMessages?: UIMessage[];
  /** When the initial messages were saved, as the messages API reports it. */
  initialMessageTimes?: Record<string, number>;
  initialMessageCursor?: string | null;
  initialModelId?: string | null;
  /** The MCP servers the user chose for this chat, once they have. */
  initialMcpServerIds?: string[];
  /** The difficulty tier the user chose for this chat, once they have. */
  initialModelSelectionMode?: ModelSelectionMode | null;
  isNew?: boolean;
  projectId?: string | null;
  /** The scheduled task whose run started this chat, when one did. */
  scheduledTaskName?: string;
  initialQuery?: string;
  /** Called once when a new chat is first saved, so its URL can move to `/chat/:id`. */
  onPersisted?: () => void;
  /** Replaces the new-chat greeting, for example with a project's home page. */
  renderEmptyState?: (
    composer: ReactNode,
    actions: { selectModel: (id: string) => void },
  ) => ReactNode;
}

export function ChatArea({
  chatId,
  initialMessages,
  initialMessageTimes,
  initialMessageCursor,
  initialModelId,
  initialMcpServerIds,
  initialModelSelectionMode,
  isNew,
  projectId,
  scheduledTaskName,
  initialQuery,
  onPersisted,
  renderEmptyState,
}: Props) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { openPalette } = useSidebar();
  const { data: chats } = useChats();
  const forkChat = useForkChat();
  const { data: project } = useOptionalProject(projectId);
  const { data: projectFiles } = useProjectFiles(project?.id);

  const { data: modelsData, isError: modelsError } = useModelConfigs();
  const models = modelsError ? [] : (modelsData ?? null);
  const [selectedId, setSelectedId] = useSelectedModel(
    models,
    initialModelId,
    projectId,
  );

  // Auto is the router row itself, not a second switch beside the model list.
  // Older auto chats stored a real model beside the mode; once the router row
  // exists they display as Auto, and the request names the row.
  const [selectionModeState, setSelectionModeState] = useState<ModelSelectionMode>(
    initialModelSelectionMode === "auto" ||
      initialModelId === ROUTER_MODEL_CONFIG_ID
      ? "auto"
      : "manual",
  );
  useEffect(() => {
    if (selectedId === ROUTER_MODEL_CONFIG_ID) setSelectionModeState("auto");
  }, [selectedId]);
  const selectionMode: ModelSelectionMode =
    selectedId === ROUTER_MODEL_CONFIG_ID ? "auto" : selectionModeState;
  const autoRowAvailable =
    models?.some((model) => model.id === ROUTER_MODEL_CONFIG_ID) ?? false;
  const selectedIdForChat =
    selectionMode === "auto" && autoRowAvailable
      ? ROUTER_MODEL_CONFIG_ID
      : selectedId;

  const configured = (models?.length ?? 0) > 0 && Boolean(selectedIdForChat);
  const modelLoading = models === null || (models.length > 0 && !selectedIdForChat);
  const selectedModel = models?.find((model) => model.id === selectedIdForChat);
  const reasoningControls = selectedModel?.capabilities?.reasoningControls;
  const [reasoningLevels, setReasoningLevels] = useLocalStorage<
    Record<string, ChatReasoningLevel>
  >(REASONING_LEVELS_STORAGE_KEY, {});
  const storedReasoningLevel = reasoningLevels[selectedIdForChat];
  const reasoningLevel: ChatReasoningLevel =
    storedReasoningLevel !== "default" &&
    modelSupportsChatReasoningLevel(
      selectedModel?.capabilities,
      storedReasoningLevel,
    )
      ? storedReasoningLevel
      : (reasoningControls?.defaultLevel ?? "default");
  const modelSupportsSearch = modelSupportsToolCalling(selectedModel);
  const [webSearchEnabled] = useLocalStorage<boolean>(
    WEB_SEARCH_ENABLED_STORAGE_KEY,
    DEFAULT_WEB_SEARCH_ENABLED,
  );
  const searchAvailable = webSearchEnabled && modelSupportsSearch;
  const searchUnavailableReason = !webSearchEnabled
    ? t("chat.composer.unavailable.searchDisabled")
    : t("chat.composer.unavailable.searchModel");

  const [searchRequested, setSearchRequested] = useState(false);
  const [openuiEnabled] = useLocalStorage<boolean>(
    OPENUI_ENABLED_STORAGE_KEY,
    DEFAULT_OPENUI_ENABLED,
  );
  const openuiAvailable = modelSupportsSearch;
  const openuiUnavailableReason = t("chat.composer.unavailable.openuiModel");
  const [openuiRequested, setOpenuiRequested] = useState(false);
  const { data: capabilitiesData } = usePublicCapabilities();
  const autoChoiceSupported =
    capabilitiesData?.capabilities.autoRouting === true;
  const { data: routingSettings } = useRoutingSettings(autoChoiceSupported);
  const autoAvailable =
    autoChoiceSupported && routingSettings?.configured === true;
  const autoUnavailableReason = autoChoiceSupported && !autoAvailable
    ? routingSettings?.missingParts?.length
      ? t("chat.composer.autoMissing", {
          parts: routingSettings.missingParts.join(", "),
        })
      : t("chat.composer.autoUnavailable")
    : undefined;
  const imageCapability = capabilitiesData?.capabilities.images;
  const forkingSupported = capabilitiesData?.capabilities.chatForking === true;
  const imageAvailable = Boolean(imageCapability?.available && modelSupportsSearch);
  const [imageOptions, setImageOptions] = useState<ImageGenerationOptions>();
  const voiceCapability = capabilitiesData?.capabilities.voice;
  const [voiceActive, setVoiceActive] = useState(false);
  const [messageStatsEnabled] = useLocalStorage<boolean>(
    MESSAGE_STATS_STORAGE_KEY,
    false,
  );
  const [contextMeterEnabled] = useLocalStorage<boolean>(
    CONTEXT_METER_STORAGE_KEY,
    DEFAULT_CONTEXT_METER_ENABLED,
  );
  const [sessionCostEnabled] = useLocalStorage<boolean>(
    SESSION_COST_STORAGE_KEY,
    DEFAULT_SESSION_COST_ENABLED,
  );

  const [temporary, setTemporary] = useState(false);
  const persistedTitle = chats
    ?.find((chat) => chat.id === chatId)
    ?.title?.trim();
  const headerTitle = temporary
    ? t("chat.empty.temporaryTitle")
    : persistedTitle || (isNew ? null : t("common.states.untitled"));
  const [composerDraftScope, setComposerDraftScope] = useState<string | null>(
    () =>
      initialQuery?.trim()
        ? null
        : isNew
          ? newChatComposerDraftScope(projectId)
          : chatComposerDraftScope(chatId),
  );
  const [chatPersisted, setChatPersisted] = useState(!isNew);
  const { data: chatUsage } = useChatUsage(
    chatId,
    sessionCostEnabled && chatPersisted && !temporary,
  );
  useEffect(() => {
    if (temporary) {
      document.title = "OvertChat";
      return;
    }
    document.title =
      chats?.find((chat) => chat.id === chatId)?.title?.trim() || "OvertChat";
  }, [chatId, chats, temporary]);

  const [storedStats, setStoredStats] = useState<StoredMessageStats>(() =>
    readStoredMessageStats(),
  );
  const [inferenceActivity, setInferenceActivity] =
    useState<InferenceActivity | null>(null);
  const [contextStatus, setContextStatus] = useState<ContextStatus | null>(
    null,
  );

  const isNewRef = useRef(isNew ?? false);
  const composerRef = useRef<ComposerHandle>(null);
  const voiceSessionRef = useRef<RealtimeVoiceSessionHandle>(null);

  useEffect(() => {
    if (!configured || !shouldAutofocusComposer()) return;
    const id = window.setTimeout(() => {
      composerRef.current?.focus({ preventScroll: true });
    }, 0);
    return () => window.clearTimeout(id);
  }, [chatId, configured]);

  const [transport] = useState(
    () =>
      new ChatReplyTransport({
        api: apiUrl("/api/chat"),
        lifecycle: replyLifecycle,
        prepareBody: ({ messages, body, trigger, messageId }) => ({
          // Saved chats send only the user intent. The server reconstructs
          // canonical context from persistence, avoiding an O(history) upload
          // and preventing the browser from becoming the history authority.
          ...body,
          messages: messagesForChatRequest(messages, body?.temporary === true),
          trigger,
          messageId,
        }),
      }),
  );

  const temporaryRef = useRef(false);
  useEffect(() => {
    temporaryRef.current = temporary;
  }, [temporary]);
  const replyAlert = useChatReplyAlert(chatId, persistedTitle);
  const replyFinishedRef = useRef(replyAlert.replyFinished);
  useEffect(() => {
    replyFinishedRef.current = replyAlert.replyFinished;
  }, [replyAlert.replyFinished]);

  const {
    messages,
    setMessages,
    sendMessage,
    regenerate,
    status,
    stop,
    error,
    resumeStream,
    clearError,
  } = useChat({
    id: temporary ? undefined : chatId,
    resume: false,
    transport,
    messages: initialMessages,
    throttle: 32,
    onData: (part) => {
      if (
        part.type === CONTEXT_STATUS_DATA_TYPE &&
        isContextStatus(part.data)
      ) {
        setContextStatus(part.data);
      }
      if (
        part.type === INFERENCE_ACTIVITY_DATA_TYPE &&
        isInferenceActivity(part.data)
      ) {
        setInferenceActivity(part.data);
      }
    },
    onError: () => {
      setMessages((current) =>
        current.filter(
          (m) =>
            (m.metadata as { contextStatus?: string } | undefined)
              ?.contextStatus !== "manual-compacting",
        ),
      );
      setInferenceActivity(null);
      setContextStatus(null);
      if (!temporaryRef.current) {
        void qc.invalidateQueries({ queryKey: chatKeys.active() });
        void qc.invalidateQueries({ queryKey: libraryKeys.all() });
      }
    },
    onFinish: ({ message, isError, isAbort }) => {
      setMessages((current) =>
        current.filter(
          (m) =>
            (m.metadata as { contextStatus?: string } | undefined)
              ?.contextStatus !== "manual-compacting",
        ),
      );
      setInferenceActivity(null);
      setContextStatus(null);
      const stats = readMessageStats(message);
      if (stats && !temporaryRef.current) {
        setStoredStats((current) => {
          const next = { ...current, [message.id]: stats };
          writeStoredMessageStats(next);
          return next;
        });
      }
      if (temporaryRef.current) return;
      void qc.invalidateQueries({ queryKey: libraryKeys.all() });
      setActiveChatInCache(qc, chatId, false);
      if (hasSuccessfulMemoryMutation(message)) {
        void qc.invalidateQueries({ queryKey: personalizationKeys.all() });
      }
      if (hasScheduledTaskChange(message)) {
        void qc.invalidateQueries({ queryKey: scheduledTaskKeys.all() });
      }
      if (isError) return;
      // Stats come with a generation that ran to its end. A reply stopped by
      // hand has none, and neither has a summary the person asked for.
      if (stats && !isAbort) replyFinishedRef.current(message.parts);
      setChatPersisted(true);
      void Promise.all([
        qc.invalidateQueries({ queryKey: chatKeys.list() }),
        qc.invalidateQueries({ queryKey: chatKeys.active() }),
        qc.invalidateQueries({ queryKey: chatKeys.usage(chatId) }),
        qc.invalidateQueries({ queryKey: activityKeys.all() }),
      ]);
    },
  });
  const handleGenerationSettled = useCallback(() => {
    setInferenceActivity(null);
    setContextStatus(null);
    setChatPersisted(true);
    setActiveChatInCache(qc, chatId, false);
    void Promise.all([
      qc.invalidateQueries({ queryKey: libraryKeys.all() }),
      qc.invalidateQueries({ queryKey: chatKeys.list() }),
      qc.invalidateQueries({ queryKey: chatKeys.active() }),
      qc.invalidateQueries({ queryKey: chatKeys.usage(chatId) }),
      qc.invalidateQueries({ queryKey: activityKeys.all() }),
      // A reply that finished out of sight may have scheduled something.
      qc.invalidateQueries({ queryKey: scheduledTaskKeys.all() }),
    ]);
  }, [chatId, qc]);
  const { generation, reconnecting, reconnect } = useChatGeneration({
    chatId,
    transport,
    temporary,
    enabled: !temporary && chatPersisted && !voiceActive,
    status,
    resumeOnMount: !isNew,
    stopLocalStream: stop,
    resumeStream,
    clearError,
    setMessages,
    onSettled: handleGenerationSettled,
  });
  const { messageTimes, addLoadedMessages } = useMessageTimes(messages, {
    messages: initialMessages ?? [],
    messageTimes: initialMessageTimes,
  });
  const [olderMessageCursor, setOlderMessageCursor] = useState(
    initialMessageCursor ?? null,
  );
  const {
    mutateAsync: loadOlderMessages,
    isPending: loadingOlderMessages,
  } = useLoadOlderChatMessages(chatId);
  const loadingOlderMessagesRef = useRef(false);
  // Set when the whole history is wanted, including while a single page is
  // already loading, so that load carries on to the end.
  const loadAllOlderMessagesRef = useRef(false);
  const [olderMessagesFailed, setOlderMessagesFailed] = useState(false);
  /** Resolves with the complete list, so a caller can use it before the state settles. */
  const loadOlderPages = useCallback(
    async (all: boolean): Promise<UIMessage[] | null> => {
      if (all) loadAllOlderMessagesRef.current = true;
      if (!olderMessageCursor || loadingOlderMessagesRef.current) return null;
      loadingOlderMessagesRef.current = true;
      setOlderMessagesFailed(false);
      const loaded: UIMessage[] = [];
      let cursor: string | null = olderMessageCursor;
      try {
        do {
          const page = await loadOlderMessages({
            cursor,
            limit: loadAllOlderMessagesRef.current
              ? CHAT_MESSAGE_MAX_PAGE_SIZE
              : undefined,
          });
          addLoadedMessages(page);
          const known = new Set([...loaded, ...messages].map(({ id }) => id));
          loaded.unshift(
            ...page.messages.filter(({ id }) => !known.has(id)),
          );
          setMessages((current) => {
            const currentIds = new Set(current.map(({ id }) => id));
            return [
              ...page.messages.filter(({ id }) => !currentIds.has(id)),
              ...current,
            ];
          });
          setOlderMessageCursor(page.nextCursor);
          cursor = page.nextCursor;
        } while (loadAllOlderMessagesRef.current && cursor);
        return [...loaded, ...messages];
      } catch {
        setOlderMessagesFailed(true);
        toast.error({
          title: t("chat.errors.loadOlderTitle"),
          description: t("chat.errors.checkConnection"),
        });
        return null;
      } finally {
        loadingOlderMessagesRef.current = false;
        loadAllOlderMessagesRef.current = false;
      }
    },
    [
      addLoadedMessages,
      loadOlderMessages,
      messages,
      olderMessageCursor,
      setMessages,
      t,
    ],
  );
  const handleLoadOlderMessages = useCallback(
    () => loadOlderPages(false),
    [loadOlderPages],
  );
  const handleLoadAllOlderMessages = useCallback(
    () => loadOlderPages(true),
    [loadOlderPages],
  );

  const speech = useSpeech();
  const { data: session } = authClient.useSession();
  const isAdmin = session?.user.role === "admin";
  const [onboardingDismissed, setOnboardingDismissed] =
    useLocalStorage<boolean>("overtchat_onboarding_dismissed", false);
  const showOnboarding =
    isAdmin &&
    !temporary &&
    !onboardingDismissed &&
    models?.length === 0;

  // A connector joins a chat when the user asks for it there, and then
  // stays: a conversation that has used its tools keeps them.
  const { data: integrations } = useIntegrations();
  const [connectorsRequested, setConnectorsRequested] = useState<
    readonly IntegrationId[]
  >([]);
  const connectors = useMemo(
    () =>
      CHAT_CONNECTORS.flatMap(({ descriptionKey, ...connector }) => {
        const connection = integrations?.find(
          (integration) => integration.id === connector.id,
        )?.connection;
        if (!connection) return [];
        const usedHere = connector.usedIn(messages);
        const usable = connection.status === "connected" && modelSupportsSearch;
        const requested = usable && connectorsRequested.includes(connector.id);
        return [
          {
            ...connector,
            description: t(descriptionKey),
            requested,
            active: usable && (connection.alwaysOn || usedHere || requested),
            ambient: connection.alwaysOn,
            lockedReason:
              connection.status === "needs_reconnect"
                ? t("chat.composer.unavailable.connectorReconnect", {
                    connector: connector.title,
                  })
                : !modelSupportsSearch
                  ? t("chat.composer.unavailable.connectorModel", {
                      connector: connector.title,
                    })
                  : connection.alwaysOn
                    ? t("chat.composer.unavailable.connectorAlwaysAvailable")
                    : usedHere
                      ? t("chat.composer.unavailable.connectorOnForChat")
                      : undefined,
          },
        ];
      }),
    [integrations, messages, modelSupportsSearch, connectorsRequested, t],
  );
  const connectorRequested = (id: IntegrationId) =>
    connectors.some((connector) => connector.id === id && connector.requested);

  // A chat follows the MCP servers the user has on in their settings until
  // they switch one here. The chat then keeps its own list, which the next
  // message saves with it.
  const { data: availableMcpServers } = useAvailableMcpServers();
  const [mcpChoice, setMcpChoice] = useState<readonly string[] | null>(
    initialMcpServerIds ?? null,
  );
  // A server from before this would ignore the choice, so none is offered.
  const mcpChoiceSupported =
    capabilitiesData?.capabilities.chatMcpServers === true;
  const mcpServers = useMemo(
    () =>
      mcpChoiceSupported
        ? chatMcpServers(availableMcpServers ?? [], mcpChoice)
        : [],
    [availableMcpServers, mcpChoice, mcpChoiceSupported],
  );


  const requestBody = (
    action: ChatRequestAction,
    forceSearch = false,
    imageRequest?: ImageGenerationOptions,
    forceOpenUI = false,
  ) => ({
    ...(imageAvailable && imageRequest ? { imageGeneration: imageRequest } : {}),
    modelConfigId: selectedIdForChat,
    webSearchEnabled,
    forceSearch: searchAvailable && forceSearch,
    openuiSupported: true,
    openuiEnabled,
    documentsSupported: true,
    codeExecutionSupported: true,
    gmailComposeSupported: true,
    scheduledTasksSupported: true,
    forceOpenUI: openuiAvailable && forceOpenUI,
    gmailEnabled: connectorRequested("gmail"),
    calendarEnabled: connectorRequested("calendar"),
    // Sent once the user has chosen for this chat, which then keeps it.
    ...(mcpChoice ? { mcpServerIds: mcpChoice } : {}),
    // Sent once the chat is set to Auto or back; older servers ignore it.
    ...(autoChoiceSupported ? { modelSelectionMode: selectionMode } : {}),
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    chatId,
    clientRequestId: generateId(),
    projectId: projectId ?? null,
    temporary,
    action,
    reasoningLevel,
  });

  const streaming = status === "streaming" || status === "submitted";

  // What the side panel shows: the chat's files, one of them, or a
  // document version.
  const [panel, setPanel] = useState<PanelView | null>(null);
  const closePanel = useCallback(() => setPanel(null), []);
  const showFiles = useCallback(() => setPanel({ kind: "files" }), []);
  const openDocument = useCallback(
    (toolCallId: string) => setPanel({ kind: "document", toolCallId }),
    [],
  );
  const openFile = useCallback((file: PanelFile) => setPanel({ kind: "file", file }), []);
  const documentTarget = panel?.kind === "document" ? panel.toolCallId : null;
  const fileTarget = panel?.kind === "file" ? panel.file : null;
  const files = useMemo(() => conversationFiles(messages, t), [messages, t]);
  const documentPanel = useMemo(
    () => ({ activeToolCallId: documentTarget, open: openDocument }),
    [documentTarget, openDocument],
  );
  const filePanel = useMemo(
    () => ({ activeFileId: fileTarget?.id ?? null, open: openFile }),
    [fileTarget, openFile],
  );
  // Panels offer "Save to project" for documents and files of a project chat.
  const projectSaveTarget = useMemo(
    () =>
      project && !temporary
        ? { chatId, project: { id: project.id, name: project.name } }
        : null,
    [chatId, project, temporary],
  );
  // Calls already saved when the chat opens never open the panel by themselves.
  const handledDocumentCalls = useRef<Set<string> | null>(null);
  // Message updates are throttled but status is not, so a call that arrives
  // in one chunk can first render together with the finished status. Look at
  // the reply once more when the stream ends so it is followed then rather
  // than on the next send, when the previous reply is briefly still last.
  const wasStreaming = useRef(false);
  useEffect(() => {
    const finished = wasStreaming.current && !streaming;
    wasStreaming.current = streaming;
    if (handledDocumentCalls.current === null) {
      handledDocumentCalls.current = new Set(
        messages.flatMap((message) =>
          message.parts.flatMap((part) =>
            isDocumentToolPart(part) ? [part.toolCallId] : [],
          ),
        ),
      );
      return;
    }
    if (!streaming && !finished) return;
    const openPart = documentTarget
      ? findDocumentPart(messages, documentTarget)
      : undefined;
    // With the files or a file shown, the panel is open on no document.
    const { handled, follow } = followLiveDocuments(
      messages.at(-1),
      handledDocumentCalls.current,
      panel ? (openPart ? (documentIdOf(openPart) ?? "") : "") : undefined,
      documentPanelDocks(),
    );
    for (const id of handled) handledDocumentCalls.current.add(id);
    if (follow) setPanel({ kind: "document", toolCallId: follow });
  }, [documentTarget, messages, panel, streaming]);

  const chatQueue = useChatQueue({
    chatId,
    userId: session?.user.id,
    temporary,
    status,
    sendMessage: (message, options) => {
      markGenerationStarted();
      return sendMessage(message, options);
    },
    generation,
  });
  // The queue owns the draft until admission. Only project it into the
  // transcript, never into SDK history, persistence or the request body.
  const preview = chatQueue.preview;
  const previewQueued =
    preview !== null && chatQueue.messages[0]?.id === preview.id;
  /** The draft is on screen as a sent message, but nothing has been sent. */
  const awaitingAdmission = previewQueued && !streaming;
  // An admitted draft is sent under its own id. The chat reports its messages
  // a moment later than the queue lets go, so the draft stays until then.
  const visibleMessages = useMemo<UIMessage[]>(() => {
    if (!preview || (previewQueued && !awaitingAdmission)) return messages;
    if (messages.some((message) => message.id === preview.id)) return messages;
    return [...messages, queuedUserMessage(preview)];
  }, [messages, preview, previewQueued, awaitingAdmission]);

  const fileDrop = useFileDropZone({
    disabled: voiceActive,
    onFiles: (files) => composerRef.current?.addFiles(files),
  });

  function handleStop() {
    chatQueue.queue.pause();
    // Pausing puts an unsent draft back in the queue; the server has nothing
    // to stop.
    if (awaitingAdmission) return;
    setInferenceActivity(null);
    setContextStatus(null);
    void generation.cancel().catch(() => {
      toast.error({
        title: t("chat.errors.stopResponseTitle"),
        description: t("chat.errors.checkConnection"),
      });
    });
  }

  const markNewChatPersisted = useCallback(() => {
    if (!isNewRef.current) return false;
    isNewRef.current = false;
    setChatPersisted(true);
    setComposerDraftScope(chatComposerDraftScope(chatId));
    onPersisted?.();
    return true;
  }, [chatId, onPersisted]);

  const markGenerationStarted = useCallback(() => {
    if (!temporaryRef.current) {
      setActiveChatInCache(qc, chatId, true);
    }
  }, [chatId, qc]);

  function handleSubmit(
    text: string,
    attachments: FileUIPart[],
    openuiAction?: OpenUIAction,
  ) {
    if (
      !voiceActive &&
      !openuiAction &&
      text.trim().toLowerCase() === "/compact" &&
      attachments.length === 0
    ) {
      handleCompact();
      return;
    }
    if (voiceActive) {
      return voiceSessionRef.current?.sendMessage(text) ?? false;
    }
    setInferenceActivity(null);
    setContextStatus(null);
    const wasNew = !temporary && markNewChatPersisted();
    if (wasNew) {
      qc.setQueryData<ChatListItem[]>(chatKeys.list(), (prev) => {
        const next: ChatListItem = {
          id: chatId,
          title: null,
          kind: "text",
          pinned: false,
          projectId: projectId ?? null,
          updatedAt: Date.now(),
        };
        if (!prev) return [next];
        if (prev.some((c) => c.id === chatId)) return prev;
        return [next, ...prev];
      });
    }
    chatQueue.queue.enqueue({
      id: generateId(),
      text,
      files: attachments,
      body: {
        ...requestBody(
          { type: "submit" },
          openuiAction ? false : searchRequested,
          openuiAction ? undefined : imageOptions,
          !openuiAction && openuiRequested,
        ),
        ...(openuiAction ? { openuiAction } : {}),
      },
    });
    if (!openuiAction) {
      setSearchRequested(false);
      setOpenuiRequested(false);
      setImageOptions(undefined);
    }
  }

  const initialQueryFiredRef = useRef(false);
  useEffect(() => {
    const query = initialQuery?.trim();
    const selectedModelReady = models?.some(
      (model) => model.id === selectedId,
    );
    if (!query || initialQueryFiredRef.current || !selectedModelReady) return;
    initialQueryFiredRef.current = true;
    handleSubmit(query, []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialQuery, models, selectedId]);

  function handleRegenerate(messageId: string) {
    if (streaming || !configured) return;
    setInferenceActivity(null);
    setContextStatus(null);
    markGenerationStarted();
    regenerate({
      messageId,
      body: requestBody(
        {
          type: "regenerate",
          targetAssistantMessageId: messageId,
        },
        false,
        imageOptionsFromMetadata(
          messages.find((message) => message.id === messageId)?.metadata,
        ),
      ),
    });
  }

  function handleFork(messageId: string) {
    if (forkChat.isPending) return;
    forkChat.mutate(
      { id: chatId, messageId },
      {
        onSuccess: ({ id }) =>
          void navigate({ to: "/chat/$id", params: { id } }),
        onError: () =>
          toast.error({
            title: t("chat.messages.forkFailed"),
            description: t("chat.errors.tryAgain"),
          }),
      },
    );
  }

  // Handing off needs an agent to hand to. The sidebar keeps this list fresh
  // for administrators, so reading it here asks the server for nothing more.
  const { data: canHandOff = false } = useQuery({
    ...agentConnectionListQuery,
    enabled: isAdmin,
    staleTime: Infinity,
    select: (connections) =>
      connections.some((connection) => connection.workspaces.length > 0),
  });

  async function handleHandOff(messageId: string) {
    if (loadingOlderMessagesRef.current) {
      toast.error({
        title: t("chat.messages.handOffFailed"),
        description: t("chat.errors.tryAgain"),
      });
      return;
    }
    // A cold cache must not read as "no connections".
    let connections: AgentConnectionListItem[];
    try {
      connections = await qc.fetchQuery(agentConnectionListQuery);
    } catch {
      toast.error({
        title: t("chat.messages.handOffFailed"),
        description: t("chat.errors.tryAgain"),
      });
      return;
    }
    const setups = recentAgentSetups(connections, t);
    const target = setups[0];
    if (!target) {
      toast.error({
        title: t("chat.messages.handOffNoAgents"),
        description: t("chat.messages.handOffNoAgentsHint"),
      });
      return;
    }
    // A long chat loads its history in pages; the context must hold all of it.
    const history =
      olderMessageCursor !== null ? await loadOlderPages(true) : messages;
    if (!history) return;
    const chatTitle =
      chats?.find((chat) => chat.id === chatId)?.title ?? undefined;
    const context = buildChatHandoffContext(history, messageId, chatTitle);
    if (!context.ok) {
      toast.error({
        title: t("chat.messages.handOffFailed"),
        description: t("chat.messages.handOffMessageMissing"),
      });
      return;
    }
    const draft: AgentForkContext = {
      text: context.text,
      launchConfig: {},
      ...(context.title ? { title: context.title } : {}),
    };
    const draftId = generateId();
    window.sessionStorage.setItem(agentForkDraftKey(draftId), JSON.stringify(draft));
    void navigate({
      to: "/agents/new",
      search: {
        workspaceId: target.workspaceId,
        provider: target.provider,
        fork: draftId,
        // The most recent folder is only a guess; offer the others, if any.
        chooseWorkspace: hasSeveralAgentFolders(setups) ? "1" : undefined,
        handoff: "1",
      },
    });
  }

  function handleCompact() {
    if (streaming || !configured || messages.length === 0) return;
    setInferenceActivity(null);
    setContextStatus(null);
    markGenerationStarted();
    void sendMessage(undefined, { body: requestBody({ type: "compact" }) });
  }

  function handleContinue(messageId: string) {
    if (streaming || !configured || messages.at(-1)?.id !== messageId) return;
    setInferenceActivity(null);
    setContextStatus(null);
    markGenerationStarted();
    void sendMessage(undefined, {
      body: requestBody({ type: "continue", targetAssistantMessageId: messageId }),
    });
  }

  function handleReconnect() {
    if (streaming || !configured) return;
    setInferenceActivity(null);
    setContextStatus(null);
    // The reply may have gone on without this view: join it, or take what
    // it left.
    reconnect();
  }

  function handleEdit(messageId: string, text: string, files: FileUIPart[]) {
    if (streaming || !configured) return;
    setInferenceActivity(null);
    setContextStatus(null);
    markGenerationStarted();
    sendMessage(
      { text, files, messageId },
      {
        body: requestBody({
          type: "edit",
          targetUserMessageId: messageId,
        }),
      },
    );
  }

  // A per-message search request is scoped to the model that supports it, so
  // switching models drops it.
  function handleSelectModel(modelId: string) {
    if (voiceActive) {
      void endVoice().then((ended) => { if (ended) handleSelectModelAfterVoice(modelId); });
      return;
    }
    handleSelectModelAfterVoice(modelId);
  }

  function handleSelectModelAfterVoice(modelId: string) {
    // Choosing a plain model is choosing manual; choosing the router row is Auto.
    setSelectionModeState(modelId === ROUTER_MODEL_CONFIG_ID ? "auto" : "manual");
    setSearchRequested(false);
    setOpenuiRequested(false);
    setImageOptions(undefined);
    setSelectedId(modelId);
  }

  const mergeVoiceMessages = useCallback(
    (incoming: UIMessage[]) => {
      if (incoming.length === 0) return;
      setMessages((current) => {
        const next = [...current];
        const indexes = new Map(
          next.map((message, index) => [message.id, index] as const),
        );
        for (const message of incoming) {
          const index = indexes.get(message.id);
          if (index === undefined) {
            indexes.set(message.id, next.length);
            next.push(message);
          } else {
            next[index] = message;
          }
        }
        return next;
      });
    },
    [setMessages],
  );

  const handleVoicePersisted = useCallback(() => {
    setChatPersisted(true);
    markNewChatPersisted();
    void Promise.all([
      qc.invalidateQueries({ queryKey: chatKeys.list() }),
      qc.invalidateQueries({ queryKey: chatKeys.usage(chatId) }),
      qc.invalidateQueries({ queryKey: activityKeys.all() }),
    ]);
  }, [chatId, markNewChatPersisted, qc]);

  const [voiceEnding, setVoiceEnding] = useState(false);
  async function endVoice() {
    if (voiceEnding) return;
    setVoiceEnding(true);
    try {
      await voiceSessionRef.current?.end();
      setVoiceActive(false);
      return true;
    } catch (error) {
      toast.error({
        title: t("chat.voice.endVoiceFailedTitle"),
        description:
          error instanceof Error ? error.message : t("chat.errors.tryAgain"),
      });
      return false;
    } finally { setVoiceEnding(false); }
  }

  // Temporary mode is only switchable before the first message, matching the
  // header toggle's visibility rule.
  const canToggleTemporary =
    Boolean(isNew) && visibleMessages.length === 0 && !voiceActive && !renderEmptyState;
  const showEmptyState = visibleMessages.length === 0 && !voiceActive;
  let contextUsage: { usedTokens: number; contextWindow?: number } | undefined;
  if (contextMeterEnabled) {
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      const message = messages[index];
      if (message.role !== "assistant") continue;
      const stats = readMessageStats(message) ?? storedStats[message.id];
      if (stats?.contextTokens === undefined) continue;
      contextUsage = {
        usedTokens: stats.contextTokens,
        // The header describes the next turn, so a model switch must update
        // the limit immediately. The message snapshot is only an offline/error
        // fallback when the selected model config is unavailable.
        contextWindow:
          selectedModel?.contextWindow ?? stats.contextWindow,
      };
      break;
    }
  }

  const composer = (
    <Composer
      ref={composerRef}
      configured={configured}
      streaming={streaming || awaitingAdmission}
      searchAvailable={searchAvailable && !voiceActive}
      searchUnavailableReason={
        voiceActive
          ? t("chat.composer.unavailable.searchVoice")
          : searchUnavailableReason
      }
      searchRequested={searchAvailable && !voiceActive && searchRequested}
      openuiAvailable={openuiAvailable && !voiceActive}
      openuiUnavailableReason={
        voiceActive
          ? t("chat.composer.unavailable.openuiVoice")
          : openuiUnavailableReason
      }
      openuiRequested={openuiAvailable && !voiceActive && openuiRequested}
      imageAvailable={imageAvailable}
      imageModel={imageCapability?.model}
      imageSupportsQuality={imageCapability?.supportsQuality}
      imageConfiguredSize={imageCapability?.configuredSize}
      imageOptions={imageAvailable ? imageOptions : undefined}
      onImageOptions={setImageOptions}
      dropActive={fileDrop.active}
      models={models}
      selectedModelId={selectedIdForChat}
      reasoningControls={reasoningControls}
      reasoningLevel={reasoningLevel}
      voiceInstalled={voiceCapability?.installed ?? false}
      voiceEligible={!temporary}
      voiceAvailable={Boolean(voiceCapability?.available && configured)}
      voiceActive={voiceActive}
      voiceUnavailableReason={
        !configured
          ? modelLoading
            ? t("chat.composer.loadingModelPlaceholder")
            : t("chat.composer.unavailable.configureModelBeforeVoice")
          : voiceCapability?.unavailableReason === "stt-unavailable"
            ? t("chat.composer.unavailable.sttDisabled")
            : voiceCapability?.unavailableReason === "tts-unavailable"
              ? t("chat.composer.unavailable.ttsDisabled")
              : voiceCapability?.unavailableReason === "not-configured"
                ? t("chat.composer.unavailable.voiceAuthNotConfigured")
                : t("chat.composer.unavailable.voiceUnavailable")
      }
      attachmentsEnabled={!voiceActive}
      projectFiles={projectFiles}
      textInputDisabled={voiceEnding}
      commandActions={{
        compact:
          !voiceActive
            ? {
                onCompact: handleCompact,
                unavailableReason: streaming || awaitingAdmission
                  ? t("chat.composer.unavailable.waitForResponse")
                  : !configured
                    ? modelLoading
                      ? t("chat.composer.loadingModelPlaceholder")
                      : t("chat.composer.unavailable.configureModelFirst")
                    : messages.length === 0
                      ? t("chat.composer.unavailable.startConversationFirst")
                      : undefined,
              }
            : undefined,
        temporary: canToggleTemporary
          ? { active: temporary, onToggle: () => setTemporary((t) => !t) }
          : undefined,
        onNewChat: () => void navigate({ to: "/" }),
        onSearchChats: openPalette,
        onOpenSettings: () => void navigate({ to: "/settings" }),
        onSelectModel: handleSelectModel,
      }}
      onSelectReasoningLevel={(level) => {
        if (voiceActive) void endVoice().then((ended) => {
          if (ended) setReasoningLevels({ ...reasoningLevels, [selectedIdForChat]: level });
        });
        else setReasoningLevels({ ...reasoningLevels, [selectedIdForChat]: level });
      }}
      onToggleSearch={() => {
        if (searchAvailable && !voiceActive) setSearchRequested((selected) => !selected);
      }}
      onToggleOpenUI={() => {
        if (openuiAvailable && !voiceActive) {
          setOpenuiRequested((selected) => !selected);
        }
      }}
      connectors={connectors}
      onToggleConnector={(id) => {
        const connector = connectors.find((item) => item.id === id);
        if (!connector || connector.lockedReason) return;
        setConnectorsRequested((requested) =>
          requested.includes(id)
            ? requested.filter((item) => item !== id)
            : [...requested, id],
        );
      }}
      mcpServers={mcpServers}
      mcpUnavailableReason={
        modelSupportsSearch
          ? undefined
          : t("chat.composer.unavailable.mcpModel")
      }
      onToggleMcpServer={(id) =>
        setMcpChoice(toggleChatMcpServer(mcpServers, id))
      }
      autoAvailable={autoAvailable}
      autoUnavailableReason={autoUnavailableReason}
      chatQueue={
        awaitingAdmission
          ? { ...chatQueue, messages: chatQueue.messages.slice(1) }
          : chatQueue
      }
      onSubmit={handleSubmit}
      onStop={handleStop}
      onStartVoice={() => setVoiceActive(true)}
      onEndVoice={() => void endVoice()}
      onBeforeDictate={() => speech.stop()}
      isAdmin={isAdmin}
      draftUserId={session?.user.id}
      draftScope={composerDraftScope}
      draftEnabled={!temporary}
    />
  );

  return (
    <DocumentPanelProvider value={documentPanel}>
    <FilePanelProvider value={filePanel}>
    <ProjectSaveProvider value={projectSaveTarget}>
    <div className="relative flex min-w-0 flex-1 overflow-hidden">
    <div
      data-titlebar-interior={panel ? "" : undefined}
      className="relative flex min-w-0 flex-1 flex-col overflow-hidden"
      {...fileDrop.handlers}
    >
      <ChatHeader
        shareChatId={chatPersisted && !temporary ? chatId : undefined}
        sharingDisabled={streaming || voiceActive}
        files={{
          count: files.outputs.length + files.uploads.length,
          open: panel !== null,
          onToggle: () => setPanel((shown) => (shown ? null : { kind: "files" })),
        }}
        title={headerTitle}
        scheduledTaskName={scheduledTaskName}
        project={
          project && !(renderEmptyState && showEmptyState)
            ? { id: project.id, name: project.name }
            : undefined
        }
        contextUsage={contextUsage}
        sessionUsage={sessionCostEnabled ? chatUsage?.usage : undefined}
        imageUsage={sessionCostEnabled ? chatUsage?.images : undefined}
        showTempToggle={canToggleTemporary}
        temporary={temporary}
        onToggleTemporary={() => setTemporary((t) => !t)}
      />

      <MiniSpeechPlayer speech={speech} isAdmin={isAdmin} />

      {fileDrop.active && (
        <FileDropOverlay
          title={t("chat.composer.dropFilesTitle")}
          description={t("chat.composer.dropFilesDescription")}
        />
      )}

      {showEmptyState && renderEmptyState && !showOnboarding ? (
        renderEmptyState(composer, { selectModel: handleSelectModel })
      ) : showEmptyState ? (
        <div className="flex flex-1 flex-col items-center justify-center px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          {showOnboarding ? (
            <AdminOnboardingCard
              modelCount={models?.length ?? 0}
              onDismiss={() => setOnboardingDismissed(true)}
            />
          ) : (
            <div className="w-full max-w-3xl">
              <h1 className="mb-10 text-center text-2xl font-semibold tracking-tight md:text-3xl">
                {temporary ? t("chat.empty.temporaryTitle") : t("chat.empty.title")}
              </h1>
              {models?.length === 0 && (
                <p className="mb-6 text-center text-sm text-muted-foreground">
                  {t("chat.empty.noModels")}
                </p>
              )}
              {configured && temporary && (
                <p className="mb-6 text-center text-sm text-muted-foreground">
                  {t("chat.empty.temporaryHint")}
                </p>
              )}
              {composer}
            </div>
          )}
        </div>
      ) : (
        <>
          <MessageList
            messages={visibleMessages}
            streaming={streaming}
            status={awaitingAdmission ? "submitted" : status}
            inferenceActivity={inferenceActivity}
            contextStatus={contextStatus}
            error={awaitingAdmission ? undefined : error}
            reconnecting={reconnecting}
            configured={configured && !voiceActive && !awaitingAdmission}
            speech={speech}
            showStats={messageStatsEnabled}
            storedStats={storedStats}
            messageTimes={messageTimes}
            hasOlderMessages={olderMessageCursor !== null}
            loadingOlderMessages={loadingOlderMessages}
            olderMessagesFailed={olderMessagesFailed}
            onLoadOlderMessages={handleLoadOlderMessages}
            onLoadAllOlderMessages={handleLoadAllOlderMessages}
            onRegenerate={handleRegenerate}
            onContinue={voiceActive ? undefined : handleContinue}
            onFork={
              forkingSupported && chatPersisted && !temporary
                ? handleFork
                : undefined
            }
            onHandOff={canHandOff ? handleHandOff : undefined}
                onImageReference={imageAvailable && imageCapability?.supportsEditing !== false ? (file) => {
                  composerRef.current?.addReference(file);
                  setImageOptions({ size: "auto", quality: "auto" });
                } : undefined}
            onOpenUIAction={
              !voiceActive && configured && !streaming && chatQueue.messages.length === 0
                ? (action) => handleSubmit(action.message, [], action)
                : undefined
            }
            onQuote={
              voiceActive
                ? undefined
                : (text) => composerRef.current?.addQuote(text)
            }
            onEdit={handleEdit}
            onReconnect={handleReconnect}
            routingModelLabel={(id) =>
              models?.find((model) => model.id === id)?.label ?? null
            }
          />

          <div className="px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
            <div className="mx-auto max-w-3xl">
              {voiceActive && selectedModel && (
                <RealtimeVoiceSession
                  ref={voiceSessionRef}
                  chatId={chatId}
                  projectId={projectId ?? null}
                  modelConfigId={selectedIdForChat}
                  modelLabel={selectedModel.label}
                  webSearchEnabled={searchAvailable}
                  reasoningLevel={reasoningLevel}
                  onMessages={mergeVoiceMessages}
                  onPersisted={handleVoicePersisted}
                />
              )}
              {replyAlert.missed && !temporary && <AlertsIntro agents={isAdmin} />}
              {composer}
            </div>
          </div>
        </>
      )}
    </div>
    {panel?.kind === "files" && (
      <ChatFilesPanel
        files={files}
        onOpenFile={openFile}
        onOpenDocument={openDocument}
        onClose={closePanel}
      />
    )}
    {documentTarget && (
      <DocumentPanel
        messages={messages}
        toolCallId={documentTarget}
        streaming={streaming}
        onSelect={openDocument}
        onBack={showFiles}
        onClose={closePanel}
      />
    )}
    {fileTarget && <FilePanel file={fileTarget} onBack={showFiles} onClose={closePanel} />}
    </div>
    </ProjectSaveProvider>
    </FilePanelProvider>
    </DocumentPanelProvider>
  );
}
