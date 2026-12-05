import type {
  AgentRewindMode,
  AgentCollaborationMode,
  AgentConnectionDraft,
  AgentGoal,
  AgentModel,
  AgentProviderCatalog,
  AgentPromptImage,
  AgentProviderSessionMetadata,
  AgentProviderId,
  AgentReadyConnectionProbe,
  AgentRuntimeEnvelope,
  AgentSessionCommand,
  AgentSessionLaunchConfig,
  AgentSessionStats,
  AgentSlashCommand,
  AgentInteractionValue,
  AgentUsageSnapshot,
} from "@overtchat/agent-bridge";
import type { HostTarget } from "@overtchat/agent-runtime/runtime/process";

export type AgentRuntimeEvent = Extract<
  AgentRuntimeEnvelope,
  { type: "runtime_event" }
>["data"];

export type AgentRuntimeInitialState = {
  state: Record<string, unknown>;
  messages: unknown[];
  /** Native context used only to reconcile uncertain submissions after recovery. */
  submissionHistory?: unknown[];
  models: AgentModel[];
  commands: AgentSlashCommand[];
  stats: AgentSessionStats;
};

export type AgentSessionIdentity = {
  providerSessionId: string;
  providerSessionPath: string;
  sessionName: string | null;
};

export type AgentSessionLaunch = AgentSessionLaunchConfig & {
  executable: string;
  cwd: string;
  detectedVersion?: string | null;
  resume?: {
    providerSessionId: string;
    providerSessionPath: string;
  };
};

export type AgentSessionChangeResult = {
  session: AgentProviderSessionMetadata;
  draft?: string;
  replacesCurrentSession?: boolean;
};

export type ResolvedAgentImage = AgentPromptImage & {
  data: string;
};

export type AgentSubmissionOptions = {
  clientMessageId?: string;
};

export interface AgentRuntimeClient {
  onEvent(subscriber: (event: AgentRuntimeEvent) => void): () => void;
  getState(timeoutMs?: number): Promise<Record<string, unknown>>;
  getMessages(): Promise<{ messages: unknown[] }>;
  getAvailableModels(timeoutMs?: number): Promise<AgentModel[]>;
  getSessionStats(): Promise<AgentSessionStats>;
  getCommands(): Promise<AgentSlashCommand[]>;
  prompt(
    message: string,
    images?: readonly ResolvedAgentImage[],
    options?: AgentSubmissionOptions,
  ): Promise<unknown>;
  steer(
    message: string,
    images?: readonly ResolvedAgentImage[],
    options?: AgentSubmissionOptions,
  ): Promise<unknown>;
  abort(): Promise<unknown>;
  setModel(modelId: string): Promise<unknown>;
  setThinkingLevel(level: string): Promise<unknown>;
  setCollaborationMode?(mode: AgentCollaborationMode): Promise<unknown>;
  setFastMode?(enabled: boolean): Promise<unknown>;
  setMode?(modeId: string): Promise<unknown>;
  updateGoal?(
    action: "set" | "pause" | "resume" | "clear",
    objective?: string,
  ): Promise<AgentGoal | null>;
  compact(customInstructions?: string): Promise<unknown>;
  setAutoCompaction(enabled: boolean): Promise<unknown>;
  setSessionName(name: string): Promise<unknown>;
  respondToInteraction(
    id: string,
    response: {
      value?: string;
      values?: Record<string, AgentInteractionValue>;
      confirmed?: boolean;
      cancelled?: boolean;
    },
  ): void | Promise<void>;
  retryInteractive?(): Promise<unknown>;
  getUsage?(): Promise<AgentUsageSnapshot>;
  rewind?(messageId: string, mode: AgentRewindMode): Promise<void>;
  forkSession?(
    messageId: string,
    mode: "edit" | "fork",
  ): Promise<AgentSessionChangeResult>;
  discardForkedSession?(session: AgentProviderSessionMetadata): Promise<void>;
  stop(): Promise<void>;
}

export type AgentRuntimeEventClassification = {
  started: boolean;
  terminal: boolean;
};

export interface AgentRuntimeEventClassifier {
  reset(): void;
  classify(event: AgentRuntimeEvent): AgentRuntimeEventClassification;
}

export interface AgentProviderAdapter {
  readonly provider: AgentProviderId;
  /** Restart-only providers steer by cancelling, then submitting a normal prompt. */
  readonly steering?: "restart";
  /** Providers without usage notifications need stats polling while active. */
  readonly pollUsage?: boolean;
  /** Whether provider state shows the turn still running. Background work
   * alone does not: it keeps running between turns and a wake starts a new one. */
  busyFromState?(state: Record<string, unknown>): boolean;
  startSession(
    target: HostTarget,
    launch: AgentSessionLaunch,
  ): AgentRuntimeClient | Promise<AgentRuntimeClient>;
  /**
   * The provider may carry a resumed session on under a new id and file, as
   * one that keeps a single writer per session file does when another process
   * still holds it. The runtime then follows the session the provider reports
   * instead of refusing it.
   */
  followsMovedSessions?: boolean;
  /**
   * An event after which the provider may already be on another session. The
   * runtime then re-reads the session at once rather than when the turn ends,
   * so nothing acts on the old one in between.
   */
  sessionMoveEvent?(event: AgentRuntimeEvent): boolean;
  probeConnection(
    draft: AgentConnectionDraft,
  ): Promise<AgentReadyConnectionProbe>;
  probeTarget(
    target: HostTarget,
    executable: string,
  ): Promise<AgentReadyConnectionProbe>;
  listWorkspaceSessions(
    target: HostTarget,
    executable: string,
    workspacePath: string,
  ): Promise<AgentProviderSessionMetadata[]>;
  fetchCatalog(
    target: HostTarget,
    launch: Omit<AgentSessionLaunch, "resume">,
  ): Promise<AgentProviderCatalog>;
  sessionIdentity(state: Record<string, unknown>): AgentSessionIdentity;
  createEventClassifier(): AgentRuntimeEventClassifier;
  commandsFromEvent(
    event: AgentRuntimeEvent,
  ): AgentSlashCommand[] | null;
  mergeCommands(
    discovered: readonly AgentSlashCommand[],
  ): AgentSlashCommand[];
  normalizeCommand(
    command: AgentSessionCommand,
    state: Record<string, unknown>,
  ): AgentSessionCommand;
}
