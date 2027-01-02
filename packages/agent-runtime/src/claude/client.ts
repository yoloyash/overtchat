import { randomUUID, type UUID } from "node:crypto";
import { stripVTControlCharacters } from "node:util";
import {
  query as createSdkQuery,
  type CanUseTool,
  type PermissionMode,
  type PermissionResult,
  type PermissionUpdate,
  type Query,
  type SDKMessage,
  type SDKUserMessage,
  type SlashCommand,
} from "@anthropic-ai/claude-agent-sdk";
import type {
  AgentInteractionValue,
  AgentMode,
  AgentModel,
  AgentSessionStats,
  AgentSlashCommand,
  AgentUsageSnapshot,
} from "@overtchat/agent-bridge";
import type {
  AgentRuntimeClient,
  AgentRuntimeEvent,
  AgentSessionLaunch,
  AgentSubmissionOptions,
  ResolvedAgentImage,
} from "@overtchat/agent-runtime/providers/types";
import type { HostTarget } from "@overtchat/agent-runtime/runtime/process";
import {
  claudeModesForModels,
  isClaudePermissionMode,
  parseClaudeModels,
  readClaudeSettingsModels,
} from "@overtchat/agent-runtime/claude/models";
import { spawnClaudeOnHost } from "@overtchat/agent-runtime/claude/process";
import {
  readClaudeSessionForResume,
  renameClaudeSession,
} from "@overtchat/agent-runtime/claude/sessions";
import { forkClaudeSession } from "@overtchat/agent-runtime/claude/rewind";
import {
  appendSubagentEvents,
  clipEvent,
  isBackgroundLaunchResult,
  isInterruptedResult,
  isSubagentTool,
  subagentLaunchPart,
  summarizeChildToolUse,
  type SubagentStatus,
} from "@overtchat/agent-runtime/claude/subagents";
import { parseClaudeUsage } from "@overtchat/agent-runtime/claude/usage";

/** Where a Task/Agent launch lives in the transcript, by its tool_use id. */
type SubagentOwner = {
  messageId: string;
  partId: string;
  backgrounded: boolean;
};

type Deferred<T> = {
  promise: Promise<T>;
  resolve(value: T): void;
  reject(error: unknown): void;
};

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

class ClaudeInputQueue implements AsyncIterable<SDKUserMessage> {
  private readonly values: SDKUserMessage[] = [];
  private readonly waiters: Array<(value: IteratorResult<SDKUserMessage>) => void> = [];
  private closed = false;

  push(value: SDKUserMessage): void {
    if (this.closed) throw new Error("Claude input is closed.");
    const waiter = this.waiters.shift();
    if (waiter) waiter({ value, done: false });
    else this.values.push(value);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    for (const waiter of this.waiters.splice(0)) {
      waiter({ value: undefined, done: true });
    }
  }

  [Symbol.asyncIterator](): AsyncIterator<SDKUserMessage> {
    return {
      next: () => {
        const value = this.values.shift();
        if (value) return Promise.resolve({ value, done: false });
        if (this.closed) {
          return Promise.resolve({ value: undefined, done: true });
        }
        return new Promise((resolve) => this.waiters.push(resolve));
      },
    };
  }
}

type PendingInteraction = {
  kind: "permission" | "question";
  resolve(value: PermissionResult): void;
  suggestions?: PermissionUpdate[];
  input: Record<string, unknown>;
  questions?: ClaudeQuestion[];
  toolName: string;
};

type ClaudeQuestion = {
  question: string;
  header?: string;
  multiSelect?: boolean;
  options?: Array<{ label: string; description?: string }>;
};

type AssistantProjection = {
  role: "assistant";
  id: string;
  content: Array<Record<string, unknown>>;
  timestamp: number;
  stopReason?: "error";
  errorMessage?: string;
  overtchatProviderMessageId?: string;
};

/** The transcript divider shared with Pi/OMP compaction. */
type CompactionDivider = {
  id: string;
  role: "compactionSummary";
  timestamp: number;
  status: "running" | "completed" | "failed" | "interrupted";
  trigger?: "auto" | "manual";
  tokensBefore?: number;
};

const INTERRUPT_SETTLE_MS = 5_000;
// Usage also scans local transcripts and calls the plan usage endpoint.
const USAGE_TIMEOUT_MS = 20_000;

const EMPTY_STATS: AgentSessionStats = {
  sessionFile: null,
  sessionId: null,
  userMessages: 0,
  assistantMessages: 0,
  toolCalls: 0,
  toolResults: 0,
  totalMessages: 0,
  tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
  cost: 0,
};

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function assistantProjectionText(projection: AssistantProjection): string {
  return projection.content
    .flatMap((part) => (typeof part.text === "string" ? [part.text] : []))
    .join("\n");
}

/** The text of a tool_result, whether Claude sent a string or blocks. */
function resultText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.flatMap((part) => {
    const block = record(part);
    return block?.type === "text" && typeof block.text === "string" ? [block.text] : [];
  }).join("\n");
}

function commandRows(commands: readonly SlashCommand[]): AgentSlashCommand[] {
  return commands.map((command) => ({
    name: command.name,
    description: command.description || undefined,
    argumentHint: command.argumentHint || undefined,
    source: "custom",
  }));
}

function interactionToolDetail(
  toolName: string,
  input: Record<string, unknown>,
): Record<string, unknown> {
  if (toolName === "Bash" && typeof input.command === "string") {
    return { type: "shell", command: input.command };
  }
  const filePath =
    typeof input.file_path === "string"
      ? input.file_path
      : typeof input.path === "string"
        ? input.path
        : undefined;
  if (toolName === "Write" && filePath && typeof input.content === "string") {
    return { type: "write", filePath, content: input.content };
  }
  if ((toolName === "Edit" || toolName === "NotebookEdit") && filePath) {
    return { type: "edit", filePath };
  }
  return { type: "json", value: input };
}

/** What the command is for, then why Claude Code stopped to ask about it. */
function permissionMessage(
  modeId: PermissionMode,
  options: Parameters<CanUseTool>[2],
): string {
  const reason = stripVTControlCharacters(options.decisionReason ?? "").trim();
  const why = [
    // Safety checks, ask rules and hooks still prompt in this mode.
    modeId === "bypassPermissions"
      ? "Claude Code asks about this even with Bypass Permissions on."
      : "",
    // Claude Code's generic reason says no more than the prompt itself.
    reason === "This command requires approval" ? "" : reason,
  ].filter(Boolean).join(" ");
  return [options.description, why].filter(Boolean).join("\n\n") ||
    "Claude needs permission to continue.";
}

function questionsFromInput(input: Record<string, unknown>): ClaudeQuestion[] {
  if (!Array.isArray(input.questions)) return [];
  return input.questions.flatMap((candidate) => {
    const question = record(candidate);
    if (!question || typeof question.question !== "string") return [];
    const options = Array.isArray(question.options)
      ? question.options.flatMap((candidateOption) => {
          const option = record(candidateOption);
          return option && typeof option.label === "string"
            ? [{
                label: option.label,
                ...(typeof option.description === "string"
                  ? { description: option.description }
                  : {}),
              }]
            : [];
        })
      : [];
    return [{
      question: question.question,
      ...(typeof question.header === "string" ? { header: question.header } : {}),
      ...(question.multiSelect === true ? { multiSelect: true } : {}),
      ...(options.length ? { options } : {}),
    }];
  });
}

function questionFields(questions: readonly ClaudeQuestion[]) {
  return questions.map((question, index) => ({
    id: String(index),
    label: question.header || `Question ${index + 1}`,
    description: question.question,
    type: question.multiSelect
      ? ("multiselect" as const)
      : question.options?.length
        ? ("select" as const)
        : ("text" as const),
    required: true,
    secret: false,
    allowOther: true,
    options: (question.options ?? []).map((option) => ({
      value: option.label,
      label: option.label,
      description: option.description,
    })),
  }));
}

function safeEnvironment(): Record<string, string | undefined> {
  // The connector's local child already inherits process.env, while an SSH
  // child inherits the remote login environment. Sending the connector's full
  // environment as command prefixes would both override remote credentials
  // and expose local secrets in process arguments.
  return {
    CLAUDE_AGENT_SDK_CLIENT_APP: "overtchat/0.11.1",
    TERM: "dumb",
    NO_COLOR: "1",
  };
}

