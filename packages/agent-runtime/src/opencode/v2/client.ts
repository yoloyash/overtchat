import {
  OpenCode,
  type AgentInfo,
  type CommandInfo,
  type ConfigGetOutput,
  type FormField,
  type FormInfo,
  type OpenCodeClient,
  type OpenCodeEvent,
  type PermissionRequest,
  type SessionInboxInfo,
  type SessionInfo,
  type SessionMessageInfo,
} from "@opencode/client";
import type {
  AgentInteractionValue,
  AgentModel,
  AgentMode,
  AgentSessionStats,
  AgentSlashCommand,
} from "@overtchat/agent-bridge";
import type {
  AgentRuntimeClient,
  AgentRuntimeEvent,
  AgentSubmissionOptions,
  ResolvedAgentImage,
} from "@overtchat/agent-runtime/providers/types";
import type { HostTarget } from "@overtchat/agent-runtime/runtime/process";
import { probeAgentWorkspace } from "@overtchat/agent-runtime/runtime/filesystem";
import {
  openCodeErrorText,
  parseOpenCodeCommands,
  parseOpenCodeModels,
  parseOpenCodeModes,
  parseOpenCodeStats,
  projectOpenCodeMessage,
  projectOpenCodeMessages,
  projectOpenCodeSegments,
  segmentsFromAssistantContent,
  openCodeSubmissionId,
  type OpenCodeSegment,
} from "@overtchat/agent-runtime/opencode/v2/protocol";
import {
  openCodeServerPool,
  type OpenCodeServerLease,
} from "@overtchat/agent-runtime/opencode/server";
import type { OpenCodeLaunch } from "@overtchat/agent-runtime/opencode/client";

type PendingInteraction =
  | { kind: "permission"; request: PermissionRequest }
  | { kind: "form"; form: FormInfo };

type LiveMessage = {
  segments: OpenCodeSegment[];
  textIndex: Map<number, number>;
  reasoningIndex: Map<number, number>;
  toolIndex: Map<string, number>;
  timestamp: number;
  hydrated?: boolean;
};

function modelRef(modelId: string | undefined): { providerID: string; id: string } | undefined {
  if (!modelId) return undefined;
  const separator = modelId.indexOf("/");
  if (separator <= 0 || separator === modelId.length - 1) {
    throw new Error("OpenCode model id must include its provider.");
  }
  return { providerID: modelId.slice(0, separator), id: modelId.slice(separator + 1) };
}

function inboxUserMessage(item: SessionInboxInfo): SessionMessageInfo | undefined {
  if (item.type !== "user" || !openCodeSubmissionId(item.payload.metadata)) return;
  return {
    id: item.id,
    type: "user",
    time: item.time,
    text: item.payload.text,
    metadata: item.payload.metadata,
  };
}

/**
 * A skill is attached to a prompt rather than run as a command. Its slash name
 * becomes a mention in the text, or the whole request when nothing follows it.
 */
function skillPrompt(id: string, rest: string | undefined) {
  const mention = `@${id}`;
  return rest?.trim()
    ? { text: `${mention} ${rest}`, skills: [{ id, mention: { start: 0, end: mention.length, text: mention } }] }
    : { text: `Use the ${id} skill.`, skills: [{ id }] };
}

function filesForPrompt(images: readonly ResolvedAgentImage[]) {
  return images.map((image) => ({
    uri: `data:${image.mediaType};base64,${image.data}`,
    name: image.filename,
  }));
}

function visibleFormFields(form: FormInfo) {
  return form.fields.filter((field): field is Exclude<FormField, { type: "external" }> =>
    field.type !== "external" && !field.hidden,
  );
}

function formFields(form: FormInfo) {
  return visibleFormFields(form).map((field) => {
    const options =
      field.type === "boolean"
        ? [
            { value: "true", label: "Yes" },
            { value: "false", label: "No" },
          ]
        : (field.type === "string" || field.type === "multiselect") && field.options
          ? field.options.map((option) => ({
              value: option.value,
              label: option.label,
              description: option.description,
            }))
          : [];
    return {
      id: field.key,
      label: field.title || field.key,
      description: field.description,
      type:
        field.type === "multiselect"
          ? ("multiselect" as const)
          : (field.type === "string" && options.length) || field.type === "boolean"
            ? ("select" as const)
            : ("text" as const),
      required: field.required ?? false,
      secret: false,
      allowOther:
        field.type === "string"
          ? (field.custom ?? true)
          : field.type === "multiselect"
            ? (field.custom ?? false)
            : true,
      options,
    };
  });
}

function formAnswerValue(field: FormField, raw: AgentInteractionValue): string | number | boolean | string[] {
  if (field.type === "multiselect") return Array.isArray(raw) ? raw : [String(raw)];
  if (field.type === "boolean") return raw === "true" || raw === true;
  if (field.type === "number" || field.type === "integer") {
    const value = Array.isArray(raw) ? raw[0] : raw;
    const number = Number(value);
    if (!Number.isFinite(number) || (field.type === "integer" && !Number.isInteger(number))) {
      throw new Error(`OpenCode needs a valid ${field.type} for ${field.title ?? field.key}.`);
    }
    return number;
  }
  const value = Array.isArray(raw) ? raw[0] : raw;
  return value === undefined ? "" : String(value);
}

const LIVE_EVENT_TYPES = [
  "session.execution.started",
  "session.execution.succeeded",
  "session.execution.failed",
  "session.execution.interrupted",
  "session.text.started",
  "session.text.delta",
  "session.text.ended",
  "session.reasoning.started",
  "session.reasoning.delta",
  "session.reasoning.ended",
  "session.tool.input.started",
  "session.tool.called",
  "session.tool.success",
  "session.tool.failed",
  "session.usage.updated",
  "session.step.ended",
  "session.step.failed",
  "session.inbox.enqueued",
  "session.inbox.delivered",
  "session.model.selected",
  "session.agent.selected",
  "session.renamed",
  "session.compaction.started",
  "session.compaction.ended",
  "session.compaction.failed",
  "permission.asked",
  "permission.replied",
  "form.created",
  "form.replied",
  "form.cancelled",
] as const;

