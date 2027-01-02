import type { AgentInteractionValue, AgentModel, AgentSlashCommand, AgentSessionStats } from "@overtchat/agent-bridge";
import type { AgentSubmissionOptions, ResolvedAgentImage } from "@overtchat/agent-runtime/providers/types";
import { OMP_MODES, ompApprovalMode } from "@overtchat/agent-runtime/omp/config";
import {
  mapOmpUiRequest,
  parseOmpCommands,
  parseOmpModels,
  parseOmpStats,
} from "@overtchat/agent-runtime/omp/protocol";
import {
  JsonlRpcCommandError,
  JsonlRpcTransport,
} from "@overtchat/agent-runtime/runtime/jsonl-rpc";
import { type AgentProcess, type HostTarget, spawnOnHost } from "@overtchat/agent-runtime/runtime/process";
import { SubmissionEchoTracker } from "@overtchat/agent-runtime/runtime/submission-echo";
import { PiAssistantMessages } from "@overtchat/agent-runtime/pi/assistant-messages";
import { PiCompaction } from "@overtchat/agent-runtime/pi/compaction";
import { randomUUID } from "node:crypto";
import { normalizeTodoEvent, normalizeTodoMessage, recordOf } from "../pi/todo-messages";
import { type OmpAskForm, parseOmpAskForm } from "./ask-form";
import { OmpTurnTasks, parseOmpTodoPhases, parseOmpTodos, taskListOf } from "./todos";

const READY_TIMEOUT_MS = 30_000;
const MAX_FRAME_BYTES = 64 * 1024 * 1024;
const DIALOG_METHODS: ReadonlySet<unknown> = new Set(["select", "confirm", "input", "editor", "form"]);

export type OmpLaunch = {
  executable: string;
  cwd?: string;
  env?: Record<string, string>;
  sessionPath?: string;
  noSession?: boolean;
  model?: string;
  thinkingOptionId?: string;
  modeId?: string;
  extraArgs?: string[];
};

function identifyOmpMessage(message: unknown): unknown {
  if (!message || typeof message !== "object") return message;
  const id = Reflect.get(message, "entryId");
  return typeof id === "string" ? { ...message, id } : message;
}

type OmpEvent = { type: string; [key: string]: unknown };

export class OmpClient {
  private readonly transport: JsonlRpcTransport;
  private readonly subscribers = new Set<(event: OmpEvent) => void>();
  private readonly submissionEchoes = new SubmissionEchoTracker();
  /** Ask forms awaiting an answer, by request id. */
  private readonly askForms = new Map<string, OmpAskForm>();
  private readonly assistantMessages = new PiAssistantMessages();
  private readonly compaction = new PiCompaction((event) => this.emit(event));
  private readonly ready: Promise<void>;
  private resolveReady: () => void = () => {};
  private rejectReady: (error: Error) => void = () => {};
  private readySettled = false;
  private readyTimer: NodeJS.Timeout | undefined;
  private protocolVersion = 1;
  private historyGeneration = 0;
  private todoRevision = 0;
  private todoItems: string | undefined;
  private turnTasks = new OmpTurnTasks();
  private chunk: { id: string; count: number; byteLength: number; parts: Buffer[] } | undefined;

  // Oh My Pi reports no thinking level while its model does not reason, and
  // does not restore one on the next model that does. The session keeps the
  // last level it had, starting with the one it was launched with.
  private thinkingLevel: string | undefined;

  constructor(process: AgentProcess, private readonly modeId: string, thinkingLevel?: string) {
    this.thinkingLevel = thinkingLevel;
    this.transport = new JsonlRpcTransport(process, "Oh My Pi");
    this.ready = new Promise<void>((resolve, reject) => {
      this.resolveReady = resolve;
      this.rejectReady = reject;
      this.readyTimer = setTimeout(
        () => this.failReady(new Error("Timed out waiting for Oh My Pi RPC startup.")),
        READY_TIMEOUT_MS,
      );
      this.readyTimer.unref();
    });
    void this.ready.catch(() => {});
    this.transport.onRecord((record) => this.handleRecord(record));
  }

  onEvent(subscriber: (event: OmpEvent) => void): () => void {
    this.subscribers.add(subscriber);
    return () => this.subscribers.delete(subscriber);
  }

  private request<T = unknown>(command: OmpEvent, timeoutMs?: number): Promise<T> {
    return this.ready.then(() => this.transport.request(command, timeoutMs));
  }