function thinkingOptions(level: string | undefined) {
  if (level === "off") return { thinking: { type: "disabled" as const } };
  if (["low", "medium", "high", "xhigh", "max"].includes(level ?? "")) {
    return {
      // Reasoning text is omitted unless a summary is requested.
      thinking: { type: "adaptive" as const, display: "summarized" as const },
      effort: level as "low" | "medium" | "high" | "xhigh" | "max",
    };
  }
  return {};
}

export class ClaudeRuntimeClient implements AgentRuntimeClient {
  private readonly subscribers = new Set<(event: AgentRuntimeEvent) => void>();
  private readonly pendingInteractions = new Map<string, PendingInteraction>();
  private readonly assistantMessages = new Map<string, AssistantProjection>();
  private readonly toolNames = new Map<string, string>();
  /** Task/Agent tool_use ids, including nested ones, to the part they feed. */
  private readonly subagents = new Map<string, SubagentOwner>();
  /** Native task ids to the Task/Agent tool_use that started them. */
  private readonly subagentTasks = new Map<string, string>();
  private input = new ClaudeInputQueue();
  private sdkQuery!: Query;
  private consumeGeneration = 0;
  private consumePromise: Promise<void> = Promise.resolve();
  private lifecycleTail: Promise<void> = Promise.resolve();
  private readyPromise: Promise<void>;
  private sessionId?: string;
  private sessionName: string | null = null;
  /** A name given before the first turn, when no transcript can hold it yet. */
  private pendingSessionName: string | null = null;
  private savingSessionName = false;
  /** Whether a turn has begun, so Claude Code has a transcript on disk. */
  private transcriptStarted = false;
  private models: AgentModel[] = [];
  private modes: AgentMode[] = [];
  private commands: AgentSlashCommand[] = [];
  private messages: unknown[] = [];
  private stats: AgentSessionStats = EMPTY_STATS;
  private contextInputUsage?: { input: number; cacheRead: number; cacheWrite: number; output: number };
  private contextRevision = 0;
  private contextBoundarySeen = false;
  private contextQuerySupported = true;
  private contextTokens: number | null = null;
  private reportedContextWindow?: number;
  private reportedContextModel?: string;
  /** A catalog model ID, so clients can match it to a listed model. */
  private selectedModel?: string;
  /** The model Claude Code last reported running, often a resolved alias. */
  private runtimeModel?: string;
  private thinkingOptionId?: string;
  private modeId: PermissionMode;
  private active = false;
  private backgroundTasks = new Set<string>();
  private readonly turnEndWaiters = new Set<() => void>();
  private activeTurnHasAssistantText = false;
  /**
   * The reply Claude Code writes when a turn stops on an API error ("API
   * Error: 529 Overloaded", a usage limit), held back until the result says
   * whether the turn failed: a failed turn shows that text as its error, so
   * showing the reply as well would repeat it.
   */
  private withheldErrorReplies: AssistantProjection[] = [];
  private compacting = false;
  private compactionDivider?: CompactionDivider;
  private stopped = false;
  private restarting = false;
  private recentStderr = "";
  private currentStreamMessageId?: string;
  /** The block of the streaming message that started most recently. */
  private currentStreamBlockIndex?: number;

  constructor(
    private readonly target: HostTarget,
    private readonly launch: AgentSessionLaunch,
  ) {
    this.sessionId = launch.resume?.providerSessionId ?? randomUUID();
    this.selectedModel = launch.model;
    this.thinkingOptionId = launch.thinkingOptionId;
    this.modeId = isClaudePermissionMode(launch.modeId ?? "")
      ? launch.modeId as PermissionMode
      : "auto";
    this.readyPromise = this.initialize();
    void this.readyPromise.catch(() => {});
  }

  onEvent(subscriber: (event: AgentRuntimeEvent) => void): () => void {
    this.subscribers.add(subscriber);
    return () => this.subscribers.delete(subscriber);
  }

  async getState(): Promise<Record<string, unknown>> {
    await this.readyPromise;
    return {
      sessionId: this.sessionId,
      sessionFile: this.launch.resume?.providerSessionPath ?? this.sessionId,
      sessionName: this.sessionName,
      model: this.selectedModel
        ? { provider: "claude", id: this.selectedModel }
        : null,
      thinkingLevel: this.thinkingOptionId ?? "high",
      modeId: this.modeId,
      modes: this.modes,
      isStreaming: this.active,
      hasPendingAsyncWork: this.backgroundTasks.size > 0,
      isCompacting: this.compacting,
    };
  }

  async getMessages(): Promise<{ messages: unknown[] }> {
    await this.readyPromise;
    return { messages: [...this.messages] };
  }

  async getAvailableModels(): Promise<AgentModel[]> {
    await this.readyPromise;
    return this.models;
  }

  async getSessionStats(): Promise<AgentSessionStats> {
    await this.readyPromise;
    const counts = this.messages.reduce<{
      userMessages: number;
      assistantMessages: number;
      toolCalls: number;
      toolResults: number;
    }>(
      (current, message) => {
        const value = record(message);
        const role = value?.role;
        if (role === "user") current.userMessages += 1;
        if (role === "assistant") {
          current.assistantMessages += 1;
          const content = Array.isArray(value?.content) ? value.content : [];
          current.toolCalls += content.filter(
            (part) => record(part)?.type === "toolCall",
          ).length;
        }
        if (role === "toolResult") current.toolResults += 1;
        return current;
      },
      { userMessages: 0, assistantMessages: 0, toolCalls: 0, toolResults: 0 },
    );
    return {
      ...this.stats,
      ...counts,
      sessionFile: this.launch.resume?.providerSessionPath ?? this.sessionId ?? null,
      sessionId: this.sessionId ?? null,
      totalMessages: this.messages.length,
    };
  }

  async getCommands(): Promise<AgentSlashCommand[]> {
    await this.readyPromise;
    return this.commands;
  }

  async prompt(
    message: string,
    images: readonly ResolvedAgentImage[] = [],
    options: AgentSubmissionOptions = {},
  ): Promise<unknown> {
    return this.withLifecycle(async () => {
      await this.readyPromise;
      return this.submit(message, images, options, false);
    });
  }

  async steer(
    message: string,
    images: readonly ResolvedAgentImage[] = [],
    options: AgentSubmissionOptions = {},
  ): Promise<unknown> {
    return this.withLifecycle(async () => {
      await this.readyPromise;
      return this.submit(message, images, options, true);
    });
  }