type LiveEvent = Extract<OpenCodeEvent, { type: (typeof LIVE_EVENT_TYPES)[number] }>;

export class OpenCodeRuntimeClient implements AgentRuntimeClient {
  private readonly subscribers = new Set<(event: AgentRuntimeEvent) => void>();
  private readonly pendingInteractions = new Map<string, PendingInteraction>();
  private readonly interactionReplies = new Set<string>();
  private readonly liveMessages = new Map<string, LiveMessage>();
  private readonly abortEvents = new AbortController();
  private readonly readyPromise: Promise<void>;
  private lease?: OpenCodeServerLease;
  private client?: OpenCodeClient;
  private session?: SessionInfo;
  private models: AgentModel[] = [];
  private modes: AgentMode[] = [];
  private commands: AgentSlashCommand[] = [];
  private selectedModel?: string;
  private thinkingOptionId?: string;
  private modeId?: string;
  private streaming = false;
  private awaitingExecution = false;
  private compacting = false;
  private contextUsage: AgentSessionStats["contextUsage"];
  private stopped = false;
  private stopPromise?: Promise<void>;
  private abortOnCloseStarted = false;
  private readonly submissions = new Map<string, Promise<unknown>>();
  private readonly acceptedSubmissions = new Set<string>();
  private readonly inboxUsers = new Set<string>();
  private eventStreamConnected = false;
  private readonly eventStreamWaiters = new Set<() => void>();

  constructor(
    private readonly target: HostTarget,
    private readonly launch: OpenCodeLaunch,
    lease?: OpenCodeServerLease,
  ) {
    this.selectedModel = launch.model;
    this.thinkingOptionId = launch.thinkingOptionId;
    this.modeId = launch.modeId;
    this.readyPromise = this.initialize(lease).catch(async (error) => {
      this.stopped = true;
      this.abortEvents.abort();
      const lease = this.lease;
      this.lease = undefined;
      await this.abortSessionOnClose();
      await lease?.release().catch(() => {});
      throw error;
    });
  }

  onEvent(subscriber: (event: AgentRuntimeEvent) => void): () => void {
    this.subscribers.add(subscriber);
    const pending = this.pendingInteractions.entries().next().value;
    if (pending) subscriber(this.interactionEvent(...pending));
    return () => this.subscribers.delete(subscriber);
  }

  async getState(): Promise<Record<string, unknown>> {
    await this.readyPromise;
    return {
      sessionId: this.session!.id,
      sessionFile: this.session!.id,
      sessionName: this.session!.title?.trim() || null,
      model: this.selectedModel ? { provider: "opencode", id: this.selectedModel } : null,
      thinkingLevel: this.thinkingOptionId ?? "default",
      modeId: this.modeId ?? null,
      modes: this.modes,
      isStreaming: this.streaming,
      isCompacting: this.compacting,
    };
  }

  async rewind(
    messageId: string,
    mode: import("@overtchat/agent-bridge").AgentRewindMode,
  ): Promise<void> {
    if (mode !== "both") throw new Error("OpenCode rewinds conversation and files together.");
    await this.readyPromise;
    const client = this.client!;
    const sessionID = this.session!.id;
    await client.session.revert.stage({ sessionID, messageID: messageId, files: true });
    try {
      await client.session.revert.commit({ sessionID });
    } catch (error) {
      const current = await client.session.get({ sessionID }).catch(() => undefined);
      if (!current) throw error;
      if (current.revert?.messageID === messageId) {
        await client.session.revert.clear({ sessionID });
        throw error;
      }
      const remaining = await this.fetchMessages(current);
      if (remaining.some((message) => message.id === messageId)) throw error;
    }
    this.session = await client.session.get({ sessionID });
    this.liveMessages.clear();
    this.contextUsage = undefined;
  }

  async getMessages(): Promise<{ messages: unknown[] }> {
    await this.readyPromise;
    const messages = await this.fetchSubmissionHistory(this.session!);
    return { messages: projectOpenCodeMessages(messages) };
  }

  async getAvailableModels(): Promise<AgentModel[]> {
    await this.readyPromise;
    return this.models;
  }

  async getSessionStats(): Promise<AgentSessionStats> {
    await this.readyPromise;
    const messages = await this.fetchMessages();
    const contextWindow = this.models.find((model) => model.id === this.selectedModel)?.contextWindow;
    return {
      ...parseOpenCodeStats(messages, contextWindow ?? undefined),
      ...(this.contextUsage ? { contextUsage: this.contextUsage } : {}),
      sessionFile: this.session!.id,
      sessionId: this.session!.id,
    };
  }

  async getCommands(): Promise<AgentSlashCommand[]> {
    await this.readyPromise;
    return this.commands;
  }

  prompt(
    message: string,
    images: readonly ResolvedAgentImage[] = [],
    options: AgentSubmissionOptions = {},
  ): Promise<unknown> {
    return this.submit(message, images, options, false);
  }

  steer(
    message: string,
    images: readonly ResolvedAgentImage[] = [],
    options: AgentSubmissionOptions = {},
  ): Promise<unknown> {
    return this.submit(message, images, options, true);
  }

  async abort(): Promise<unknown> {
    await this.readyPromise;
    const result = await this.client!.session.interrupt({ sessionID: this.session!.id });
    this.setStreaming(false);
    return result;
  }

  async setModel(modelId: string): Promise<unknown> {
    await this.readyPromise;
    const ref = modelRef(modelId);
    if (!this.models.some((model) => model.id === modelId)) {
      throw new Error(`OpenCode did not report model ${modelId}.`);
    }
    await this.client!.session.switchModel({ sessionID: this.session!.id, model: ref! });
    this.selectedModel = modelId;
    this.thinkingOptionId =
      this.models.find((model) => model.id === modelId)?.defaultThinkingOptionId ?? "default";
    this.emitConfig();
    return undefined;
  }