  async getState(timeoutMs?: number): Promise<Record<string, unknown>> {
    const generation = this.historyGeneration;
    const revision = ++this.todoRevision;
    const state = await this.request<Record<string, unknown>>({ type: "get_state" }, timeoutMs);
    // Reuse the runtime's state refresh (including turn settlement) for task
    // reconciliation. The first read seeds comparison state without replaying
    // a durable transcript; subsequent changes also capture code-mode clears.
    if (generation === this.historyGeneration && revision === this.todoRevision) {
      const tasks = parseOmpTodoPhases(state.todoPhases, `omp:tasks:${randomUUID()}`);
      if (tasks) {
        const items = JSON.stringify(tasks.items);
        const changed = this.todoItems !== undefined && items !== this.todoItems;
        this.todoItems = items;
        if (changed) this.emit({ type: "message_end", message: this.turnTasks.refresh(tasks) });
      }
    }
    const model = state.model;
    const nativeProvider = model && typeof model === "object" ? Reflect.get(model, "provider") : undefined;
    const nativeModelId = model && typeof model === "object" ? Reflect.get(model, "id") : undefined;
    if (typeof state.thinkingLevel === "string") this.thinkingLevel = state.thinkingLevel;
    return {
      ...state,
      ...(this.thinkingLevel ? { thinkingLevel: this.thinkingLevel } : {}),
      ...(typeof nativeProvider === "string" && typeof nativeModelId === "string"
        ? { model: { provider: "omp", id: `${nativeProvider}/${nativeModelId}` } }
        : {}),
      modes: OMP_MODES,
      modeId: this.modeId,
    };
  }

  async getAvailableModels(timeoutMs?: number): Promise<AgentModel[]> {
    return parseOmpModels(await this.request({ type: "get_available_models" }, timeoutMs));
  }

  async getSessionStats(): Promise<AgentSessionStats> {
    return parseOmpStats(await this.request({ type: "get_session_stats" }));
  }

  async getCommands(): Promise<AgentSlashCommand[]> {
    return parseOmpCommands(await this.request({ type: "get_available_commands" }));
  }

  async getMessages(): Promise<{ messages: unknown[] }> {
    await this.ready;
    if (this.protocolVersion === 2) {
      try {
        const messages: unknown[] = [];
        const seen = new Set<string>();
        let cursor: string | undefined;
        let total: number | undefined;
        do {
          const page = await this.request<{ messages: unknown[]; totalMessages: number; nextCursor?: string }>({
            type: "get_messages_page",
            ...(cursor ? { cursor } : {}),
            limit: 256,
          });
          if (!Array.isArray(page.messages) || !Number.isSafeInteger(page.totalMessages) || page.totalMessages < 0 || (total !== undefined && total !== page.totalMessages)) {
            throw new Error("Oh My Pi returned inconsistent message pagination.");
          }
          total = page.totalMessages;
          messages.push(...page.messages);
          cursor = typeof page.nextCursor === "string" ? page.nextCursor : undefined;
          if (cursor && seen.has(cursor)) throw new Error("Oh My Pi repeated a message-page cursor.");
          if (cursor) seen.add(cursor);
        } while (cursor);
        if (messages.length !== total) throw new Error("Oh My Pi returned an incomplete message history.");
        return this.importMessages(messages);
      } catch (error) {
        if (!(error instanceof JsonlRpcCommandError) || !["session_busy", "stale_cursor"].includes(error.code ?? "")) throw error;
      }
    }
    const history = await this.request<{ messages: unknown[] }>({ type: "get_messages" });
    return this.importMessages(history.messages);
  }

  private async importMessages(messages: unknown[]): Promise<{ messages: unknown[] }> {
    const history = await this.identifyMessages(messages.map((message) => normalizeTodoMessage(message, parseOmpTodos)));
    const state = await this.request<Record<string, unknown>>({ type: "get_state" });
    // Native current state also survives compaction and code-mode todo calls
    // whose enclosing tool result is not named "todo".
    const tasks = parseOmpTodoPhases(recordOf(state)?.todoPhases, "omp:tasks:state");
    // Replay live presentation: one task card per turn, at its newest snapshot.
    const turnTasks = new OmpTurnTasks();
    const imported: unknown[] = [];
    let carrier = -1;
    let previous: string | undefined;
    for (const native of history.messages) {
      if (recordOf(native)?.role === "user") {
        turnTasks.startTurn();
        carrier = -1;
      }
      const { superseded, message } = turnTasks.add(native);
      if (superseded) imported[carrier] = superseded;
      imported.push(message);
      const part = taskListOf(message);
      if (part) {
        carrier = imported.length - 1;
        previous = JSON.stringify(part.items);
      }
    }
    if (tasks) {
      this.todoItems = JSON.stringify(tasks.items);
      if (this.todoItems !== previous && (previous !== undefined || tasks.items.length)) {
        const message = turnTasks.refresh(tasks);
        if (carrier >= 0) imported[carrier] = message;
        else imported.push(message);
      }
    }
    this.turnTasks = turnTasks;
    return { messages: imported };
  }