  async getUsage(): Promise<AgentUsageSnapshot> {
    await this.readyPromise;
    if (this.stopped) throw new Error("Claude session stopped.");
    const query = this.sdkQuery;
    // Experimental SDK control request; older CLIs may not answer it.
    if (typeof query.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET !== "function") {
      throw new Error("This Claude Code version does not report account usage.");
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const usage = await Promise.race([
        query.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error("Claude Code did not report account usage in time.")),
            USAGE_TIMEOUT_MS,
          );
          timer.unref?.();
        }),
      ]);
      return parseClaudeUsage(usage);
    } finally {
      clearTimeout(timer);
    }
  }

  async abort(): Promise<unknown> {
    return this.withLifecycle(async () => {
      await this.readyPromise;
      this.cancelInteractions(new Error("Claude interaction was cancelled."));
      const result = await this.sdkQuery.interrupt();
      // The interrupt ends the main turn with a result and spares background
      // tasks. Restart only when Claude does not end the turn.
      if (!(await this.waitForTurnEnd(INTERRUPT_SETTLE_MS))) await this.restartQuery();
      return result;
    });
  }

  async setModel(modelId: string): Promise<unknown> {
    return this.withLifecycle(async () => {
      await this.readyPromise;
      if (!this.models.some((model) => model.id === modelId)) {
        throw new Error(`Claude Code did not report model ${modelId}.`);
      }
      await this.sdkQuery.setModel(modelId);
      this.selectedModel = modelId;
      this.runtimeModel = undefined;
      this.reportedContextWindow = undefined;
      this.reportedContextModel = undefined;
      this.updateContextUsage(null);
      this.emitConfig();
      await this.refreshContextUsage();
      return undefined;
    });
  }

  async setThinkingLevel(level: string): Promise<unknown> {
    return this.withLifecycle(async () => {
      await this.readyPromise;
      const model = this.models.find((candidate) => candidate.id === this.selectedModel);
      if (!model?.thinkingOptions?.some((option) => option.id === level)) {
        throw new Error(`Claude model ${this.selectedModel ?? "selection"} does not provide thinking level ${level}.`);
      }
      this.thinkingOptionId = level;
      await this.restartQuery();
      this.emitConfig();
      return undefined;
    });
  }

  async setMode(modeId: string): Promise<unknown> {
    return this.withLifecycle(async () => {
      await this.readyPromise;
      if (!isClaudePermissionMode(modeId) || !this.modes.some((mode) => mode.id === modeId)) {
        throw new Error(`Claude Code does not provide permission mode ${modeId}.`);
      }
      await this.sdkQuery.setPermissionMode(modeId);
      this.modeId = modeId;
      this.emitConfig();
      return undefined;
    });
  }

  async compact(customInstructions?: string): Promise<unknown> {
    if (customInstructions) {
      throw new Error("Claude Code does not accept custom compaction instructions.");
    }
    return this.withLifecycle(async () => {
      await this.readyPromise;
      this.compacting = true;
      this.contextBoundarySeen = true;
      this.contextInputUsage = undefined;
      this.updateContextUsage(null);
      this.emit({ type: "compaction_start" });
      // The divider stands in for the command, as it does for Pi/OMP.
      this.openCompactionDivider("manual");
      this.send("/compact", randomUUID(), false);
    });
  }

  setAutoCompaction(): Promise<unknown> {
    return Promise.reject(
      new Error("Claude Code manages context compaction automatically."),
    );
  }

  async rewind(
    messageId: string,
    mode: import("@overtchat/agent-bridge").AgentRewindMode,
  ): Promise<void> {
    return this.withLifecycle(async () => {
      await this.readyPromise;
      if (this.active)
        throw new Error("Cannot rewind Claude while a turn is active.");
      const index = this.messages.findIndex((value) => {
        const message = record(value);
        return message?.role === "user" && message.id === messageId;
      });
      if (index < 0)
        throw new Error("Claude could not find that user message.");
      const previous = this.messages
        .slice(0, index)
        .findLast((value) => record(value)?.role === "assistant");
      const previousRecord = record(previous);
      const resumeAt =
        previousRecord?.overtchatProviderMessageId ?? previousRecord?.id;
      if (index > 0 && typeof resumeAt !== "string")
        throw new Error(
          "Claude did not provide the preceding turn's checkpoint.",
        );
      // Restore files before switching conversation sessions: checkpoints
      // belong to the original session and do not survive a native fork.
      if (mode !== "conversation") {
        const result = await this.sdkQuery.rewindFiles(messageId, {
          dryRun: false,
        });
        if (!result.canRewind)
          throw new Error(
            result.error ?? "No file checkpoint found for that message.",
          );
      }
      if (mode === "files") return;
      // Materialize the native fork before changing the durable session identity.
      // Query initialization alone does not persist a fork until another prompt.
      const fork = await forkClaudeSession(
        this.target, this.sessionId!,
        this.launch.resume?.providerSessionPath ?? this.sessionId!,
        this.launch.cwd, typeof resumeAt === "string" ? resumeAt : undefined,
      );
      const saved = await readClaudeSessionForResume(this.target, fork.providerSessionPath);
      await this.restartQuery({ ...fork, empty: saved.empty });
      // The SDK remaps UUIDs while forking. Import those IDs so a second rewind
      // targets the new native transcript rather than the old display IDs.
      this.messages = saved.messages;
      this.assistantMessages.clear();
      this.toolNames.clear();
      this.subagents.clear();
      this.subagentTasks.clear();
      this.currentStreamMessageId = undefined;
      this.contextInputUsage = undefined;
      this.updateContextUsage(null);
      await this.refreshContextUsage();
    });
  }

  async setSessionName(name: string): Promise<unknown> {
    return this.withLifecycle(async () => {
      await this.readyPromise;
      try {
        await this.writeSessionName(name);
        this.pendingSessionName = null;
      } catch (error) {
        // Claude Code writes a new session's transcript during its first turn,
        // so until then there is no file to hold the name. Keep it for then.
        if (this.transcriptStarted) throw error;
        this.pendingSessionName = name;
      }
      this.sessionName = name;
      this.emit({ type: "session_info_update", title: name });
      return undefined;
    });
  }

  private writeSessionName(name: string): Promise<void> {
    return renameClaudeSession(
      this.target,
      this.launch.resume?.providerSessionPath ?? this.sessionId!,
      this.sessionId!,
      name,
    );
  }

  /** Writes a name given before the first turn, once the transcript exists. */
  private savePendingSessionName(): void {
    const name = this.pendingSessionName;
    if (name === null || this.savingSessionName) return;
    this.savingSessionName = true;
    void this.writeSessionName(name)
      .then(() => {
        if (this.pendingSessionName === name) this.pendingSessionName = null;
      })
      // The transcript may not be on disk yet; the end of the turn tries again.
      .catch(() => {})
      .finally(() => {
        this.savingSessionName = false;
      });
  }

  respondToInteraction(
    id: string,
    response: {
      value?: string;
      values?: Record<string, AgentInteractionValue>;
      confirmed?: boolean;
      cancelled?: boolean;
    },
  ): void {
    const pending = this.pendingInteractions.get(id);
    if (!pending) return;
    this.pendingInteractions.delete(id);
    this.emit({ type: "interaction_resolved", id });
    if (pending.kind === "question") {
      if (response.cancelled) {
        pending.resolve({
          behavior: "deny",
          message: "The user cancelled the question.",
          decisionClassification: "user_reject",
        });
        return;
      }
      const answers = Object.fromEntries(
        (pending.questions ?? []).map((question, index) => {
          const value = response.values?.[String(index)];
          return [
            question.question,
            Array.isArray(value) ? value.join(", ") : String(value ?? ""),
          ];
        }),
      );
      pending.resolve({
        behavior: "allow",
        updatedInput: { ...pending.input, answers },
        decisionClassification: "user_temporary",
      });
      return;
    }
    const allow =
      !response.cancelled &&
      (response.confirmed === true ||
        response.value === "Allow once" ||
        response.value === "Allow always");
    if (!allow) {
      pending.resolve({
        behavior: "deny",
        message: "The user denied this action.",
        decisionClassification: "user_reject",
      });
      return;
    }
    const always = response.value === "Allow always";
    if (pending.toolName === "ExitPlanMode") {
      this.modeId = "acceptEdits";
      void this.sdkQuery.setPermissionMode("acceptEdits").catch(() => {});
      this.emitConfig();
    }
    pending.resolve({
      behavior: "allow",
      updatedInput: pending.input,
      ...(always && pending.suggestions?.length
        ? { updatedPermissions: pending.suggestions }
        : {}),
      decisionClassification: always ? "user_permanent" : "user_temporary",
    });
  }

  async stop(): Promise<void> {
    if (this.stopped) return;
    this.stopped = true;
    this.cancelInteractions(new Error("Claude session stopped."));
    this.input.close();
    this.sdkQuery?.close();
    await this.consumePromise.catch(() => {});
    this.resetActivity();
  }

  private async initialize(): Promise<void> {
    let resume = this.launch.resume?.providerSessionId;
    if (this.launch.resume) {
      const saved = await readClaudeSessionForResume(this.target, this.launch.resume.providerSessionPath);
      this.messages = saved.messages;
      if (saved.empty) resume = undefined;
      this.transcriptStarted = true;
    }
    if (this.stopped) throw new Error("Claude session stopped.");
    this.startQuery(resume);
    const [initialized, settingsModels] = await Promise.all([
      this.sdkQuery.initializationResult(),
      readClaudeSettingsModels(this.target),
    ]);
    const models = initialized.models;
    const commands = initialized.commands;
    this.models = parseClaudeModels(models, settingsModels);
    if (!this.models.length) {
      throw new Error("Claude Code did not report any usable models.");
    }
    this.commands = commandRows(commands);
    this.modes = claudeModesForModels(models);
    if (!this.modes.some((mode) => mode.id === this.modeId)) {
      this.modeId = "default";
      await this.sdkQuery.setPermissionMode(this.modeId);
    }
    this.selectedModel ??= this.models.find((model) => model.isDefault)?.id ?? this.models[0]?.id;
    this.thinkingOptionId ??= this.models.find((model) => model.id === this.selectedModel)?.defaultThinkingOptionId;
    await this.refreshContextUsage();
  }

  private startQuery(resume?: string): void {
    const generation = ++this.consumeGeneration;
    this.contextRevision += 1;
    this.contextQuerySupported = true;
    this.resetActivity();
    this.input = new ClaudeInputQueue();
    this.sdkQuery = createSdkQuery({
      prompt: this.input,
      options: {
        cwd: this.launch.cwd,
        env: safeEnvironment(),
        pathToClaudeCodeExecutable: this.launch.executable,
        ...(resume ? { resume } : { sessionId: this.sessionId }),
        enableFileCheckpointing: true,
        extraArgs: { "replay-user-messages": null },
        ...(this.selectedModel ? { model: this.selectedModel } : {}),
        ...thinkingOptions(this.thinkingOptionId),
        includePartialMessages: true,
        // Without this the SDK forwards only a subagent's tool blocks.
        forwardSubagentText: true,
        // Stop ends only the main turn, as in Claude Code. Claude stops its own
        // tasks with TaskStop, and /reload ends them all.
        perTaskStopAffordance: true,
        settingSources: ["user", "project", "local"],
        systemPrompt: { type: "preset", preset: "claude_code" },
        permissionMode: this.modeId,
        allowDangerouslySkipPermissions: true,
        canUseTool: this.canUseTool,
        stderr: (data) => this.captureStderr(data),
        spawnClaudeCodeProcess: (options) =>
          spawnClaudeOnHost(this.target, options, (data) =>
            this.captureStderr(data),
          ),
      },
    });
    this.consumePromise = this.consume(this.sdkQuery, generation);
  }

  private readonly canUseTool: CanUseTool = async (toolName, input, options) => {
    const pending = deferred<PermissionResult>();
    const questions = toolName === "AskUserQuestion" ? questionsFromInput(input) : [];
    const id = `claude:${questions.length ? "question" : "permission"}:${options.requestId}`;
    this.pendingInteractions.set(id, {
      kind: questions.length ? "question" : "permission",
      resolve: pending.resolve,
      suggestions: options.suggestions,
      input,
      questions,
      toolName,
    });
    if (questions.length) {
      this.emit({
        type: "interaction_request",
        id,
        method: "form",
        title: questions.length === 1
          ? questions[0]?.header ?? "Claude needs your input"
          : "Claude needs your input",
        message: questions.length === 1
          ? questions[0]?.question
          : "Answer the following questions to continue.",
        fields: questionFields(questions),
      });
    } else {
      const title = options.title || `Allow ${options.displayName || toolName}?`;
      // Without a suggested rule there is nothing to save, and Claude asks again next time.
      const persistent = Boolean(options.suggestions?.length);
      this.emit({
        type: "interaction_request",
        id,
        method: "select",
        title,
        message: permissionMessage(this.modeId, options),
        options: persistent ? ["Allow once", "Allow always", "Deny"] : ["Allow once", "Deny"],
        approvalKind: "tool",
        toolName,
        toolDetail: interactionToolDetail(toolName, input),
        approveValue: "Allow once",
        ...(persistent ? { alwaysValue: "Allow always" } : {}),
        denyValue: "Deny",
      });
    }
    const abort = () => {
      if (!this.pendingInteractions.delete(id)) return;
      this.emit({ type: "interaction_resolved", id });
      pending.resolve({
        behavior: "deny",
        message: "The action was cancelled.",
        interrupt: true,
      });
    };
    options.signal.addEventListener("abort", abort, { once: true });
    try {
      return await pending.promise;
    } finally {
      options.signal.removeEventListener("abort", abort);
    }
  };

  private async submit(
    message: string,
    images: readonly ResolvedAgentImage[],
    options: AgentSubmissionOptions,
    steering: boolean,
  ): Promise<void> {
    if (this.stopped) throw new Error("Claude session is stopped.");
    const content = images.length
      ? [
          { type: "text", text: message },
          ...images.map((image) => ({
            type: "image",
            source: {
              type: "base64",
              media_type: image.mediaType,
              data: image.data,
            },
          })),
        ]
      : message;
    const user = {
      role: "user",
      id: randomUUID(),
      overtchatRewindable: false,
      content: [
        ...(message ? [{ type: "text", text: message }] : []),
        ...images.map((image) => ({
          type: "image",
          url: `/api/uploads/${image.uploadId}`,
          mimeType: image.mediaType,
          filename: image.filename,
        })),
      ],
      timestamp: Date.now(),
      ...(options.clientMessageId
        ? { overtchatSubmissionId: options.clientMessageId }
        : {}),
    };
    this.messages.push(user);
    this.emit({ type: "message_end", message: user });
    this.send(content, user.id, steering);
  }

  private send(
    content: string | unknown[],
    uuid: UUID,
    steering: boolean,
  ): void {
    if (this.stopped) throw new Error("Claude session is stopped.");
    this.startTurn();
    this.input.push({
      type: "user",
      message: { role: "user", content } as SDKUserMessage["message"],
      parent_tool_use_id: null,
      uuid,
      origin: { kind: "human" },
      ...(steering ? { priority: "next" as const } : {}),
    });
  }

  private async restartQuery(fork?: {
    providerSessionId: string;
    providerSessionPath: string;
    empty: boolean;
  }): Promise<void> {
    if (this.stopped) throw new Error("Claude session stopped.");
    const previousId = this.sessionId;
    const previousResume = this.launch.resume;
    this.restarting = true;
    this.input.close();
    this.sdkQuery.close();
    await this.consumePromise.catch(() => {});
    this.restarting = false;
    if (this.stopped) throw new Error("Claude session stopped.");
    if (fork) {
      this.sessionId = fork.providerSessionId;
      this.launch.resume = {
        providerSessionId: fork.providerSessionId,
        providerSessionPath: fork.providerSessionPath,
      };
    }
    try {
      this.startQuery((fork?.empty ?? this.messages.length === 0) ? undefined : this.sessionId);
      const [initialized, settingsModels] = await Promise.all([
        this.sdkQuery.initializationResult(),
        readClaudeSettingsModels(this.target),
      ]);
      this.models = parseClaudeModels(initialized.models, settingsModels);
      this.modes = claudeModesForModels(initialized.models);
      this.commands = commandRows(initialized.commands);
      if (this.stopped) throw new Error("Claude session stopped.");
      if (!fork) await this.refreshContextUsage();
    } catch (error) {
      if (fork) {
        // A failed reopen must not leave the live identity ahead of the journal.
        this.restarting = true;
        this.input.close();
        this.sdkQuery.close();
        await this.consumePromise.catch(() => {});
        this.sessionId = previousId;
        this.launch.resume = previousResume;
        this.restarting = false;
        if (!this.stopped) {
          this.startQuery(this.messages.length === 0 ? undefined : previousId);
          await this.sdkQuery.initializationResult().catch(() => {});
        }
      }
      throw error;
    }
  }

  private async consume(query: Query, generation: number): Promise<void> {
    try {
      for await (const message of query) {
        if (generation !== this.consumeGeneration) return;
        this.handleMessage(message);
      }
      if (!this.stopped && !this.restarting && generation === this.consumeGeneration) {
        throw new Error("Claude Code exited unexpectedly.");
      }
    } catch (error) {
      if (this.stopped || this.restarting || generation !== this.consumeGeneration) return;
      const detail = this.recentStderr.trim();
      const message = `${errorText(error)}${detail ? `\n${detail}` : ""}`;
      this.resetActivity();
      this.emit({ type: "rpc_error", error: message });
      this.emit({ type: "process_exit", error: message });
    }
  }

  private handleMessage(message: SDKMessage): void {
    if (message.type === "system") {
      this.handleSystem(message as SDKMessage & Record<string, unknown>);
      return;
    }
    if (message.type === "stream_event") {
      this.handleStream(message as SDKMessage & Record<string, unknown>);
      return;
    }
    if (message.type === "assistant") {
      this.handleAssistant(message as SDKMessage & Record<string, unknown>);
      return;
    }
    if (message.type === "user") {
      this.handleUser(message as SDKMessage & Record<string, unknown>);
      return;
    }
    if (message.type === "result") {
      this.handleResult(message as SDKMessage & Record<string, unknown>);
    }
  }

  private handleSystem(message: SDKMessage & Record<string, unknown>): void {
    const subtype = message.subtype;
    if (subtype === "init") {
      // Claude brackets every main turn with init/result, including autonomous
      // continuations after a background task finishes. A user prompt is not
      // the only way a turn can start. Sidechain output is not a parent turn.
      if (!message.parent_tool_use_id) this.startTurn();
      this.sessionId = String(message.session_id);
      this.transcriptStarted = true;
      this.savePendingSessionName();
      if (typeof message.model === "string") {
        // Native commands can change the model without going through setModel.
        // Never carry a previous model's capacity into the new model's turn.
        if (this.reportedContextModel && this.reportedContextModel !== message.model) {
          this.reportedContextWindow = undefined;
          this.reportedContextModel = undefined;
          this.updateContextUsage(null);
        }
        this.runtimeModel = message.model;
        this.selectedModel = this.catalogModelId(message.model);
      }
      if (isClaudePermissionMode(String(message.permissionMode ?? ""))) {
        this.modeId = message.permissionMode as PermissionMode;
      }
      if (Array.isArray(message.slash_commands)) {
        this.commands = message.slash_commands.flatMap((name) =>
          typeof name === "string"
            ? [{ name: name.replace(/^\//u, ""), source: "custom" as const }]
            : [],
        );
        this.emit({ type: "available_commands_update", commands: this.commands });
      }
      this.emitConfig();
      return;
    }
    if (subtype === "commands_changed" && Array.isArray(message.commands)) {
      this.commands = commandRows(message.commands as SlashCommand[]);
      this.emit({ type: "available_commands_update", commands: this.commands });
      return;
    }
    if (subtype === "session_state_changed") {
      // This describes the whole CLI, including children. It cannot identify
      // parent turn boundaries, and an idle from the prior turn can arrive
      // after a new submission. Use init/result and the task roster instead.
      return;
    }
    if (subtype === "background_tasks_changed" && Array.isArray(message.tasks)) {
      // The SDK defines REPLACE semantics. Do not pair task_started and
      // task_notification edges: the empty roster may precede the notification.
      this.backgroundTasks = new Set(message.tasks.flatMap((task) => {
        const id = record(task)?.task_id;
        return typeof id === "string" ? [id] : [];
      }));
      return;
    }
    if (subtype === "task_started" && typeof message.task_id === "string") {
      // Only Task/Agent launches have a part; background shells do not.
      const toolUseId = typeof message.tool_use_id === "string" ? message.tool_use_id : null;
      const owner = toolUseId ? this.subagents.get(toolUseId) : undefined;
      if (!toolUseId || !owner) return;
      this.subagentTasks.set(message.task_id, toolUseId);
      if (message.is_backgrounded === true) owner.backgrounded = true;
      this.updateSubagent(toolUseId, (part) => ({
        ...part,
        status: "running",
        title: typeof message.description === "string" && message.description.trim()
          ? message.description
          : part.title,
        agentType: typeof message.subagent_type === "string"
          ? message.subagent_type
          : part.agentType,
      }));
      return;
    }
    if (subtype === "task_updated" && typeof message.task_id === "string") {
      const toolUseId = this.subagentTasks.get(message.task_id);
      const patch = record(message.patch);
      const owner = toolUseId ? this.subagents.get(toolUseId) : undefined;
      if (!toolUseId || !owner || !patch) return;
      if (patch.is_backgrounded === true) owner.backgrounded = true;
      const status = patch.status === "completed" ? "completed"
        : patch.status === "failed" ? "failed"
          : patch.status === "killed" ? "stopped"
            : patch.status === "running" || patch.status === "pending" ? "running"
              : null;
      this.updateSubagent(toolUseId, (part) => ({
        ...part,
        ...(status ? { status } : {}),
        ...(typeof patch.description === "string" && patch.description.trim()
          ? { title: patch.description }
          : {}),
      }));
      return;
    }
    if (subtype === "task_notification" && typeof message.task_id === "string") {
      const toolUseId = typeof message.tool_use_id === "string"
        ? message.tool_use_id
        : this.subagentTasks.get(message.task_id);
      if (!toolUseId) return;
      const status: SubagentStatus = message.status === "failed" ? "failed"
        : message.status === "stopped" ? "stopped"
          : "completed";
      this.updateSubagent(toolUseId, (part) => ({ ...part, status }));
      return;
    }
    if (subtype === "status") {
      if (message.status === "compacting" && !this.compacting) {
        this.compacting = true;
        this.contextBoundarySeen = true;
        this.contextInputUsage = undefined;
        this.updateContextUsage(null);
        this.emit({ type: "compaction_start" });
      }
      // Claude repeats "compacting" every 30 seconds; only one divider opens.
      if (message.status === "compacting") this.openCompactionDivider();
      else if (message.status === null && this.compacting) {
        this.compacting = false;
        this.emit({
          type: "compaction_end",
          ...(typeof message.compact_error === "string"
            ? { error: message.compact_error }
            : {}),
        });
      }
      // A successful status precedes compact_boundary, which carries the counts.
      if (message.status === null &&
        (message.compact_result === "failed" || typeof message.compact_error === "string")) {
        this.settleCompactionDivider({ status: "failed" });
      }
      return;
    }
    if (subtype === "compact_boundary") {
      this.contextBoundarySeen = true;
      const metadata = record(message.compact_metadata);
      const postTokens = metadata?.post_tokens ?? metadata?.postTokens;
      const preTokens = this.usageNumber(metadata?.pre_tokens ?? metadata?.preTokens);
      this.contextInputUsage = undefined;
      this.updateContextUsage(this.usageNumber(postTokens));
      if (!this.compactionDivider) this.openCompactionDivider();
      this.settleCompactionDivider({
        status: "completed",
        ...(metadata?.trigger === "manual" || metadata?.trigger === "auto"
          ? { trigger: metadata.trigger }
          : {}),
        // pre_tokens is the whole context, but post_tokens omits the system
        // prompt and tools, so "before → after" would overstate the saving.
        ...(preTokens === null ? {} : { tokensBefore: preTokens }),
      });
      if (this.compacting) {
        this.compacting = false;
        this.emit({ type: "compaction_end" });
      }
    }
  }

  private handleStream(message: SDKMessage & Record<string, unknown>): void {
    const event = record(message.event);
    if (!event) return;
    // A child's stream must not become, or hijack, the parent's live message.
    // Its completed blocks arrive as assistant frames and feed the part.
    if (message.parent_tool_use_id) return;
    this.releaseErrorReplies();
    if (event.type === "message_start") {
      this.contextInputUsage = undefined;
      this.readRequestUsage(record(record(event.message)?.usage));
    } else if (event.type === "message_delta") {
      this.readRequestUsage(record(event.usage), true);
    }
    if (event.type === "message_start") {
      const native = record(event.message);
      if (typeof native?.id === "string") {
        this.currentStreamMessageId = native.id;
        this.currentStreamBlockIndex = undefined;
        this.ensureAssistant(native.id);
      }
      return;
    }
    const messageId = this.currentStreamMessageId;
    if (!messageId) return;
    if (event.type === "message_stop") {
      this.currentStreamMessageId = undefined;
      return;
    }
    const index = typeof event.index === "number" ? event.index : 0;
    if (event.type === "content_block_start") {
      const block = record(event.content_block);
      this.currentStreamBlockIndex = index;
      if (block) this.mergeAssistantBlock(messageId, block, index, true);
      return;
    }
    if (event.type === "content_block_delta") {
      const delta = record(event.delta);
      if (!delta) return;
      const projection = this.ensureAssistant(messageId);
      const part = projection.content[index];
      if (delta.type === "text_delta" && typeof delta.text === "string") {
        projection.content[index] = {
          type: "text",
          text: `${typeof part?.text === "string" ? part.text : ""}${delta.text}`,
        };
      } else if (delta.type === "thinking_delta" && typeof delta.thinking === "string") {
        projection.content[index] = {
          type: "thinking",
          thinking: `${typeof part?.thinking === "string" ? part.thinking : ""}${delta.thinking}`,
        };
      } else if (delta.type === "input_json_delta" && typeof delta.partial_json === "string") {
        projection.content[index] = {
          ...(part ?? { type: "toolCall", id: `tool-${index}`, name: "tool" }),
          overtchatPartialArguments: `${typeof part?.overtchatPartialArguments === "string" ? part.overtchatPartialArguments : ""}${delta.partial_json}`,
        };
      }
      this.publishAssistant(projection, "message_update");
    }
  }

  private handleAssistant(message: SDKMessage & Record<string, unknown>): void {
    const native = record(message.message);
    if (!native || typeof native.id !== "string") return;
    if (typeof message.parent_tool_use_id === "string") {
      this.appendSubagentActivity(
        message.parent_tool_use_id,
        Array.isArray(native.content) ? native.content : [],
      );
      return;
    }
    if (native.model !== "<synthetic>") {
      this.readRequestUsage(record(native.usage));
    }
    const content = Array.isArray(native.content) ? native.content : [];
    // `error` is a category ("server_error", "rate_limit"); the reply's own
    // text is what explains the failure.
    if (typeof message.error === "string" && !this.assistantMessages.has(native.id)) {
      this.withheldErrorReplies.push({
        role: "assistant",
        id: native.id,
        content: content.flatMap((block) => {
          const text = record(block)?.type === "text" ? record(block)?.text : undefined;
          return typeof text === "string" ? [{ type: "text", text }] : [];
        }),
        timestamp: Date.now(),
        ...(typeof message.uuid === "string"
          ? { overtchatProviderMessageId: message.uuid }
          : {}),
      });
      return;
    }
    this.releaseErrorReplies();
    const projection = this.ensureAssistant(native.id);
    if (typeof message.uuid === "string") projection.overtchatProviderMessageId = message.uuid;
    // While a message streams, each finished block arrives as its own frame
    // under the same id, so it belongs where that block has been streaming.
    // The stream stays open: the message's later blocks are still to come.
    const streamIndex =
      this.currentStreamMessageId === native.id && content.length === 1
        ? this.currentStreamBlockIndex
        : undefined;
    for (const [index, block] of content.entries()) {
      const value = record(block);
      if (value) {
        this.mergeAssistantBlock(
          native.id, value, streamIndex ?? index, streamIndex !== undefined,
        );
      }
    }
    this.publishAssistant(projection, "message_end");
  }

  /**
   * `streamed` places the block at its own stream index. Other frames carry no
   * position, so they replace the part of the same tool call or kind.
   */
  private mergeAssistantBlock(
    messageId: string,
    block: Record<string, unknown>,
    index: number,
    streamed = false,
  ): void {
    const projection = this.ensureAssistant(messageId);
    const sameBlock = (candidate: Record<string, unknown> | undefined) => {
      if (!candidate) return false;
      if (block.type === "tool_use") return candidate.id === block.id;
      if (block.type === "text") return candidate.type === "text";
      if (block.type === "thinking") return candidate.type === "thinking";
      return false;
    };
    const current = projection.content[index];
    const matchingIndex =
      streamed && (current === undefined || sameBlock(current))
        ? index
        : projection.content.findIndex(sameBlock);
    const destination = matchingIndex >= 0
      ? matchingIndex
      : current === undefined
        ? index
        : projection.content.length;
    if (block.type === "text" && typeof block.text === "string") {
      projection.content[destination] = { type: "text", text: block.text };
    } else if (block.type === "thinking" && typeof block.thinking === "string") {
      projection.content[destination] = { type: "thinking", thinking: block.thinking };
    } else if (block.type === "tool_use" && typeof block.id === "string") {
      const name = typeof block.name === "string" ? block.name : "tool";
      if (isSubagentTool(name)) {
        const previous = record(projection.content[destination]);
        projection.content[destination] = subagentLaunchPart(
          block.id,
          record(block.input),
          previous?.type === "subagent" ? previous : null,
        );
        if (!this.subagents.has(block.id)) {
          this.subagents.set(block.id, {
            messageId, partId: block.id, backgrounded: false,
          });
        }
        return;
      }
      this.toolNames.set(block.id, name);
      projection.content[destination] = {
        type: "toolCall",
        id: block.id,
        name,
        arguments: record(block.input) ?? block.input ?? {},
      };
    }
  }

  private findSubagent(
    toolUseId: string,
  ): { owner: SubagentOwner; projection: AssistantProjection; index: number } | null {
    const owner = this.subagents.get(toolUseId);
    const projection = owner ? this.assistantMessages.get(owner.messageId) : undefined;
    if (!owner || !projection) return null;
    const index = projection.content.findIndex(
      (part) => part.type === "subagent" && part.id === owner.partId,
    );
    return index >= 0 ? { owner, projection, index } : null;
  }

  /** Replace the part rather than mutate it: emitted copies share references. */
  private updateSubagent(
    toolUseId: string,
    patch: (part: Record<string, unknown>) => Record<string, unknown>,
  ): void {
    const found = this.findSubagent(toolUseId);
    if (!found) return;
    const part = found.projection.content[found.index]!;
    const next = patch(part);
    if (next === part) return;
    found.projection.content[found.index] = next;
    this.publishAssistant(found.projection, "message_update");
  }

  /** Log a child's completed blocks under the launch that owns it. */
  private appendSubagentActivity(parentToolUseId: string, content: unknown[]): void {
    const owner = this.subagents.get(parentToolUseId);
    if (!owner) return;
    const additions: string[] = [];
    for (const value of content) {
      const block = record(value);
      if (!block) continue;
      if (block.type === "text" && typeof block.text === "string" && block.text.trim()) {
        additions.push(clipEvent(block.text.trim()));
      } else if (block.type === "tool_use" && typeof block.id === "string") {
        const name = typeof block.name === "string" ? block.name : "tool";
        // A nested launch folds into the top-level part; depth is not shown.
        if (isSubagentTool(name)) this.subagents.set(block.id, owner);
        else this.toolNames.set(block.id, name);
        additions.push(summarizeChildToolUse(name, record(block.input)));
      }
    }
    if (additions.length === 0) return;
    this.updateSubagent(owner.partId, (part) => ({
      ...part,
      events: appendSubagentEvents(
        Array.isArray(part.events) ? part.events as string[] : [],
        additions,
      ),
    }));
  }

  /** Only failures of a child's tools are worth a line in the parent view. */
  private appendSubagentToolFailures(parentToolUseId: string, content: unknown[]): void {
    const owner = this.subagents.get(parentToolUseId);
    if (!owner) return;
    const additions: string[] = [];
    for (const value of content) {
      const block = record(value);
      if (block?.type !== "tool_result" || block.is_error !== true) continue;
      const toolName = typeof block.tool_use_id === "string"
        ? this.toolNames.get(block.tool_use_id) ?? "tool"
        : "tool";
      const text = resultText(block.content).split("\n")[0] ?? "";
      additions.push(clipEvent(`${toolName} failed${text ? `: ${text}` : ""}`, 400));
    }
    if (additions.length === 0) return;
    this.updateSubagent(owner.partId, (part) => ({
      ...part,
      events: appendSubagentEvents(
        Array.isArray(part.events) ? part.events as string[] : [],
        additions,
      ),
    }));
  }

  /** A foreground Task settles on its tool_result; a backgrounded one on its
   * task_notification, after an immediate launch notice. */
  private settleSubagentResult(toolUseId: string, block: Record<string, unknown>): void {
    const owner = this.subagents.get(toolUseId);
    if (!owner) return;
    const text = resultText(block.content);
    if (block.is_error !== true && isBackgroundLaunchResult(text)) {
      owner.backgrounded = true;
      return;
    }
    if (owner.backgrounded) return;
    const status: SubagentStatus = block.is_error !== true ? "completed"
      : isInterruptedResult(text) ? "stopped" : "failed";
    this.updateSubagent(toolUseId, (part) => ({ ...part, status }));
  }

  private stopRunningSubagents(): void {
    for (const owner of new Set(this.subagents.values())) {
      this.updateSubagent(owner.partId, (part) =>
        part.status === "running" ? { ...part, status: "stopped" } : part);
    }
  }

  private handleUser(message: SDKMessage & Record<string, unknown>): void {
    // A sent UUID becomes a rewind checkpoint only after Claude echoes it.
    const index = this.messages.findIndex(
      (value) =>
        record(value)?.role === "user" && record(value)?.id === message.uuid,
    );
    if (index >= 0) {
      const acknowledged = {
        ...record(this.messages[index]),
        overtchatRewindable: true,
      };
      this.messages[index] = acknowledged;
      this.emit({ type: "message_end", message: acknowledged });
    }
    const native = record(message.message);
    if (typeof message.parent_tool_use_id !== "string") this.releaseErrorReplies();
    if (!native || !Array.isArray(native.content)) return;
    if (typeof message.parent_tool_use_id === "string") {
      this.appendSubagentToolFailures(message.parent_tool_use_id, native.content);
      return;
    }
    for (const blockValue of native.content) {
      const block = record(blockValue);
      if (block?.type !== "tool_result" || typeof block.tool_use_id !== "string") continue;
      if (this.subagents.has(block.tool_use_id)) {
        this.settleSubagentResult(block.tool_use_id, block);
        continue;
      }
      const content = typeof block.content === "string"
        ? [{ type: "text", text: block.content }]
        : Array.isArray(block.content)
          ? block.content
          : [{ type: "text", text: JSON.stringify(block.content ?? "") }];
      const toolName = this.toolNames.get(block.tool_use_id) ?? "Claude tool";
      const normalized = {
        role: "toolResult",
        toolCallId: block.tool_use_id,
        toolName,
        content,
        isError: block.is_error === true,
        timestamp: Date.now(),
      };
      this.messages.push(normalized);
      this.emit({
        type: "tool_execution_end",
        toolCallId: block.tool_use_id,
        toolName,
        result: { content },
        isError: block.is_error === true,
      });
    }
  }

  private usageNumber(value: unknown): number | null {
    return typeof value === "number" && Number.isFinite(value) && value >= 0
      ? value
      : null;
  }

  private readRequestUsage(usage: Record<string, unknown> | null, delta = false): void {
    const previous = delta ? this.contextInputUsage : undefined;
    const input = this.usageNumber(usage?.input_tokens) ?? previous?.input;
    if (input === undefined) return;
    this.contextInputUsage = {
      input,
      cacheRead: this.usageNumber(usage?.cache_read_input_tokens) ?? previous?.cacheRead ?? 0,
      cacheWrite: this.usageNumber(usage?.cache_creation_input_tokens) ?? previous?.cacheWrite ?? 0,
      output: this.usageNumber(usage?.output_tokens) ?? previous?.output ?? 0,
    };
    const tokens = input + this.contextInputUsage.cacheRead + this.contextInputUsage.cacheWrite +
      this.contextInputUsage.output;
    // Synthetic/empty request events must not erase the compact boundary or
    // last valid reading. Explicit zero from a boundary/native query is valid.
    if (tokens > 0) {
      this.contextBoundarySeen = false;
      this.updateContextUsage(tokens);
    }
  }

  private updateContextUsage(tokens: number | null): void {
    this.contextRevision += 1;
    this.contextTokens = tokens;
    const contextWindow = this.reportedContextWindow;
    this.stats = {
      ...this.stats,
      contextUsage: contextWindow ? {
        tokens,
        contextWindow,
        percent: tokens === null ? null : (tokens / contextWindow) * 100,
      } : undefined,
    };
    this.emit({
      type: "usage_update",
      usage: { contextUsage: this.stats.contextUsage ?? null },
    });
  }

  private async refreshContextUsage(): Promise<void> {
    if (this.stopped || this.active || this.compacting || !this.contextQuerySupported) return;
    const query = this.sdkQuery;
    const revision = this.contextRevision;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      // Older CLIs may reject or never answer this control request. Keep open,
      // resume and model changes bounded; live request usage remains available.
      const usage = await Promise.race([
        query.getContextUsage(),
        new Promise<null>((resolve) => {
          timer = setTimeout(() => resolve(null), 5_000);
          timer.unref?.();
        }),
      ]);
      if (!usage && query === this.sdkQuery) this.contextQuerySupported = false;
      if (!usage || this.stopped || query !== this.sdkQuery ||
          revision !== this.contextRevision || this.active || this.compacting) return;
      const tokens = this.usageNumber(usage.totalTokens);
      const contextWindow = this.usageNumber(usage.maxTokens);
      if (tokens === null || !contextWindow) return;
      this.reportedContextWindow = contextWindow;
      this.reportedContextModel = typeof usage.model === "string" ? usage.model : undefined;
      this.updateContextUsage(tokens);
    } catch {
      // Retry on the next query lifecycle, not on every turn of an older CLI.
      if (query === this.sdkQuery) this.contextQuerySupported = false;
      // Preserve the last reading on unsupported control requests/transient errors.
    } finally {
      clearTimeout(timer);
    }
  }

  private normalizeModelId(id: string): string {
    return id.toLowerCase().replace(/\[1m\]/gu, "");
  }

  /**
   * Claude Code reports the model it resolved an alias to (opus becomes
   * claude-opus-...). Keep the selection when it is still that model;
   * otherwise use the listed model it belongs to, or the reported ID.
   */
  private catalogModelId(reported: string): string {
    const id = this.normalizeModelId(reported);
    if (this.selectedModel && this.modelIds(this.selectedModel).has(id)) {
      return this.selectedModel;
    }
    const listed =
      this.models.find((model) => this.normalizeModelId(model.id) === id) ??
      this.models.find((model) =>
        typeof model.metadata?.modelId === "string" &&
        this.normalizeModelId(model.metadata.modelId) === id);
    return listed?.id ?? reported;
  }

  private modelIds(selected: string | undefined): Set<string> {
    const model = this.models.find((candidate) => candidate.id === selected ||
      candidate.metadata?.modelId === selected);
    return new Set([selected, model?.id, model?.metadata?.modelId]
      .filter((id): id is string => typeof id === "string")
      .map((id) => this.normalizeModelId(id)));
  }

  private resultModelUsage(modelUsage: Record<string, unknown> | null): Record<string, unknown> | null {
    if (!modelUsage) return null;
    const exact = record(modelUsage[this.runtimeModel ?? this.selectedModel ?? ""]);
    if (exact) return exact;
    const ids = this.modelIds(this.selectedModel);
    if (this.runtimeModel) ids.add(this.normalizeModelId(this.runtimeModel));
    const matches = Object.entries(modelUsage).filter(([id, value]) => {
      const canonical = record(value)?.canonicalModel;
      return ids.has(this.normalizeModelId(id)) ||
        (typeof canonical === "string" && ids.has(this.normalizeModelId(canonical)));
    });
    return matches.length === 1 ? record(matches[0]![1]) : null;
  }

  private handleResult(message: SDKMessage & Record<string, unknown>): void {
    this.savePendingSessionName();
    const usage = record(message.usage);
    const modelUsage = record(message.modelUsage);
    // Result totals are cumulative. Only a final API iteration is a context
    // reading, and only use it when live parent usage/boundary data is absent.
    const hasRequestUsage = this.contextInputUsage &&
      Object.values(this.contextInputUsage).some((count) => count > 0);
    if (!hasRequestUsage && !this.contextBoundarySeen && Array.isArray(usage?.iterations)) {
      const last = usage.iterations.findLast((value) => record(value) !== null);
      this.readRequestUsage(record(last));
    }
    const selectedUsage = this.resultModelUsage(modelUsage);
    const contextWindow = this.usageNumber(selectedUsage?.contextWindow);
    if (contextWindow && contextWindow !== this.reportedContextWindow) {
      this.reportedContextWindow = contextWindow;
      this.reportedContextModel = this.runtimeModel ?? this.selectedModel;
      this.updateContextUsage(this.contextTokens);
    }
    const totals = modelUsage
      ? Object.values(modelUsage).reduce<{
          input: number;
          output: number;
          cacheRead: number;
          cacheWrite: number;
        }>(
          (current, candidate) => {
            const value = record(candidate);
            current.input += Number(value?.inputTokens ?? 0);
            current.output += Number(value?.outputTokens ?? 0);
            current.cacheRead += Number(value?.cacheReadInputTokens ?? 0);
            current.cacheWrite += Number(value?.cacheCreationInputTokens ?? 0);
            return current;
          },
          { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        )
      : {
          input: Number(usage?.input_tokens ?? 0),
          output: Number(usage?.output_tokens ?? 0),
          cacheRead: Number(usage?.cache_read_input_tokens ?? 0),
          cacheWrite: Number(usage?.cache_creation_input_tokens ?? 0),
        };
    this.stats = {
      ...this.stats,
      tokens: {
        ...totals,
        total: totals.input + totals.output + totals.cacheRead + totals.cacheWrite,
      },
      cost: typeof message.total_cost_usd === "number" ? message.total_cost_usd : 0,
    };
    this.emit({ type: "usage_update", usage: { tokens: this.stats.tokens, cost: this.stats.cost } });
    const resultText =
      typeof message.result === "string" ? message.result.trim() : "";
    // Claude Code reports a turn that stopped on an API error (a usage limit,
    // an overloaded or rejected request) as `success` with `is_error`, with
    // the error text in `result`.
    if (message.subtype === "success" && message.is_error === true) {
      const withheld = this.withheldErrorReplies.splice(0);
      this.failTurn(
        resultText ||
          withheld.map(assistantProjectionText).join("\n").trim() ||
          "Claude Code turn failed.",
        withheld.at(-1)?.id,
      );
      this.finishTurn();
      void this.refreshContextUsage();
      return;
    }
    this.releaseErrorReplies();
    if (message.is_error === true) {
      const errors = Array.isArray(message.errors)
        ? message.errors.filter((value): value is string => typeof value === "string")
        : [];
      // The result is the turn's own outcome, reported like a failed prompt.
      this.emit({
        type: "rpc_error",
        command: "prompt",
        error: errors.join("\n") || String(message.result ?? "Claude Code turn failed."),
      });
    }
    // CLI-only commands can return their output without an assistant message.
    // Gate on zero model output and text already shown during this turn so
    // gateways reporting zero tokens do not duplicate a streamed response.
    if (
      message.subtype === "success" &&
      usage?.output_tokens === 0 &&
      !this.activeTurnHasAssistantText &&
      resultText
    ) {
      const projection = this.ensureAssistant(
        typeof message.uuid === "string" ? message.uuid : randomUUID(),
      );
      projection.content = [{ type: "text", text: resultText }];
      this.publishAssistant(projection, "message_end");
    }
    this.finishTurn();
    void this.refreshContextUsage();
  }

  private ensureAssistant(id: string): AssistantProjection {
    const current = this.assistantMessages.get(id);
    if (current) return current;
    const projection: AssistantProjection = {
      role: "assistant",
      id,
      content: [],
      timestamp: Date.now(),
    };
    this.assistantMessages.set(id, projection);
    this.messages.push(projection);
    this.emit({ type: "message_start", message: projection });
    return projection;
  }

  private publishAssistant(
    projection: AssistantProjection,
    type: "message_update" | "message_end",
  ): void {
    if (
      projection.content.some(
        (part) =>
          part.type === "text" &&
          typeof part.text === "string" &&
          part.text.trim(),
      )
    ) {
      this.activeTurnHasAssistantText = true;
    }
    this.emit({ type, message: { ...projection, content: [...projection.content] } });
  }

  /** A turn moved past its API error, so the reply is part of the transcript. */
  private releaseErrorReplies(): void {
    for (const reply of this.withheldErrorReplies.splice(0)) {
      this.assistantMessages.set(reply.id, reply);
      this.messages.push(reply);
      this.emit({ type: "message_start", message: reply });
      this.publishAssistant(reply, "message_end");
    }
  }

  /**
   * Ends the transcript with the turn's error. It is the turn's last reply, so
   * the turn is recorded as failed with this error.
   */
  private failTurn(error: string, id: string = randomUUID()): void {
    this.closeStreamMessage();
    const failed: AssistantProjection = {
      role: "assistant",
      id,
      content: [],
      timestamp: Date.now(),
      stopReason: "error",
      errorMessage: error,
    };
    this.messages.push(failed);
    this.emit({ type: "message_end", message: failed });
  }

  private closeStreamMessage(): void {
    if (!this.currentStreamMessageId) return;
    const projection = this.assistantMessages.get(this.currentStreamMessageId);
    if (projection) this.publishAssistant(projection, "message_end");
    this.currentStreamMessageId = undefined;
  }

  private finishTurn(): void {
    this.closeStreamMessage();
    this.withheldErrorReplies = [];
    this.activeTurnHasAssistantText = false;
    // A compaction reports its outcome before the turn's result.
    this.settleCompactionDivider({ status: "interrupted" });
    if (!this.active) return;
    this.endActivity();
    this.emit({ type: "turn_end" });
  }

  private openCompactionDivider(trigger?: "auto" | "manual"): void {
    if (this.compactionDivider) return;
    this.compactionDivider = {
      id: `compaction:${randomUUID()}`,
      role: "compactionSummary",
      timestamp: Date.now(),
      status: "running",
      ...(trigger ? { trigger } : {}),
    };
    this.publishCompactionDivider(this.compactionDivider);
  }

  private settleCompactionDivider(
    outcome: Pick<CompactionDivider, "status"> &
      Partial<Pick<CompactionDivider, "trigger" | "tokensBefore">>,
  ): void {
    if (!this.compactionDivider) return;
    const divider = { ...this.compactionDivider, ...outcome };
    this.compactionDivider = undefined;
    this.publishCompactionDivider(divider);
  }

  private publishCompactionDivider(divider: CompactionDivider): void {
    const index = this.messages.findIndex((value) => record(value)?.id === divider.id);
    if (index >= 0) this.messages[index] = divider;
    else this.messages.push(divider);
    this.emit({ type: "message_end", message: divider });
  }

  private startTurn(): void {
    if (this.active) return;
    this.contextInputUsage = undefined;
    this.contextRevision += 1;
    this.contextBoundarySeen = false;
    this.active = true;
    this.emit({ type: "turn_start" });
  }

  private endActivity(): void {
    this.active = false;
    for (const notify of [...this.turnEndWaiters]) notify();
  }

  private waitForTurnEnd(timeoutMs: number): Promise<boolean> {
    if (!this.active) return Promise.resolve(true);
    return new Promise((resolve) => {
      const finish = (ended: boolean) => {
        clearTimeout(timer);
        this.turnEndWaiters.delete(onEnd);
        resolve(ended);
      };
      const onEnd = () => finish(true);
      const timer = setTimeout(() => finish(false), timeoutMs);
      this.turnEndWaiters.add(onEnd);
    });
  }

  private resetActivity(): void {
    this.endActivity();
    this.backgroundTasks.clear();
    // A restarted or exited CLI takes its tasks with it.
    this.stopRunningSubagents();
    this.compacting = false;
    this.settleCompactionDivider({ status: "interrupted" });
    this.activeTurnHasAssistantText = false;
    this.withheldErrorReplies = [];
    this.currentStreamMessageId = undefined;
  }

  private emitConfig(): void {
    this.emit({
      type: "config_update",
      model: this.selectedModel ? { provider: "claude", id: this.selectedModel } : null,
      thinkingLevel: this.thinkingOptionId ?? "high",
      modeId: this.modeId,
      modes: this.modes,
    });
  }

  private cancelInteractions(error: Error): void {
    for (const [id, pending] of this.pendingInteractions) {
      pending.resolve({
        behavior: "deny",
        message: error.message,
        interrupt: true,
      });
      this.emit({ type: "interaction_resolved", id });
    }
    this.pendingInteractions.clear();
  }

  private captureStderr(data: string): void {
    this.recentStderr = `${this.recentStderr}${data}`.slice(-16_000);
  }

  private emit(event: AgentRuntimeEvent): void {
    for (const subscriber of this.subscribers) subscriber(event);
  }

  private withLifecycle<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.lifecycleTail.then(operation, operation);
    this.lifecycleTail = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }
}

export function startClaudeRuntime(
  target: HostTarget,
  launch: AgentSessionLaunch,
): ClaudeRuntimeClient {
  return new ClaudeRuntimeClient(target, launch);
}