  async setThinkingLevel(level: string): Promise<unknown> {
    await this.readyPromise;
    const selected = this.models.find((model) => model.id === this.selectedModel);
    if (level !== "default" && !selected?.thinkingOptions?.some((option) => option.id === level)) {
      throw new Error(`OpenCode model ${this.selectedModel ?? "selection"} does not provide variant ${level}.`);
    }
    const ref = modelRef(this.selectedModel);
    if (ref) {
      await this.client!.session.switchModel({
        sessionID: this.session!.id,
        model: { ...ref, ...(level !== "default" ? { variant: level } : {}) },
      });
    }
    this.thinkingOptionId = level;
    this.emitConfig();
    return undefined;
  }

  async setMode(modeId: string): Promise<unknown> {
    await this.readyPromise;
    if (!this.modes.some((mode) => mode.id === modeId)) {
      throw new Error(`OpenCode did not report agent ${modeId}.`);
    }
    await this.client!.session.switchAgent({ sessionID: this.session!.id, agent: modeId });
    this.modeId = modeId;
    this.emitConfig();
    return undefined;
  }

  async compact(customInstructions?: string): Promise<unknown> {
    await this.readyPromise;
    if (customInstructions) {
      throw new Error("OpenCode does not accept custom compaction instructions.");
    }
    return this.client!.session.compact({ sessionID: this.session!.id });
  }

  setAutoCompaction(): Promise<unknown> {
    return Promise.reject(new Error("OpenCode manages context compaction automatically."));
  }

  async setSessionName(name: string): Promise<unknown> {
    await this.readyPromise;
    await this.client!.session.update({ sessionID: this.session!.id, title: name });
    this.session = { ...this.session!, title: name };
    this.emit({ type: "session_info_update", title: name });
    return this.session;
  }

  async respondToInteraction(
    id: string,
    response: {
      value?: string;
      values?: Record<string, AgentInteractionValue>;
      confirmed?: boolean;
      cancelled?: boolean;
    },
  ): Promise<void> {
    await this.readyPromise;
    const pending = this.pendingInteractions.get(id);
    if (!pending) throw new Error("This OpenCode request is no longer pending.");
    if (this.interactionReplies.has(id)) throw new Error("An answer is already being sent.");
    this.interactionReplies.add(id);
    const sessionID = this.session!.id;
    try {
      if (pending.kind === "permission") {
        const decision = response.cancelled
          ? "reject"
          : response.value === "Allow always"
            ? "always"
            : response.value === "Allow once" || response.confirmed
              ? "once"
              : "reject";
        await this.client!.permission.reply({
          sessionID,
          requestID: pending.request.id,
          decision,
        });
      } else if (response.cancelled) {
        await this.client!.session.form.cancel({
          sessionID,
          formID: pending.form.id,
        });
      } else {
        const fields = visibleFormFields(pending.form);
        const answer = Object.fromEntries(fields.flatMap((field) => {
          const value = response.values?.[field.key] ?? (fields.length === 1 ? response.value : undefined);
          return value === undefined ? [] : [[field.key, formAnswerValue(field, value)]];
        }));
        await this.client!.session.form.reply({
          sessionID,
          formID: pending.form.id,
          answer,
        });
      }
      this.resolveInteraction(id);
    } catch (error) {
      this.interactionReplies.delete(id);
      // A failed answer keeps its request open, unless OpenCode no longer has it.
      await this.dropStaleInteractions().catch(() => {});
      if (this.pendingInteractions.has(id)) throw error;
    } finally {
      this.interactionReplies.delete(id);
    }
  }

  /**
   * OpenCode drops a pending request without a reply event when the turn that
   * asked for it is interrupted. Left in place, it would stay the request on
   * show and hide the next one, so what is still pending is read back.
   */
  private async dropStaleInteractions(): Promise<void> {
    if (!this.pendingInteractions.size) return;
    const sessionID = this.session!.id;
    const signal = AbortSignal.any([this.abortEvents.signal, AbortSignal.timeout(10_000)]);
    const [forms, permissions] = await Promise.all([
      this.client!.session.form.list({ sessionID }, { signal }),
      this.client!.permission.list({ sessionID }, { signal }),
    ]);
    const live = new Set([
      ...permissions.map((request) => `opencode:permission:${request.id}`),
      ...forms.map((form) => `opencode:form:${form.id}`),
    ]);
    const previous = this.pendingInteractions.keys().next().value;
    for (const id of [...this.pendingInteractions.keys()]) {
      if (!live.has(id) && !this.interactionReplies.has(id)) this.pendingInteractions.delete(id);
    }
    this.publishInteractionChange(previous);
  }

  stop(): Promise<void> {
    if (this.stopPromise) return this.stopPromise;
    this.stopped = true;
    this.abortEvents.abort();
    this.stopPromise = this.close();
    return this.stopPromise;
  }

  private async close(): Promise<void> {
    try {
      await this.readyPromise.catch(() => {});
      await this.abortSessionOnClose();
    } finally {
      await this.lease?.release();
    }
  }