  private async identifyMessages(
    messages: unknown[],
  ): Promise<{ messages: unknown[] }> {
    const branch = await this.request<{
      messages: Array<{ entryId: string; text: string }>;
    }>({ type: "get_branch_messages" }).catch(() => null);
    const users = messages.filter(
      (message) =>
        message &&
        typeof message === "object" &&
        Reflect.get(message, "role") === "user",
    );
    const entries = branch?.messages?.slice(-users.length);
    let userIndex = 0;
    return {
      messages: this.assistantMessages.reconcileHistory(messages.map((message) => {
        const normalized = identifyOmpMessage(message);
        if (
          !normalized ||
          typeof normalized !== "object" ||
          Reflect.get(normalized, "role") !== "user"
        )
          return normalized;
        const entry = entries?.[userIndex++];
        const content = Reflect.get(normalized, "content");
        const text =
          typeof content === "string"
            ? content
            : Array.isArray(content)
              ? content
                  .filter((part) => part?.type === "text")
                  .map((part) => part.text)
                  .join("\n")
              : "";
        return entry && entry.text === text
          ? { ...normalized, id: entry.entryId }
          : normalized;
      })),
    };
  }

  async rewind(
    messageId: string,
    mode: import("@overtchat/agent-bridge").AgentRewindMode,
  ): Promise<void> {
    if (mode !== "conversation")
      throw new Error("Oh My Pi supports conversation rewind only.");
    this.historyGeneration += 1;
    const result = await this.request<{ cancelled?: boolean }>({
      type: "branch",
      entryId: messageId,
    });
    if (result.cancelled) throw new Error("Oh My Pi rewind was cancelled.");
    this.submissionEchoes.clear();
    this.assistantMessages.clear();
    this.todoItems = undefined;
    this.turnTasks.startTurn();
  }

  prompt(
    message: string,
    images: readonly ResolvedAgentImage[] = [],
    options: AgentSubmissionOptions = {},
  ): Promise<unknown> {
    const cancelEcho = this.submissionEchoes.track(options.clientMessageId);
    return this.request({
      type: "prompt",
      message,
      // A background job can wake the agent as a prompt is sent; steer into
      // that turn instead of failing.
      streamingBehavior: "steer",
      ...(images.length
        ? {
            images: images.map((image) => ({
              type: "image" as const,
              data: image.data,
              mimeType: image.mediaType,
            })),
          }
        : {}),
    }).catch((error) => {
      cancelEcho();
      throw error;
    });
  }

  steer(
    message: string,
    images: readonly ResolvedAgentImage[] = [],
    options: AgentSubmissionOptions = {},
  ): Promise<unknown> {
    const cancelEcho = this.submissionEchoes.track(options.clientMessageId);
    return this.request({
      type: "steer",
      message,
      ...(images.length
        ? {
            images: images.map((image) => ({
              type: "image" as const,
              data: image.data,
              mimeType: image.mediaType,
            })),
          }
        : {}),
    }).catch((error) => {
      cancelEcho();
      throw error;
    });
  }

  abort(): Promise<unknown> {
    return this.compaction.abort(() => this.request({ type: "abort" })).then((result) => {
      this.submissionEchoes.clear();
      this.assistantMessages.clear();
      return result;
    });
  }

  setModel(modelId: string): Promise<unknown> {
    const separator = modelId.indexOf("/");
    if (separator <= 0 || separator === modelId.length - 1) throw new Error("Oh My Pi model id must include its provider.");
    return this.request({ type: "set_model", provider: modelId.slice(0, separator), modelId: modelId.slice(separator + 1) });
  }

  async setThinkingLevel(level: string): Promise<unknown> {
    const result = await this.request({ type: "set_thinking_level", level });
    this.thinkingLevel = level;
    return result;
  }

  setMode(modeId: string): Promise<unknown> {
    ompApprovalMode(modeId);
    return Promise.resolve({ type: "warning", message: "Start a new OMP session to change approval mode" });
  }

  compact(customInstructions?: string): Promise<unknown> {
    return this.compaction.manual(() => this.request({ type: "compact", ...(customInstructions ? { customInstructions } : {}) }, 0x7fffffff));
  }

