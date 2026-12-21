"use client";

import { ErrorNotice } from "@/components/ui/error-notice";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { generateId } from "ai";
import type {
  AgentPromptImage,
  AgentProviderId,
  AgentSessionLaunchConfig,
} from "@overtchat/agent-bridge";
import {
  agentPromptWithHistory,
  agentProviderMetadata,
  agentSessionLaunchConfigSchema,
  type AgentForkContext,
} from "@overtchat/agent-bridge";
import { AGENT_HISTORY_MAX_CHARS } from "@overtchat/shared/agent-history";
import { SidebarToggle } from "@/components/SidebarToggle";
import { AgentAttachedHistory } from "@/components/agents/AgentAttachedHistory";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import {
  AGENT_CREATE_PREFERENCES_KEY,
  DEFAULT_AGENT_CREATE_PREFERENCES,
  mergeAgentProviderPreferences,
  parseAgentCreatePreferences,
} from "@/lib/agents/createPreferences";
import {
  agentSessionDraftRestoreKey,
  agentForkDraftKey,
  resolveAgentSessionDraftSelection,
} from "@/lib/agents/sessionDraft";
import { AGENT_PROVIDER_VISUALS } from "@/lib/agents/providerVisuals";
import { recentAgentSetups } from "@/lib/agents/setups";
import {
  useAgentWorkspaceCatalog,
  useAgentConnections,
  useCreateAgentSession,
} from "@/lib/queries/agentConnections";
import { sendAgentSessionCommand } from "@/lib/queries/agentSessions";
import { authClient } from "@/lib/auth/client";
import { newAgentComposerDraftScope } from "@/lib/chat/composer-drafts";
import { useLocalStorage } from "@/lib/useLocalStorage";
import { cn } from "@/lib/utils";
import { FileDropZone } from "@/components/chat/FileDropZone";
import { AgentComposer, type AgentComposerHandle } from "./AgentComposer";
import { AgentSetupPicker } from "./AgentSetupPicker";
import { agentImageDropLabels } from "@/lib/agents/imageDrop";

