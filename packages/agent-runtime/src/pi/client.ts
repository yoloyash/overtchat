import type {
  AgentModel,
  AgentSlashCommand,
  AgentSessionStats,
} from "@overtchat/agent-bridge";
import type {
  AgentSubmissionOptions,
  ResolvedAgentImage,
} from "@overtchat/agent-runtime/providers/types";
import {
  parsePiCommands,
  parsePiModels,
  parsePiSessionStats,
  type PiRpcCommand,
  type PiRpcEvent,
} from "@overtchat/agent-runtime/pi/protocol";
import { JsonlRpcTransport } from "@overtchat/agent-runtime/runtime/jsonl-rpc";
import {
  type AgentProcess,
  type HostTarget,
  spawnOnHost,
} from "@overtchat/agent-runtime/runtime/process";
import { SubmissionEchoTracker } from "@overtchat/agent-runtime/runtime/submission-echo";
import { PiAssistantMessages } from "./assistant-messages";
import { PiCompaction } from "./compaction";
import { normalizeTodoEvent, normalizeTodoMessage } from "./todo-messages";
import { parsePiTodos } from "./todos";

export type PiLaunch = {
  executable: string;
  cwd?: string;
  env?: Record<string, string>;
  sessionPath?: string;
  noSession?: boolean;
  model?: string;
  thinkingOptionId?: string;
  extraArgs?: string[];
};

const DIALOG_METHODS: ReadonlySet<unknown> = new Set(["select", "confirm", "input", "editor"]);

function promptFrame(
  type: "prompt" | "steer",
  message: string,
  images: readonly ResolvedAgentImage[],
) {
  return {
    type,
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
  };
}

export class PiClient {
  private readonly transport: JsonlRpcTransport;
  private readonly subscribers = new Set<(event: PiRpcEvent) => void>();
  private readonly submissionEchoes = new SubmissionEchoTracker();
  private readonly assistantMessages = new PiAssistantMessages();
  private readonly compaction = new PiCompaction((event) => this.emit(event));
  private historyGeneration = 0;
  private started = false;
  private startupQuestion = false;

  constructor(process: AgentProcess) {
    // Pi reads no input until session_start handlers return, so a question
    // asked there cannot be answered and Pi exits cleanly
    // (earendil-works/pi#12147).
    this.transport = new JsonlRpcTransport(process, "Pi", (exit) =>
      this.startupQuestion && exit.code === 0
        ? "Pi exited because an extension asked a question at startup, which Pi cannot answer over RPC."
        : undefined);
    this.transport.onRecord((record) => {
      if (typeof record.type !== "string") {
        this.transport.fail("Pi RPC event is missing a type.");
        return;
      }
      if (!this.started && record.type === "extension_ui_request" && DIALOG_METHODS.has(record.method)) {
        this.startupQuestion = true;
      }
      if (this.compaction.handle(record as PiRpcEvent)) return;
      const event = normalizeTodoEvent(this.assistantMessages.annotate(
        this.submissionEchoes.annotate(record) as PiRpcEvent,
      ), parsePiTodos) as PiRpcEvent;
      this.emit(
        event.type === "extension_ui_request"
          ? ({ ...event, type: "interaction_request" } as PiRpcEvent)
          : (event as PiRpcEvent),
      );
      if (event.type === "message_end" && event.message &&
        typeof event.message === "object" && Reflect.get(event.message, "role") === "user") {
        const generation = this.historyGeneration;
        void this.identifyMessages([event.message]).then(({ messages }) => {
          if (generation !== this.historyGeneration) return;
          const message = messages[0];
          if (message && typeof message === "object" && typeof Reflect.get(message, "id") === "string") {
            this.emit({ type: "message_end", message });
          }
        }).catch(() => {});
      }
    });
  }

  onEvent(subscriber: (event: PiRpcEvent) => void): () => void {
    this.subscribers.add(subscriber);
    return () => this.subscribers.delete(subscriber);
  }

  request<T = unknown>(command: PiRpcCommand, timeoutMs?: number): Promise<T> {
    return this.transport.request<T>(command, timeoutMs).then((result) => {
      this.started = true;
      this.startupQuestion = false;
      return result;
    });
  }

  async getState(timeoutMs?: number): Promise<Record<string, unknown>> {
    const state = await this.request<Record<string, unknown>>(
      { type: "get_state" },
      timeoutMs,
    );
    const model = state.model;
    const nativeProvider =
      model && typeof model === "object" && !Array.isArray(model)
        ? Reflect.get(model, "provider")
        : undefined;
    const nativeModelId =
      model && typeof model === "object" && !Array.isArray(model)
        ? Reflect.get(model, "id")
        : undefined;
    return typeof nativeProvider === "string" && typeof nativeModelId === "string"
      ? { ...state, model: { provider: "pi", id: `${nativeProvider}/${nativeModelId}` } }
      : state;
  }

  async getAvailableModels(timeoutMs?: number): Promise<AgentModel[]> {
    return parsePiModels(
      await this.request({ type: "get_available_models" }, timeoutMs),
    );
  }

  async getSessionStats(): Promise<AgentSessionStats> {
    return parsePiSessionStats(await this.request({ type: "get_session_stats" }));
  }

  async getCommands(): Promise<AgentSlashCommand[]> {
    return parsePiCommands(await this.request({ type: "get_commands" }));
  }