  setAutoCompaction(enabled: boolean): Promise<unknown> { return this.request({ type: "set_auto_compaction", enabled }); }
  setSessionName(name: string): Promise<unknown> { return this.request({ type: "set_session_name", name }); }

  respondToInteraction(
    id: string,
    response: { value?: string; values?: Record<string, AgentInteractionValue>; confirmed?: boolean; cancelled?: boolean },
  ): void {
    const form = this.askForms.get(id);
    if (!form) {
      this.transport.send({ type: "extension_ui_response", id, ...response });
      return;
    }
    this.askForms.delete(id);
    this.transport.send({
      type: "extension_ui_response",
      id,
      ...(response.cancelled || !response.values ? { cancelled: true } : { data: form.data(response.values) }),
    });
  }

  async stop(): Promise<void> {
    this.historyGeneration += 1;
    this.submissionEchoes.clear();
    this.assistantMessages.clear();
    this.askForms.clear();
    this.failReady(new Error("The Oh My Pi RPC process was stopped."));
    await this.transport.stop();
  }

  private handleRecord(record: Record<string, unknown>): void {
    if (record.type === "rpc_chunk") { this.handleChunk(record); return; }
    if (this.chunk) { this.transport.fail("Oh My Pi RPC interrupted a chunked response."); return; }
    if (record.type === "ready") { this.handleReady(record); return; }
    // An extension's session_start handler can ask a question. Oh My Pi answers
    // no commands until that handler returns, and no session exists yet to show
    // the question in, so cancel it instead of letting startup time out.
    if (
      !this.readySettled &&
      record.type === "extension_ui_request" &&
      typeof record.id === "string" &&
      DIALOG_METHODS.has(record.method)
    ) {
      this.respondToInteraction(record.id, { cancelled: true });
      return;
    }
    if (record.type === "extension_ui_request" && typeof record.id === "string") {
      if (record.method === "form") {
        // The ask tool waits for a reply, so a form with nothing in it is cancelled.
        if (typeof record.html !== "string" || !record.html.trim()) {
          this.respondToInteraction(record.id, { cancelled: true });
          return;
        }
        const form = parseOmpAskForm(record.html);
        this.askForms.set(record.id, form);
        const { html: _html, ...request } = record;
        record = { ...request, title: form.title, message: form.message, fields: form.fields };
      } else if (record.method === "cancel" && typeof record.targetId === "string") {
        this.askForms.delete(record.targetId);
      }
    }
    if (record.type === "process_exit") {
      this.failReady(new Error(typeof record.error === "string" ? record.error : "Oh My Pi exited."));
    }
    if (record.type === "response" && record.command === "prompt" && record.success === false) {
      this.emit({ type: "rpc_error", command: "prompt", ...(typeof record.id === "string" ? { id: record.id } : {}), error: typeof record.error === "string" ? record.error : "Oh My Pi prompt failed.", ...(typeof record.code === "string" ? { code: record.code } : {}) });
      return;
    }
    if (typeof record.type !== "string") { this.transport.fail("Oh My Pi RPC event is missing a type."); return; }
    if (this.compaction.handle(record as OmpEvent)) return;
    let event = normalizeTodoEvent(mapOmpUiRequest(
      this.assistantMessages.annotate(
        this.submissionEchoes.annotate(record) as OmpEvent,
      ),
    ) as OmpEvent, parseOmpTodos) as OmpEvent;
    if (
      event.type === "agent_start" ||
      (["message_start", "message_end"].includes(event.type) && recordOf(event.message)?.role === "user")
    ) {
      this.turnTasks.startTurn();
    }
    if (event.type === "message_end") {
      const tasks = taskListOf(event.message);
      if (tasks) {
        this.todoRevision += 1;
        this.todoItems = JSON.stringify(tasks.items);
        const { superseded, message } = this.turnTasks.add(event.message);
        if (superseded) this.emit({ type: "message_end", message: superseded });
        event = { ...event, message };
      }
    }
    this.emit(event);
    // Reminders may contain only unfinished work. Fetch authoritative state
    // instead of replacing the full checklist with that subset.
    if (event.type === "todo_reminder") {
      const generation = this.historyGeneration;
      void this.getState().catch((error) => {
        if (generation !== this.historyGeneration) return;
        console.warn("Oh My Pi task progress refresh failed.", error);
      });
    }
    const message = event.message;
    if (
      event.type === "message_end" &&
      message &&
      typeof message === "object" &&
      Reflect.get(message, "role") === "user"
    ) {
      // Obtain the persisted branch entry after the provider echo.
      const generation = this.historyGeneration;
      void this.identifyMessages([message])
        .then(({ messages }) => {
          if (generation !== this.historyGeneration) return;
          if (
            messages[0] &&
            typeof messages[0] === "object" &&
            typeof Reflect.get(messages[0], "id") === "string"
          ) {
            this.emit({ type: "message_end", message: messages[0] });
          }
        })
        .catch(() => {});
    }
  }