export function NewAgentSessionView({
  provider,
  workspaceId,
  workspaceName,
  workspacePath,
  forkId,
  chooseWorkspace,
  handoff,
}: {
  provider: AgentProviderId;
  workspaceId: string;
  workspaceName: string;
  workspacePath: string;
  /** Session-storage draft holding the conversation being forked. */
  forkId: string | null;
  /** Focus the folder picker so a fork can move to another workspace. */
  chooseWorkspace: boolean;
  /** A chat handoff, not an agent fork: no agent is chosen yet. */
  handoff: boolean;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { data: authSession } = authClient.useSession();
  const isAdmin = authSession?.user.role === "admin";
  const [forkContext, setForkContext] = useState<AgentForkContext | null>(null);
  const [forkLoaded, setForkLoaded] = useState(false);
  const providerMetadata = agentProviderMetadata(provider);
  const providerVisual = AGENT_PROVIDER_VISUALS[provider];
  const connections = useAgentConnections();
  const catalog = useAgentWorkspaceCatalog(workspaceId, provider);
  const setups = useMemo(
    () => recentAgentSetups(connections.data ?? [], t),
    [connections.data, t],
  );
  const createSession = useCreateAgentSession();
  const [sendingFirstPrompt, setSendingFirstPrompt] = useState(false);
  const [modelId, setModelId] = useState("");
  const [thinkingOptionId, setThinkingOptionId] = useState("");
  const [modeId, setModeId] = useState("");
  const [storedPreferences, setStoredPreferences] = useLocalStorage<unknown>(
    AGENT_CREATE_PREFERENCES_KEY,
    DEFAULT_AGENT_CREATE_PREFERENCES,
  );
  const [forkError, setForkError] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      try {
        const value = forkId
          ? window.sessionStorage.getItem(agentForkDraftKey(forkId))
          : null;
        if (forkId && !value) throw new Error("Missing fork history");
        const context = value ? (JSON.parse(value) as AgentForkContext) : null;
        if (context) {
          if (
            typeof context.text !== "string" ||
            !context.text ||
            context.text.length > AGENT_HISTORY_MAX_CHARS
          )
            throw new Error("Invalid fork history");
          const config = agentSessionLaunchConfigSchema.parse(
            context.launchConfig,
          );
          setForkContext({
            text: context.text,
            launchConfig: config,
            ...(typeof context.title === "string" && context.title.trim()
              ? { title: context.title.trim().slice(0, 120) }
              : {}),
          });
          setModelId(config.model ?? "");
          setThinkingOptionId(config.thinkingOptionId ?? "");
          setModeId(config.modeId ?? "");
        }
        setForkError(false);
      } catch {
        setForkError(true);
      }
      setForkLoaded(true);
    });
    return () => cancelAnimationFrame(frame);
  }, [forkId]);
  const preferences = useMemo(
    () => parseAgentCreatePreferences(storedPreferences),
    [storedPreferences],
  );
  const providerPreferences = preferences.providerPreferences?.[provider];
  const selection = useMemo(
    () =>
      resolveAgentSessionDraftSelection({
        provider,
        catalog: catalog.data,
        preferences: providerPreferences,
        modelId,
        thinkingOptionId,
        modeId,
      }),
    [
      catalog.data,
      modeId,
      modelId,
      provider,
      providerPreferences,
      thinkingOptionId,
    ],
  );
  const selectedModel = selection.model;
  const loadingDefaults = catalog.isFetching && !catalog.data;
  const pending = createSession.isPending || sendingFirstPrompt;
  const supportsImages = selectedModel?.input.includes("image") === true;
  // Typing stays open while the model catalog loads; only sending waits on it.
  const composerDisabled = !forkLoaded || forkError;
  const composerRef = useRef<AgentComposerHandle>(null);

  useEffect(() => {
    document.title = t("agents.newSession.pageTitle", {
      provider: providerMetadata.label,
      workspace: workspaceName,
    });
  }, [providerMetadata.label, t, workspaceName]);

  function updateProviderPreferences(
    updates: Parameters<typeof mergeAgentProviderPreferences>[0]["updates"],
  ) {
    setStoredPreferences(
      mergeAgentProviderPreferences({ preferences, provider, updates }),
    );
  }

  async function submit(
    message: string,
    images: AgentPromptImage[],
  ): Promise<boolean> {
    if (!forkLoaded || forkError) return false;
    let prompt: string;
    try {
      prompt = agentPromptWithHistory(message, forkContext?.text);
    } catch (cause) {
      toast.error({ title: String(cause) });
      return false;
    }
    if (loadingDefaults) {
      toast.error({ title: t("agents.composer.modelDefaultsLoading") });
      return false;
    }
    if (!catalog.data) {
      toast.error({
        title: t("agents.newSession.modelDefaultsErrorTitle"),
        description:
          catalog.error instanceof Error
            ? catalog.error.message
            : t("agents.newSession.catalogUnavailable", {
                provider: providerMetadata.label,
              }),
      });
      return false;
    }
    if (!selectedModel) {
      toast.error({ title: t("agents.newSession.selectModel") });
      return false;
    }

    const launchConfig: AgentSessionLaunchConfig = {
      model: selectedModel.id,
      ...(selection.thinkingOptionId
        ? { thinkingOptionId: selection.thinkingOptionId }
        : {}),
      ...(selection.modeId ? { modeId: selection.modeId } : {}),
    };
    updateProviderPreferences({
      model: selectedModel.id,
      ...(selection.modeId ? { mode: selection.modeId } : {}),
      ...(selection.thinkingOptionId
        ? {
            thinkingByModel: {
              [selectedModel.id]: selection.thinkingOptionId,
            },
          }
        : {}),
    });

    let sessionId: string;
    try {
      sessionId = await createSession.mutateAsync({
        workspaceId,
        provider,
        launchConfig,
      });
    } catch (cause) {
      toast.error({
        title: t("agents.newSession.startFailedTitle", {
          provider: providerMetadata.label,
        }),
        description:
          cause instanceof Error
            ? cause.message
            : t("agents.newSession.startFailedFallback"),
      });
      return false;
    }

    setSendingFirstPrompt(true);
    // Name the session before its first prompt, or the agent titles it from
    // the attached history. A failed rename must not block the conversation.
    if (forkContext?.title) {
      await sendAgentSessionCommand(sessionId, {
        type: "set_session_name",
        name: forkContext.title,
      }).catch(() => undefined);
    }
    try {
      await sendAgentSessionCommand(sessionId, {
        type: "prompt",
        message: prompt,
        ...(images.length > 0 ? { images } : {}),
        clientMessageId: generateId(),
      });
    } catch (cause) {
      window.sessionStorage.setItem(
        agentSessionDraftRestoreKey(sessionId),
        prompt,
      );
      toast.error({
        title: t("agents.session.commandFailed", {
          provider: providerMetadata.label,
        }),
        description:
          cause instanceof Error
            ? cause.message
            : t("agents.newSession.firstMessageFailed"),
      });
    } finally {
      if (forkId) window.sessionStorage.removeItem(agentForkDraftKey(forkId));
      void navigate({ to: "/agents/$id", params: { id: sessionId }, replace: true });
    }
    return true;
  }

  return (
    <FileDropZone
      className="flex min-h-0 flex-1 flex-col overflow-hidden"
      disabled={composerDisabled || loadingDefaults}
      accepting={supportsImages}
      kind="images"
      onFiles={(files) => composerRef.current?.addFiles(files)}
      {...agentImageDropLabels(providerMetadata.label, t)}
    >
      <header data-titlebar className="flex h-12 shrink-0 items-center gap-1 border-b px-3">
        <SidebarToggle />
        <div
          aria-label={t("agents.session.providerAgent", {
            provider: providerMetadata.label,
          })}
          className="flex shrink-0 items-center gap-1.5 rounded-md px-1.5 py-1 text-xs font-medium"
        >
          <span
            className={cn(
              "flex size-6 items-center justify-center rounded-md border bg-background",
              providerVisual.darkSurface && "bg-zinc-950",
            )}
            aria-hidden="true"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={providerVisual.icon}
              alt=""
              className="size-4 object-contain"
            />
          </span>
          <span className="hidden sm:inline">{providerMetadata.label}</span>
        </div>
        <span
          className="hidden h-4 w-px bg-border sm:block"
          aria-hidden="true"
        />
        <span
          className="hidden max-w-40 truncate px-1 font-mono text-xs text-muted-foreground md:block lg:max-w-64 xl:max-w-96"
          title={workspacePath}
        >
          {workspacePath}
        </span>
      </header>

      {/* The title and setup sit on the composer, centred; on phones they drop to the thumb. */}
      <main className="flex min-h-0 flex-1 flex-col justify-end overflow-y-auto px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] md:justify-center md:pb-[12vh]">
        <div className="mx-auto w-full max-w-(--chat-max-width)">
          <h1 className="mb-8 pl-3.5 text-2xl tracking-tight max-md:sr-only">
            {t("agents.newSession.heading", {
              provider: providerMetadata.label,
            })}
          </h1>
          {/* The first pill's icon lines up with the title and the composer's content. */}
          <div className="mb-4 flex min-w-0 flex-wrap items-center gap-1 px-1.5">
            {setups.some((setup) => setup.workspaceId === workspaceId) ? (
              <AgentSetupPicker
                setups={setups}
                connections={connections.data ?? []}
                workspaceId={workspaceId}
                provider={provider}
                // A fork keeps its agent; a handoff may still choose one.
                lockedProvider={forkId && !handoff ? provider : null}
                fork={forkId}
                handoff={handoff}
                focusWorkspace={chooseWorkspace}
                defaultOpenWorkspace={handoff && chooseWorkspace}
              />
            ) : (
              <p className="truncate px-2 text-sm leading-7 text-muted-foreground">
                {workspaceName}
              </p>
            )}
          </div>
          {forkError && (
            <ErrorNotice
              className="mb-3"
              message={t("agents.newSession.forkRestoreError")}
            />
          )}
          {catalog.isError && !catalog.data && (
            <ErrorNotice
              className="mb-3"
              message={catalog.error}
              fallback={t("agents.newSession.modelDefaultsErrorFallback")}
              actions={
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={catalog.isFetching}
                  onClick={() => void catalog.refetch()}
                >
                  <RefreshCw /> {t("common.actions.retry")}
                </Button>
              }
            />
          )}
          {forkContext && (
            <AgentAttachedHistory
              className="mb-3"
              text={forkContext.text}
              action={
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setForkContext(null);
                    if (forkId)
                      window.sessionStorage.removeItem(
                        agentForkDraftKey(forkId),
                      );
                  }}
                >
                  {t("common.actions.remove")}
                </Button>
              }
            />
          )}
          <AgentComposer
            ref={composerRef}
            providerLabel={providerMetadata.label}
            commands={[]}
            queuedMessages={[]}
            supportsSteer={false}
            supportsImages={supportsImages}
            running={false}
            pending={pending}
            stopping={false}
            disabled={composerDisabled}
            sendDisabledReason={
              loadingDefaults ? t("agents.composer.modelDefaultsLoading") : null
            }
            autoFocus={!chooseWorkspace}
            isAdmin={isAdmin}
            controls={{
              providerLabel: providerMetadata.label,
              models: catalog.data?.models ?? [],
              currentModel: selectedModel
                ? { provider: selectedModel.provider, id: selectedModel.id }
                : null,
              thinkingLevel: selection.thinkingOptionId || null,
              thinkingOptions: selectedModel?.thinkingOptions ?? [],
              collaborationMode: "default",
              collaborationModes: [],
              fastModeEnabled: false,
              fastModeAvailable: false,
              modeId: selection.modeId,
              modes: selection.modes,
              disabled: pending,
              modelLoading: loadingDefaults,
              onSelectModel: (model) => {
                setModelId(model.id);
                setThinkingOptionId("");
                updateProviderPreferences({ model: model.id });
              },
              onSelectThinking: (level) => {
                if (!selectedModel) return;
                setThinkingOptionId(level);
                updateProviderPreferences({
                  model: selectedModel.id,
                  thinkingByModel: { [selectedModel.id]: level },
                });
              },
              onSelectCollaborationMode: () => undefined,
              onToggleFastMode: () => undefined,
              onSelectMode: (selectedModeId) => {
                setModeId(selectedModeId);
                updateProviderPreferences({ mode: selectedModeId });
              },
            }}
            onSubmit={submit}
            onStop={() => undefined}
            onEditQueued={async () => false}
            onDeleteQueued={async () => false}
            onSteerQueued={async () => false}
            draftUserId={authSession?.user.id}
            draftScope={newAgentComposerDraftScope(forkId)}
          />
        </div>
      </main>
    </FileDropZone>
  );
}