  private async abortSessionOnClose(): Promise<void> {
    if (this.abortOnCloseStarted || !this.client || !this.session) return;
    this.abortOnCloseStarted = true;
    const abort = new AbortController();
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        this.client.session.interrupt(
          { sessionID: this.session.id },
          { signal: abort.signal },
        ),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            abort.abort();
            reject(new Error("OpenCode session shutdown timed out."));
          }, 2_000);
        }),
      ]);
    } catch (error) {
      console.warn(`Unable to abort OpenCode session during shutdown: ${openCodeErrorText(error)}`);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private async initialize(lease?: OpenCodeServerLease): Promise<void> {
    this.lease = lease ?? await openCodeServerPool.acquire(this.target, this.launch.executable);
    this.client = OpenCode.make({
      baseUrl: this.lease.baseUrl,
      headers: this.lease.headers,
    });
    const location = { directory: (await probeAgentWorkspace(this.target, this.launch.cwd)).path };
    await waitForLocation(this.client, location, this.abortEvents.signal);
    const config = await this.client.config.get({ location });
    const resolvedConfig = resolveOpenCodeConfig(config);
    const [{ models, defaultModel }, agents, commands, skills, workspace] = await Promise.all([
      loadModelCatalog(this.client, location, resolvedConfig.model),
      this.client.agent.list({ location }),
      this.client.command.list({ location }),
      this.client.skill.list({ location }),
      this.client.location.get({ location }),
    ]);
    this.models = parseOpenCodeModels(models.data, defaultModel.data ?? undefined, resolvedConfig.model);
    this.modes = parseOpenCodeModes(agents.data as AgentInfo[]);
    this.commands = parseOpenCodeCommands(commands.data as CommandInfo[], skills.data);
    const requestedModel = this.selectedModel;
    if (!this.launch.resumeSessionId && requestedModel && !this.models.some((model) => model.id === requestedModel)) {
      throw new Error(`OpenCode did not report configured model ${requestedModel}.`);
    }
    const selectedModel = requestedModel ?? this.models.find((model) => model.isDefault)?.id ?? this.models[0]?.id;
    const selectedRef = modelRef(selectedModel);
    if (this.launch.resumeSessionId) {
      this.session = await this.client.session.get({ sessionID: this.launch.resumeSessionId });
      if (this.session.location.directory !== workspace.directory) {
        this.session = undefined;
        throw new Error("OpenCode session belongs to a different workspace.");
      }
    } else {
      this.session = await this.client.session.create({
        location,
        ...(this.modeId ? { agent: this.modeId } : {}),
        ...(selectedRef
          ? {
              model: {
                ...selectedRef,
                ...(this.thinkingOptionId && this.thinkingOptionId !== "default"
                  ? { variant: this.thinkingOptionId }
                  : {}),
              },
            }
          : {}),
      });
    }
    this.selectedModel = this.session.model
      ? `${this.session.model.providerID}/${this.session.model.id}`
      : selectedModel;
    this.thinkingOptionId = this.session.model?.variant ?? "default";
    this.modeId =
      this.session.agent ??
      resolvedConfig.defaultAgent ??
      this.modes.find((mode) => mode.id === "build")?.id ??
      this.modes[0]?.id;
    void this.lease.exit.then((error) => {
      if (!this.stopped) {
        this.abortEvents.abort();
        this.emit({ type: "process_exit", error: error.message });
      }
    });
    void this.runEventLoop();
    await this.awaitEventStreamReady();
  }

  private async submit(
    message: string,
    images: readonly ResolvedAgentImage[],
    options: AgentSubmissionOptions,
    steering: boolean,
  ): Promise<unknown> {
    await this.readyPromise;
    await this.awaitEventStreamReady();
    const submissionId = options.clientMessageId;
    if (submissionId && this.acceptedSubmissions.has(submissionId)) return;
    const existing = submissionId && this.submissions.get(submissionId);
    if (existing) return existing;
    const request = this.sendSubmission(message, images, submissionId, steering);
    if (submissionId) {
      this.submissions.set(submissionId, request);
      if (this.submissions.size > 256) {
        const oldest = this.submissions.keys().next().value;
        if (oldest) this.submissions.delete(oldest);
      }
    }
    return request;
  }

  private async sendSubmission(
    message: string,
    images: readonly ResolvedAgentImage[],
    submissionId: string | undefined,
    steering: boolean,
  ): Promise<unknown> {
    const sessionID = this.session!.id;
    const files = filesForPrompt(images);
    const command = /^\/([^\s]+)(?:\s+([\s\S]*))?$/u.exec(message.trim());
    const named = command ? this.commands.find((item) => item.name === command[1]) : undefined;
    if (!steering && !this.streaming) this.awaitingExecution = true;
    if (!steering && command && named && named.source !== "skill") {
      try {
        return await this.client!.session.command({ sessionID, name: command[1], text: command[2] ?? "", files, delivery: "queue" });
      } catch (error) {
        this.awaitingExecution = false;
        throw error;
      }
    }
    try {
      const item = await this.client!.session.prompt({
        sessionID,
        ...(command && named?.source === "skill" ? skillPrompt(named.name, command[2]) : { text: message }),
        files,
        ...(submissionId ? { metadata: { overtchatSubmissionId: submissionId } } : {}),
        delivery: steering ? "steer" : "queue",
      });
      const accepted = inboxUserMessage(item);
      if (accepted) this.emitProviderMessage(accepted);
      return item;
    } catch (error) {
      if (submissionId) {
        if (this.acceptedSubmissions.has(submissionId)) return;
        const messages = await this.fetchSubmissionHistory(this.session!).catch(() => []);
        const accepted = messages.find(
          (item) => item.type === "user" && openCodeSubmissionId(item.metadata) === submissionId,
        );
        if (accepted) {
          this.emitProviderMessage(accepted);
          return;
        }
      }
      if (!steering) this.awaitingExecution = false;
      throw error;
    }
  }

  private async fetchMessages(session = this.session!, signal = this.abortEvents.signal) {
    const sessionID = session.id;
    const all: SessionMessageInfo[] = [];
    let cursor: string | undefined;
    do {
      const page = await this.client!.message.list(
        cursor ? { sessionID, limit: 200, cursor } : { sessionID, limit: 200, order: "asc" },
        { signal },
      );
      all.push(...page.data);
      cursor = page.cursor.next ?? undefined;
    } while (cursor);
    const boundary = session.revert?.messageID;
    const index = boundary ? all.findIndex((message) => message.id === boundary) : -1;
    return index < 0 ? all : all.slice(0, index);
  }

  private async fetchSubmissionHistory(session: SessionInfo, signal = this.abortEvents.signal) {
    // Read the inbox first: a message delivered between reads is in history.
    const inbox = await this.client!.session.inbox.list({ sessionID: session.id }, { signal });
    const messages = await this.fetchMessages(session, signal);
    const ids = new Set(messages.map((message) => message.id));
    for (const item of inbox) {
      const message = inboxUserMessage(item);
      if (message && !ids.has(message.id)) messages.push(message);
    }
    return messages;
  }

  private liveMessage(messageId: string, timestamp: number): LiveMessage {
    let entry = this.liveMessages.get(messageId);
    if (!entry) {
      entry = { segments: [], textIndex: new Map(), reasoningIndex: new Map(), toolIndex: new Map(), timestamp };
      this.liveMessages.set(messageId, entry);
    }
    return entry;
  }

  private emitLiveMessage(messageId: string): void {
    const entry = this.liveMessages.get(messageId);
    if (!entry) return;
    const projected = projectOpenCodeSegments(messageId, "assistant", entry.timestamp, entry.segments);
    for (const item of projected) this.emit({ type: "message_update", message: item });
  }

  private async awaitEventStreamReady(): Promise<void> {
    const signal = this.abortEvents.signal;
    if (signal.aborted) throw new Error("OpenCode is stopped.");
    if (this.eventStreamConnected) return;
    await new Promise<void>((resolve, reject) => {
      const finish = (error?: Error) => {
        clearTimeout(timer);
        signal.removeEventListener("abort", aborted);
        this.eventStreamWaiters.delete(connected);
        if (error) reject(error);
        else resolve();
      };
      const connected = () => finish();
      const aborted = () => finish(new Error("OpenCode is stopped."));
      const timer = setTimeout(
        () => finish(new Error("OpenCode event stream is not connected; your message was not sent.")),
        15_000,
      );
      signal.addEventListener("abort", aborted, { once: true });
      this.eventStreamWaiters.add(connected);
    });
  }

  private async runEventLoop(): Promise<void> {
    const signal = this.abortEvents.signal;
    let failures = 0;
    let initial = true;
    while (!signal.aborted) {
      let connectedAt = 0;
      try {
        const stream = this.client!.event.subscribe({ types: LIVE_EVENT_TYPES, signal });
        for await (const event of stream) {
          if (signal.aborted) return;
          if (event.type === "server.connected") {
            // Events that arrive while this snapshot loads wait in the
            // subscription queue, so none fall between snapshot and stream.
            await this.reconcile(initial);
            if (signal.aborted) return;
            initial = false;
            connectedAt = Date.now();
            this.eventStreamConnected = true;
            for (const connected of this.eventStreamWaiters) connected();
          } else {
            const sessionID = event.type === "form.created" ? event.data.form.sessionID : event.data.sessionID;
            if (sessionID === this.session!.id) await this.handleEvent(event);
          }
        }
        if (!signal.aborted) throw new Error("OpenCode closed the event stream.");
      } catch (error) {
        if (signal.aborted) return;
        this.eventStreamConnected = false;
        if (connectedAt && Date.now() - connectedAt > 5_000) failures = 0;
        failures += 1;
        if (failures === 3) {
          this.emit({
            type: "rpc_error",
            command: "events",
            error: `OpenCode event stream is reconnecting: ${openCodeErrorText(error)}`,
          });
        }
        await this.waitForEventReconnect(Math.min(2_000, 100 * 2 ** Math.min(failures, 5)));
      }
    }
  }

  private waitForEventReconnect(delayMs: number): Promise<void> {
    if (this.abortEvents.signal.aborted) return Promise.resolve();
    return new Promise((resolve) => {
      const finish = () => {
        clearTimeout(timeout);
        this.abortEvents.signal.removeEventListener("abort", finish);
        resolve();
      };
      const timeout = setTimeout(finish, delayMs);
      timeout.unref();
      this.abortEvents.signal.addEventListener("abort", finish, { once: true });
    });
  }

  private async reconcile(initial: boolean): Promise<void> {
    const client = this.client!;
    const sessionID = this.session!.id;
    const signal = AbortSignal.any([this.abortEvents.signal, AbortSignal.timeout(10_000)]);
    const session = initial ? this.session! : await client.session.get({ sessionID }, { signal });
    const [messages, active, forms, permissions] = await Promise.all([
      this.fetchSubmissionHistory(session, signal),
      client.session.active({ signal }),
      client.session.form.list({ sessionID }, { signal }),
      client.permission.list({ sessionID }, { signal }),
    ]);
    if (this.stopped) return;
    const previousTitle = this.session?.title;
    this.session = session;
    if (session.title !== previousTitle) this.emit({ type: "session_info_update", title: session.title });
    if (!initial) {
      this.selectedModel = session.model ? `${session.model.providerID}/${session.model.id}` : this.selectedModel;
      this.thinkingOptionId = session.model?.variant ?? "default";
      this.modeId = session.agent ?? this.modeId;
      this.emitConfig();
    }
    this.liveMessages.clear();
    for (const message of messages) {
      if (message.type === "assistant" && message.time.completed === undefined) {
        const entry = this.liveMessage(message.id, message.time.created);
        entry.hydrated = true;
        entry.segments = segmentsFromAssistantContent(message);
        entry.segments.forEach((segment, index) => {
          if (segment.kind === "tool") entry.toolIndex.set(segment.id, index);
        });
      }
      if (!initial) this.emitProviderMessage(message);
      else if (message.type === "user") {
        const id = openCodeSubmissionId(message.metadata);
        if (id) this.acceptedSubmissions.add(id);
      }
    }
    const previous = this.pendingInteractions.keys().next().value;
    this.pendingInteractions.clear();
    for (const request of permissions) {
      if (request.sessionID === sessionID) {
        this.pendingInteractions.set(`opencode:permission:${request.id}`, { kind: "permission", request });
      }
    }
    for (const form of forms) {
      if (form.sessionID === sessionID) this.pendingInteractions.set(`opencode:form:${form.id}`, { kind: "form", form });
    }
    this.publishInteractionChange(previous);
    this.setStreaming(Boolean(active[sessionID]), session.outcome);
  }

  private emitProviderMessage(message: SessionMessageInfo): void {
    if (message.type === "user") {
      const id = openCodeSubmissionId(message.metadata);
      if (id) this.acceptedSubmissions.add(id);
    }
    for (const projected of projectOpenCodeMessage(message)) {
      this.emit({ type: "message_update", message: projected });
    }
  }

  private setStreaming(active: boolean, outcome?: SessionInfo["outcome"]): void {
    const awaiting = this.awaitingExecution;
    this.awaitingExecution = false;
    if (!active && this.compacting) {
      this.compacting = false;
      this.emit({ type: "compaction_end" });
    }
    if (this.streaming === active && (active || !awaiting)) return;
    this.streaming = active;
    if (active) this.emit({ type: "turn_start" });
    else this.emit({ type: "turn_end", status: outcome === "failed" ? "failed" : "completed" });
  }

  private async handleEvent({ type, data, created }: LiveEvent): Promise<void> {
    switch (type) {
      case "session.execution.started":
        this.setStreaming(true);
        break;
      case "session.execution.succeeded":
      case "session.execution.interrupted":
        await this.dropStaleInteractions().catch(() => {});
        this.setStreaming(false);
        break;
      case "session.execution.failed":
        await this.dropStaleInteractions().catch(() => {});
        this.emit({ type: "rpc_error", command: "prompt", error: openCodeErrorText(data.error) });
        this.setStreaming(false, "failed");
        break;
      case "session.model.selected":
        this.selectedModel = `${data.model.providerID}/${data.model.id}`;
        this.thinkingOptionId = data.model.variant ?? "default";
        this.emitConfig();
        break;
      case "session.agent.selected":
        this.modeId = data.agent;
        this.emitConfig();
        break;
      case "session.renamed":
        this.session = { ...this.session!, title: data.title };
        this.emit({ type: "session_info_update", title: data.title });
        break;
      case "session.usage.updated": {
        const { input, output, reasoning, cache } = data.tokens;
        this.emit({
          type: "usage_update",
          usage: {
            cost: data.cost,
            tokens: {
              input, output: output + reasoning, cacheRead: cache.read, cacheWrite: cache.write,
              total: input + output + reasoning + cache.read + cache.write,
            },
          },
        });
        break;
      }
      case "session.text.started":
      case "session.reasoning.started": {
        const kind = type === "session.text.started" ? "text" : "reasoning";
        this.updateText(kind, data.assistantMessageID, data.ordinal, created, "");
        break;
      }
      case "session.text.delta":
      case "session.reasoning.delta": {
        const kind = type === "session.text.delta" ? "text" : "reasoning";
        this.updateText(kind, data.assistantMessageID, data.ordinal, created, data.delta, true);
        break;
      }
      case "session.text.ended":
      case "session.reasoning.ended": {
        const kind = type === "session.text.ended" ? "text" : "reasoning";
        this.updateText(kind, data.assistantMessageID, data.ordinal, created, data.text);
        break;
      }
      case "session.tool.input.started": {
        const entry = this.liveMessage(data.assistantMessageID, created);
        if (entry.toolIndex.has(data.id)) break;
        entry.toolIndex.set(data.id, entry.segments.length);
        entry.segments.push({ kind: "tool", id: data.id, name: data.name, input: {}, state: { status: "running" } });
        break;
      }
      case "session.tool.called": {
        const segment = this.findTool(data.assistantMessageID, data.id);
        if (!segment || segment.state.status !== "running") break;
        segment.input = data.input;
        this.emit({
          type: "tool_execution_update",
          toolCallId: data.id,
          toolName: segment.name,
          partialResult: { content: [{ type: "text", text: JSON.stringify(data.input ?? {}) }] },
        });
        this.emitLiveMessage(data.assistantMessageID);
        break;
      }
      case "session.tool.success":
      case "session.tool.failed": {
        const { assistantMessageID, id } = data;
        const segment = this.findTool(assistantMessageID, id);
        if (!segment || segment.state.status !== "running") break;
        const isError = type === "session.tool.failed";
        const text = isError
          ? openCodeErrorText(data.error)
          : data.content.map((item) => (item.type === "text" ? item.text : item.uri)).filter(Boolean).join("\n");
        segment.state = isError ? { status: "error", error: text } : { status: "completed", content: text };
        this.emit({
          type: "tool_execution_end",
          toolCallId: id,
          toolName: segment.name,
          result: { content: [{ type: "text", text }] },
          isError,
        });
        this.emitLiveMessage(assistantMessageID);
        break;
      }
      case "session.step.ended":
      case "session.step.failed": {
        const message = await this.refreshMessage(data.assistantMessageID);
        if (message.type === "assistant" && message.time.completed !== undefined) this.liveMessages.delete(message.id);
        if (type === "session.step.ended" && message.type === "assistant") {
          const window = this.models.find((model) => model.id === `${message.model.providerID}/${message.model.id}`)?.contextWindow;
          const { input, output, reasoning, cache } = data.tokens;
          const tokens = input + output + reasoning + cache.read + cache.write;
          if (window && tokens) this.setContextUsage(tokens, window);
        }
        break;
      }
      case "session.inbox.enqueued":
        if (data.item.type === "user") {
          this.inboxUsers.add(data.inboxID);
          if (openCodeSubmissionId(data.item.payload.metadata)) {
            this.emitProviderMessage({
              type: "user", id: data.inboxID, time: { created }, text: data.item.payload.text, metadata: data.item.payload.metadata,
            });
          }
        }
        break;
      case "session.inbox.delivered":
        if (this.inboxUsers.delete(data.inboxID)) await this.refreshMessage(data.inboxID);
        break;
      case "session.compaction.started":
        if (!this.compacting) this.invalidateContextUsage();
        this.compacting = true;
        this.emit({ type: "compaction_start", reason: data.reason });
        break;
      case "session.compaction.ended":
      case "session.compaction.failed":
        this.compacting = false;
        this.emit({ type: "compaction_end" });
        break;
      case "permission.asked": {
        this.addInteraction(`opencode:permission:${data.id}`, { kind: "permission", request: data });
        break;
      }
      case "permission.replied":
        this.resolveInteraction(`opencode:permission:${data.requestID}`);
        break;
      case "form.created":
        this.addInteraction(`opencode:form:${data.form.id}`, { kind: "form", form: data.form });
        break;
      case "form.replied":
      case "form.cancelled":
        this.resolveInteraction(`opencode:form:${data.id}`);
        break;
    }
  }

  private updateText(
    kind: "text" | "reasoning", messageId: string, ordinal: number, timestamp: number, text: string, append = false,
  ): void {
    const entry = this.liveMessage(messageId, timestamp);
    // A materialized partial message has no SSE ordinals or delta offset.
    // The full step is fetched at completion instead of appending overlapping text.
    if (entry.hydrated) return;
    const indexes = kind === "text" ? entry.textIndex : entry.reasoningIndex;
    const index = indexes.get(ordinal);
    if (index === undefined) {
      if (append) return;
      indexes.set(ordinal, entry.segments.length);
      entry.segments.push({ kind, text });
    } else {
      const segment = entry.segments[index];
      if (segment.kind === kind) segment.text = append ? segment.text + text : text;
    }
    this.emitLiveMessage(messageId);
  }

  private findTool(messageId: string, toolId: string) {
    const entry = this.liveMessages.get(messageId);
    const index = entry?.toolIndex.get(toolId);
    const segment = index === undefined ? undefined : entry?.segments[index];
    return segment?.kind === "tool" ? segment : undefined;
  }

  private async refreshMessage(messageID: string) {
    const signal = AbortSignal.any([this.abortEvents.signal, AbortSignal.timeout(10_000)]);
    const message = await this.client!.session.message.get({ sessionID: this.session!.id, messageID }, { signal });
    if (!this.stopped) this.emitProviderMessage(message);
    return message;
  }

  private addInteraction(id: string, pending: PendingInteraction): void {
    const previous = this.pendingInteractions.keys().next().value;
    this.pendingInteractions.set(id, pending);
    this.publishInteractionChange(previous);
  }

  private resolveInteraction(id: string): void {
    const previous = this.pendingInteractions.keys().next().value;
    if (this.pendingInteractions.delete(id)) this.publishInteractionChange(previous);
  }

  private publishInteractionChange(previous?: string): void {
    const current = this.pendingInteractions.entries().next().value;
    if (current?.[0] === previous) return;
    if (previous) this.emit({ type: "interaction_resolved", id: previous });
    if (current) this.emit(this.interactionEvent(...current));
  }

  private interactionEvent(id: string, pending: PendingInteraction): AgentRuntimeEvent {
    if (pending.kind === "permission") {
      const { action, message, resources } = pending.request;
      return {
        type: "interaction_request",
        id,
        method: "select",
        title: `Allow ${action}?`,
        message: message || resources.join("\n") || "OpenCode needs permission to continue.",
        options: ["Allow once", "Allow always", "Deny"],
        approvalKind: "tool",
        toolName: action,
        // A shell request's resources are the commands it would run.
        ...(action === "shell" && resources.length
          ? { toolDetail: { type: "shell", command: resources.join("\n") } }
          : {}),
        approveValue: "Allow once",
        alwaysValue: "Allow always",
        denyValue: "Deny",
      };
    }
    const fields = formFields(pending.form);
    return {
      type: "interaction_request",
      id,
      method: "form",
      title: pending.form.title,
      message: fields.length === 1 ? (fields[0].description ?? pending.form.title) : "Answer the following to continue.",
      fields,
    };
  }

  private invalidateContextUsage(): void {
    const contextWindow =
      this.contextUsage?.contextWindow ?? this.models.find((model) => model.id === this.selectedModel)?.contextWindow;
    if (contextWindow) this.setContextUsage(null, contextWindow);
  }

  private setContextUsage(tokens: number | null, contextWindow: number): void {
    this.contextUsage = { tokens, contextWindow, percent: tokens === null ? null : (tokens / contextWindow) * 100 };
    this.emit({ type: "usage_update", usage: { contextUsage: this.contextUsage } });
  }

  private emitConfig(): void {
    this.emit({
      type: "config_update",
      model: this.selectedModel ? { provider: "opencode", id: this.selectedModel } : null,
      thinkingLevel: this.thinkingOptionId ?? "default",
      modeId: this.modeId ?? null,
      modes: this.modes,
    });
  }

  private emit(event: AgentRuntimeEvent): void {
    for (const subscriber of this.subscribers) subscriber(event);
  }
}