  async getMessages(): Promise<{ messages: unknown[] }> {
    const history = await this.request<{ messages: unknown[] }>({
      type: "get_messages",
    });
    const { messages } = await this.identifyMessages(history.messages);
    return { messages: messages.map((message) => normalizeTodoMessage(message, parsePiTodos)) };
  }

  // Resolve native user identity from session entries without importing model
  // context into the live display transcript (including after compaction).
  private async identifyMessages(messages: unknown[]): Promise<{ messages: unknown[] }> {
    // Native entry IDs survive reloads and distinguish repeated identical prompts.
    const tree = await this.request<{
      entries?: Array<{
        id: string;
        parentId: string | null;
        type: string;
        message?: Record<string, unknown>;
      }>;
      leafId?: string;
    }>({ type: "get_entries" }).catch(() => null);
    if (!tree?.entries) {
      return { messages: this.assistantMessages.reconcileHistory(messages) };
    }
    const entries = new Map(tree.entries.map((entry) => [entry.id, entry]));
    const branch: typeof tree.entries = [];
    const seen = new Set<string>();
    for (let id = tree.leafId; id && !seen.has(id); ) {
      seen.add(id);
      const entry = entries.get(id);
      if (!entry) break;
      if (entry.type === "message" && entry.message) branch.unshift(entry);
      id = entry.parentId ?? undefined;
    }
    return {
      messages: this.assistantMessages.reconcileHistory(messages.map((message) => {
        if (!message || typeof message !== "object") return message;
        const index = branch.findIndex(
          (entry) =>
            entry.message?.role === Reflect.get(message, "role") &&
            entry.message?.timestamp === Reflect.get(message, "timestamp") &&
            JSON.stringify(entry.message?.content) ===
              JSON.stringify(Reflect.get(message, "content")),
        );
        if (index < 0) return message;
        const [entry] = branch.splice(index, 1);
        return { ...message, id: entry!.id };
      })),
    };
  }

  async rewind(
    messageId: string,
    mode: import("@overtchat/agent-bridge").AgentRewindMode,
  ): Promise<void> {
    if (mode !== "conversation")
      throw new Error("Pi supports conversation rewind only.");
    this.historyGeneration += 1;
    // Current Pi exposes this natively over RPC; no transcript files are rewritten.
    const result = await this.request<{ cancelled?: boolean }>({
      type: "fork",
      entryId: messageId,
    });
    if (result.cancelled) throw new Error("Pi rewind was cancelled.");
    this.submissionEchoes.clear();
    this.assistantMessages.clear();
  }

  prompt(
    message: string,
    images: readonly ResolvedAgentImage[] = [],
    options: AgentSubmissionOptions = {},
  ): Promise<unknown> {
    const cancelEcho = this.submissionEchoes.track(options.clientMessageId);
    return this.request(promptFrame("prompt", message, images)).catch(
      (error) => {
        cancelEcho();
        throw error;
      },
    );
  }

  steer(
    message: string,
    images: readonly ResolvedAgentImage[] = [],
    options: AgentSubmissionOptions = {},
  ): Promise<unknown> {
    const cancelEcho = this.submissionEchoes.track(options.clientMessageId);
    return this.request(promptFrame("steer", message, images)).catch((error) => {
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
    if (separator <= 0 || separator === modelId.length - 1) {
      throw new Error("Pi model id must include its provider.");
    }
    return this.request({
      type: "set_model",
      provider: modelId.slice(0, separator),
      modelId: modelId.slice(separator + 1),
    });
  }

  setThinkingLevel(level: string): Promise<unknown> {
    return this.request({ type: "set_thinking_level", level });
  }

  compact(customInstructions?: string): Promise<unknown> {
    return this.compaction.manual(() => this.request(
      {
        type: "compact",
        ...(customInstructions ? { customInstructions } : {}),
      },
      0x7fffffff,
    ));
  }

  setAutoCompaction(enabled: boolean): Promise<unknown> {
    return this.request({ type: "set_auto_compaction", enabled });
  }

  setSessionName(name: string): Promise<unknown> {
    return this.request({ type: "set_session_name", name });
  }

  respondToInteraction(
    id: string,
    response: { value?: string; confirmed?: boolean; cancelled?: boolean },
  ): void {
    this.transport.send({ type: "extension_ui_response", id, ...response });
  }

  stop(): Promise<void> {
    this.historyGeneration += 1;
    this.submissionEchoes.clear();
    this.assistantMessages.clear();
    return this.transport.stop();
  }

  private emit(event: PiRpcEvent): void {
    for (const subscriber of this.subscribers) subscriber(event);
  }
}

export function buildPiArgs(launch: PiLaunch): string[] {
  const args = ["--mode", "rpc"];
  if (launch.extraArgs) args.push(...launch.extraArgs);
  if (launch.model) args.push("--model", launch.model);
  if (launch.thinkingOptionId) args.push("--thinking", launch.thinkingOptionId);
  if (launch.noSession) args.push("--no-session");
  if (launch.sessionPath) args.push("--session", launch.sessionPath);
  return args;
}

export function startPi(target: HostTarget, launch: PiLaunch): PiClient {
  const args = buildPiArgs(launch);
  return new PiClient(
    spawnOnHost(target, {
      command: launch.executable,
      args,
      cwd: launch.cwd,
      env: launch.env,
    }),
  );
}