  private handleReady(record: Record<string, unknown>): void {
    if (this.readySettled) return;
    const supportsV2 = Array.isArray(record.supportedProtocolVersions) && record.supportedProtocolVersions.includes(2) && record.maxReassembledFrameBytes === MAX_FRAME_BYTES;
    if (!supportsV2) { this.setReady(); return; }
    void this.transport.request({ type: "negotiate_protocol", protocolVersion: 2 }).then((data) => {
      if (!data || typeof data !== "object" || Reflect.get(data, "protocolVersion") !== 2) throw new Error("Oh My Pi RPC protocol v2 negotiation failed.");
      this.protocolVersion = 2;
      this.setReady();
    }).catch((error) => this.failReady(error instanceof Error ? error : new Error(String(error))));
  }

  private handleChunk(record: Record<string, unknown>): void {
    if (this.protocolVersion !== 2 || typeof record.chunkId !== "string" || !Number.isSafeInteger(record.index) || !Number.isSafeInteger(record.count) || !Number.isSafeInteger(record.byteLength) || typeof record.data !== "string") {
      this.transport.fail("Oh My Pi RPC emitted an invalid chunk."); return;
    }
    const index = Number(record.index); const count = Number(record.count); const byteLength = Number(record.byteLength);
    if (index < 0 || count < 1 || index >= count || byteLength < 0 || byteLength > MAX_FRAME_BYTES) { this.transport.fail("Oh My Pi RPC emitted invalid chunk bounds."); return; }
    if (!this.chunk) {
      if (index !== 0) { this.transport.fail("Oh My Pi RPC chunk sequence started late."); return; }
      this.chunk = { id: record.chunkId, count, byteLength, parts: [] };
    }
    if (this.chunk.id !== record.chunkId || this.chunk.count !== count || this.chunk.byteLength !== byteLength || this.chunk.parts.length !== index) { this.transport.fail("Oh My Pi RPC emitted an invalid chunk sequence."); return; }
    this.chunk.parts.push(Buffer.from(record.data, "base64"));
    if (this.chunk.parts.length !== count) return;
    const chunk = this.chunk; this.chunk = undefined;
    const bytes = Buffer.concat(chunk.parts);
    if (bytes.byteLength !== chunk.byteLength) { this.transport.fail("Oh My Pi RPC chunk length did not match."); return; }
    try {
      const decoded: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
      if (!decoded || typeof decoded !== "object" || Array.isArray(decoded)) throw new Error();
      this.transport.accept(decoded as Record<string, unknown>);
    } catch { this.transport.fail("Oh My Pi RPC chunk contained invalid JSON."); }
  }

  private setReady(): void {
    if (this.readySettled) return;
    this.readySettled = true;
    if (this.readyTimer) clearTimeout(this.readyTimer);
    this.resolveReady();
  }

  private failReady(error: Error): void {
    if (this.readySettled) return;
    this.readySettled = true;
    if (this.readyTimer) clearTimeout(this.readyTimer);
    this.rejectReady(error);
  }

  private emit(event: OmpEvent): void { for (const subscriber of this.subscribers) subscriber(event); }
}

export function buildOmpArgs(launch: OmpLaunch): string[] {
  const modeId = launch.modeId ?? "full";
  const args = ["--mode", "rpc-ui", "--approval-mode", ompApprovalMode(modeId)];
  if (launch.extraArgs) args.push(...launch.extraArgs);
  if (launch.model) args.push("--model", launch.model);
  if (launch.thinkingOptionId) args.push("--thinking", launch.thinkingOptionId);
  if (launch.noSession) args.push("--no-session");
  if (launch.sessionPath) args.push("--session", launch.sessionPath);
  return args;
}

export function startOmp(target: HostTarget, launch: OmpLaunch): OmpClient {
  const modeId = launch.modeId ?? "full";
  const args = buildOmpArgs(launch);
  return new OmpClient(spawnOnHost(target, { command: launch.executable, args, cwd: launch.cwd, env: launch.env }), modeId, launch.thinkingOptionId);
}