// A fresh server first reports only its built-in models and adds configured
// providers a moment later. A non-empty list is therefore not yet complete:
// wait until the configured model appears and the list has settled.
const MODEL_CATALOG_TIMEOUT_MS = 20_000;
const LOCATION_READY_TIMEOUT_MS = 30_000;

/**
 * A server reports ready before it has loaded a workspace. Until the
 * workspace's plugins register, its models, default model, agents and commands
 * come back empty or partial, so nothing is read from it before then.
 */
async function waitForLocation(
  client: OpenCodeClient,
  location: { directory: string } | undefined,
  signal?: AbortSignal,
): Promise<void> {
  const deadline = Date.now() + LOCATION_READY_TIMEOUT_MS;
  for (;;) {
    signal?.throwIfAborted();
    const plugins = await client.plugin.list(
      { location },
      { signal: AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(5_000)]) },
    ).catch((error: unknown) => {
      signal?.throwIfAborted();
      if (Date.now() >= deadline) throw error;
      return undefined;
    });
    if (plugins?.data.length) return;
    if (Date.now() >= deadline) {
      throw new Error(
        `OpenCode did not finish loading ${location?.directory ?? "its workspace"} within ${LOCATION_READY_TIMEOUT_MS / 1_000} seconds.`,
      );
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

const MODEL_CATALOG_POLL_MS = 250;
const MODEL_CATALOG_SETTLE_MS = 500;
const MODEL_CATALOG_PARTIAL_GRACE_MS = 3_000;

async function loadModelCatalog(
  client: OpenCodeClient,
  location: { directory: string } | undefined,
  configuredModel?: string,
) {
  const deadline = Date.now() + MODEL_CATALOG_TIMEOUT_MS;
  let firstNonEmptyAt: number | undefined;
  let lastSignature: string | undefined;
  let stableSince = 0;
  for (;;) {
    const [models, defaultModel] = await Promise.all([
      client.model.list({ location }),
      client.model.default({ location }),
    ]);
    const ids = models.data.map((model) => `${model.providerID}/${model.modelID || model.id}`);
    const now = Date.now();
    if (ids.length > 0) firstNonEmptyAt ??= now;
    const signature = JSON.stringify([
      [...ids].sort(),
      defaultModel.data ? `${defaultModel.data.providerID}/${defaultModel.data.id}` : null,
    ]);
    if (signature !== lastSignature) {
      lastSignature = signature;
      stableSince = now;
    }
    const settled = ids.length > 0 && now - stableSince >= MODEL_CATALOG_SETTLE_MS;
    const configuredLoaded = !configuredModel || ids.includes(configuredModel);
    const partialGraceExpired =
      firstNonEmptyAt !== undefined &&
      now - firstNonEmptyAt >= MODEL_CATALOG_PARTIAL_GRACE_MS;
    if ((settled && configuredLoaded) || partialGraceExpired || now >= deadline) {
      return { models, defaultModel };
    }
    await new Promise((resolve) => setTimeout(resolve, MODEL_CATALOG_POLL_MS));
  }
}

function resolveOpenCodeConfig(entries: ConfigGetOutput): { model?: string; defaultAgent?: string } {
  let model: string | undefined;
  let defaultAgent: string | undefined;
  for (const entry of entries) {
    if (entry.type !== "document") continue;
    const configuredModel = entry.info.model;
    if (typeof configuredModel === "string") model = configuredModel;
    else if (configuredModel) model = `${configuredModel.providerID}/${configuredModel.model}`;
    if (entry.info.default_agent) defaultAgent = entry.info.default_agent;
  }
  return { model, defaultAgent };
}

export async function fetchOpenCodeCatalog(
  target: HostTarget,
  executable: string,
  cwd?: string,
  lease?: OpenCodeServerLease,
): Promise<{ models: AgentModel[]; modes: AgentMode[]; defaultModeId: string | null }> {
  lease ??= await openCodeServerPool.acquire(target, executable);
  try {
    const client = OpenCode.make({ baseUrl: lease.baseUrl, headers: lease.headers });
    const location = cwd ? { directory: (await probeAgentWorkspace(target, cwd)).path } : undefined;
    await waitForLocation(client, location);
    const config = await client.config.get({ location });
    const resolvedConfig = resolveOpenCodeConfig(config);
    const [{ models, defaultModel }, agents] = await Promise.all([
      loadModelCatalog(client, location, resolvedConfig.model),
      client.agent.list({ location }),
    ]);
    const modes = parseOpenCodeModes(agents.data as AgentInfo[]);
    return {
      models: parseOpenCodeModels(models.data, defaultModel.data ?? undefined, resolvedConfig.model),
      modes,
      defaultModeId:
        (resolvedConfig.defaultAgent && modes.some((mode) => mode.id === resolvedConfig.defaultAgent)
          ? resolvedConfig.defaultAgent
          : modes.find((mode) => mode.id === "build")?.id) ??
        modes[0]?.id ??
        null,
    };
  } finally {
    await lease.release();
  }
}

/**
 * Root sessions started in exactly this folder.
 */
export async function listOpenCodeSessions(
  target: HostTarget,
  executable: string,
  cwd: string,
  lease?: OpenCodeServerLease,
): Promise<SessionInfo[]> {
  lease ??= await openCodeServerPool.acquire(target, executable);
  try {
    const client = OpenCode.make({ baseUrl: lease.baseUrl, headers: lease.headers });
    const directory = (await probeAgentWorkspace(target, cwd)).path;
    const location = await client.location.get({ location: { directory } });
    const sessions = [];
    let cursor: string | undefined;
    do {
      const page = await client.session.list({
        directory: location.directory,
        parentID: null,
        limit: 200,
        cursor,
      });
      sessions.push(...page.data);
      cursor = page.cursor.next ?? undefined;
    } while (cursor);
    return sessions.filter((session) => session.location.directory === location.directory);
  } finally {
    await lease.release();
  }
}

export async function deleteOpenCodeSession(
  target: HostTarget,
  executable: string,
  cwd: string,
  sessionId: string,
  lease?: OpenCodeServerLease,
): Promise<void> {
  lease ??= await openCodeServerPool.acquire(target, executable);
  try {
    const client = OpenCode.make({ baseUrl: lease.baseUrl, headers: lease.headers });
    const directory = (await probeAgentWorkspace(target, cwd)).path;
    const location = await client.location.get({ location: { directory } });
    const session = await client.session.get({ sessionID: sessionId });
    if (session.location.directory !== location.directory) {
      throw new Error("OpenCode session belongs to a different workspace.");
    }
    await client.session.remove({ sessionID: sessionId });
  } finally {
    await lease.release();
  }
}
