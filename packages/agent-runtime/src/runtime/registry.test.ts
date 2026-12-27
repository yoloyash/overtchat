import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  AGENT_TRANSCRIPT_ROW_CHARACTERS,
  type AgentProviderId,
} from "@overtchat/agent-bridge";
import type { AgentRuntimeEvent } from "@overtchat/agent-runtime/providers/types";

const mocks = vi.hoisted(() => ({
  prompt: vi.fn(),
  steer: vi.fn(),
  abort: vi.fn(),
  compact: vi.fn(),
  forkSession: vi.fn(),
  rewind: vi.fn(),
  stop: vi.fn(),
  saveQueue: vi.fn(),
  getState: vi.fn(),
  getSessionStats: vi.fn(),
  getMessages: vi.fn(),
  getAvailableModels: vi.fn(),
  setModel: vi.fn(),
  setThinkingLevel: vi.fn(),
  setMode: vi.fn(),
  fetchCatalog: vi.fn(),
  launches: [] as Array<Record<string, unknown>>,
  eventSubscriber: null as ((event: AgentRuntimeEvent) => void) | null,
}));

const stats = {
  sessionFile: null,
  sessionId: "provider-session",
  userMessages: 0,
  assistantMessages: 0,
  toolCalls: 0,
  toolResults: 0,
  totalMessages: 0,
  tokens: {
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    total: 0,
  },
  cost: 0,
};

vi.mock("@overtchat/agent-runtime/providers/registry", () => ({
  agentProviderAdapter: (provider: AgentProviderId) => ({
    provider,
    steering: provider === "hermes" ? "restart" : undefined,
    pollUsage: provider === "pi" || provider === "omp",
    ...(provider === "opencode"
      ? { busyFromState: (state: Record<string, unknown>) => state.isStreaming === true }
      : {}),
    capabilities: { steer: true },
    probeConnection: vi.fn(),
    probeTarget: vi.fn(),
    listWorkspaceSessions: vi.fn(),
    fetchCatalog: mocks.fetchCatalog,
    followsMovedSessions: provider === "omp",
    sessionMoveEvent: (event: AgentRuntimeEvent) => event.type === "notice",
    startSession: (_target: unknown, launch: Record<string, unknown>) => {
      mocks.launches.push(launch);
      return {
        onEvent: vi.fn((subscriber: (event: AgentRuntimeEvent) => void) => {
          mocks.eventSubscriber = subscriber;
          return vi.fn();
        }),
        getState: mocks.getState,
        getMessages: mocks.getMessages,
        getAvailableModels: mocks.getAvailableModels,
        getSessionStats: mocks.getSessionStats,
        getCommands: vi.fn().mockResolvedValue([]),
        prompt: mocks.prompt,
        steer: mocks.steer,
        abort: mocks.abort,
        compact: mocks.compact,
        setModel: mocks.setModel,
        setThinkingLevel: mocks.setThinkingLevel,
        setMode: mocks.setMode,
        forkSession: mocks.forkSession,
        rewind: mocks.rewind,
        stop: mocks.stop,
      };
    },
    sessionIdentity: (state: Record<string, unknown>) => ({
      providerSessionId:
        typeof state.sessionId === "string" ? state.sessionId : "provider-session",
      providerSessionPath:
        typeof state.sessionFile === "string"
          ? state.sessionFile
          : "/sessions/provider-session.jsonl",
      sessionName: null,
    }),
    createEventClassifier: () => ({
      classify: (event: AgentRuntimeEvent) => ({
        started:
          event.type === "agent_start" || event.type === "compaction_start",
        terminal:
          event.type === "agent_end" || event.type === "compaction_end",
      }),
      reset: vi.fn(),
    }),
    commandsFromEvent: () => null,
    mergeCommands: (commands: unknown[]) => commands,
    normalizeCommand: (command: unknown) => command,
  }),
}));

import { AgentRuntimeRegistry } from "./registry.js";

describe("agent runtime", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.getSessionStats.mockResolvedValue(stats);
    mocks.prompt.mockResolvedValue({ accepted: true });
    mocks.steer.mockResolvedValue({ accepted: true });
    mocks.abort.mockResolvedValue({ interrupted: true });
    mocks.setModel.mockResolvedValue(undefined);
    mocks.setThinkingLevel.mockResolvedValue(undefined);
    mocks.setMode.mockResolvedValue(undefined);
    mocks.fetchCatalog.mockResolvedValue({
      provider: "codex",
      models: [
        {
          provider: "codex",
          id: "default-model",
          label: "Default model",
          isDefault: true,
          api: "",
          baseUrl: "",
          reasoning: true,
          input: ["text"],
          contextWindow: null,
          maxTokens: null,
          thinkingOptions: [
            { id: "low", label: "Low" },
            { id: "high", label: "High", isDefault: true },
          ],
          defaultThinkingOptionId: "high",
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        },
      ],
      modes: [{ id: "auto", label: "Auto", description: "Configured" }],
      defaultModeId: "auto",
    });
    mocks.launches.length = 0;
    mocks.forkSession.mockResolvedValue({
      session: {
        providerSessionId: "forked-provider-session",
        providerSessionPath: "/sessions/forked-provider-session.jsonl",
        name: null,
        firstMessage: null,
        messageCount: 0,
        createdAt: null,
        modifiedAt: null,
      },
    });
    mocks.stop.mockResolvedValue(undefined);
    mocks.saveQueue.mockResolvedValue(undefined);
    mocks.getState.mockResolvedValue({
      isStreaming: false,
      sessionId: "provider-session",
      sessionFile: "/sessions/provider-session.jsonl",
    });
    mocks.getMessages.mockResolvedValue({ messages: [] });
    mocks.getAvailableModels.mockResolvedValue([
      { provider: "openai", id: "gpt-5", name: "GPT-5", input: ["text"] },
    ]);
    mocks.eventSubscriber = null;
  });

  describe("turn changes", () => {
    const changes = {
      base: "a".repeat(40),
      head: "b".repeat(40),
      files: [{ path: "src/app.ts", additions: 3, deletions: 1 }],
      total: { files: 1, additions: 3, deletions: 1 },
    };
    const descriptor = {
      sessionId: "session", connectionId: "connection", workspaceId: "workspace",
      provider: "pi" as const, target: { transport: "local" as const }, executable: "pi", cwd: "/workspace",
      providerSessionId: "provider-session", providerSessionPath: "/sessions/provider-session.jsonl",
      launchConfig: {},
    };
    function deferred<T>() {
      let resolve!: (value: T) => void;
      const promise = new Promise<T>((settle) => { resolve = settle; });
      return { promise, resolve };
    }
    const rows = (messages: unknown[]) =>
      messages.map((message) => {
        const record = message as Record<string, unknown>;
        return record.customType ?? `${String(record.role)}:${String(record.content)}`;
      });

    it("keeps a turn open until its changes are recorded, ahead of the queued prompt", async () => {
      const finish = deferred<typeof changes | null>();
      const tracker = {
        warm: vi.fn().mockResolvedValue(undefined),
        prepare: vi.fn().mockResolvedValue(undefined),
        finish: vi.fn().mockReturnValueOnce(finish.promise).mockResolvedValue(null),
      };
      const trackTurnChanges = vi.fn().mockReturnValue(tracker);
      const registry = new AgentRuntimeRegistry({
        resolveImages: async () => [],
        saveQueuedMessages: mocks.saveQueue,
        trackTurnChanges,
      });
      const runtime = await registry.getOrStart(descriptor);
      expect(trackTurnChanges).toHaveBeenCalledWith(
        expect.objectContaining({ sessionId: "session", cwd: "/workspace", target: { transport: "local" } }),
      );
      const events: Array<Record<string, unknown>> = [];
      runtime.observe((envelope) => {
        if (envelope.type === "runtime_event") events.push(envelope.data);
      });

      expect(tracker.warm).toHaveBeenCalledOnce();
      expect(tracker.prepare).not.toHaveBeenCalled();
      await runtime.command({ type: "prompt", message: "Start the task" }, "first");
      expect(tracker.prepare).toHaveBeenCalledOnce();
      await runtime.command({ type: "queue", message: "Follow up" }, "queued");
      mocks.eventSubscriber?.({ type: "agent_end", messages: [] });
      await vi.waitFor(() => expect(tracker.finish).toHaveBeenCalledOnce());
      expect(runtime.snapshot().status).toBe("running");
      expect(mocks.prompt).toHaveBeenCalledOnce();

      finish.resolve(changes);
      await vi.waitFor(() => expect(mocks.prompt).toHaveBeenCalledTimes(2));
      expect(rows(runtime.snapshot().messages)).toEqual([
        "user:Start the task",
        "overtchat_turn_changes",
        "user:Follow up",
      ]);
      expect(runtime.snapshot().messages[1]).toMatchObject({
        role: "custom",
        display: false,
        changes,
      });
      const recorded = events.find((event) => event.type === "overtchat_turn_changes");
      expect(recorded).toMatchObject({ changes });
      // The connector timeline builds the same row from this event.
      expect(recorded?.overtchatRecordedAt).toBe(
        (runtime.snapshot().messages[1] as { timestamp: number }).timestamp,
      );

      // A turn that changed nothing adds no row.
      mocks.eventSubscriber?.({ type: "agent_end", messages: [] });
      await vi.waitFor(() => expect(runtime.snapshot().status).toBe("idle"));
      expect(tracker.finish).toHaveBeenCalledTimes(2);
      expect(rows(runtime.snapshot().messages)).toHaveLength(3);
      await registry.stopAll();
    });

    it("takes the first snapshot before the provider sees a prompt, and drops a prompt stopped meanwhile", async () => {
      const first = deferred<void>();
      const second = deferred<void>();
      const tracker = {
        warm: vi.fn().mockResolvedValue(undefined),
        prepare: vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise),
        finish: vi.fn().mockResolvedValue(null),
      };
      const registry = new AgentRuntimeRegistry({
        resolveImages: async () => [],
        trackTurnChanges: () => tracker,
      });
      const runtime = await registry.getOrStart(descriptor);

      const sent = runtime.command({ type: "prompt", message: "Edit the file" }, "first");
      await vi.waitFor(() => expect(tracker.prepare).toHaveBeenCalledOnce());
      expect(runtime.snapshot().status).toBe("running");
      expect(mocks.prompt).not.toHaveBeenCalled();
      first.resolve();
      await sent;
      expect(mocks.prompt).toHaveBeenCalledOnce();
      mocks.eventSubscriber?.({ type: "agent_end", messages: [] });
      await vi.waitFor(() => expect(runtime.snapshot().status).toBe("idle"));

      const stopped = runtime.command({ type: "prompt", message: "Never sent" }, "second");
      const rejection = expect(stopped).rejects.toThrow("stopped before the message was sent");
      await vi.waitFor(() => expect(tracker.prepare).toHaveBeenCalledTimes(2));
      await runtime.command({ type: "abort" });
      expect(runtime.snapshot().status).toBe("idle");
      second.resolve();
      await rejection;
      expect(mocks.prompt).toHaveBeenCalledOnce();
      expect(rows(runtime.snapshot().messages)).toEqual(["user:Edit the file"]);
      await registry.stopAll();
    });

    it("records a stopped turn's changes without holding the stop", async () => {
      const finish = deferred<typeof changes | null>();
      const tracker = {
        warm: vi.fn().mockResolvedValue(undefined),
        prepare: vi.fn().mockResolvedValue(undefined),
        finish: vi.fn().mockReturnValue(finish.promise),
      };
      const registry = new AgentRuntimeRegistry({
        resolveImages: async () => [],
        trackTurnChanges: () => tracker,
      });
      const runtime = await registry.getOrStart(descriptor);
      await runtime.command({ type: "prompt", message: "Start the task" }, "first");

      await runtime.command({ type: "abort" });
      expect(runtime.snapshot().status).toBe("idle");
      expect(tracker.finish).toHaveBeenCalledOnce();
      expect(rows(runtime.snapshot().messages)).toEqual(["user:Start the task"]);

      // A prompt sent meanwhile lands below the stopped turn's changes.
      const next = runtime.command({ type: "prompt", message: "Try again" }, "second");
      expect(runtime.snapshot().status).toBe("running");
      expect(rows(runtime.snapshot().messages)).toEqual(["user:Start the task"]);

      finish.resolve(changes);
      await next;
      expect(rows(runtime.snapshot().messages)).toEqual([
        "user:Start the task",
        "overtchat_turn_changes",
        "user:Try again",
      ]);
      expect(mocks.prompt).toHaveBeenCalledTimes(2);
      await registry.stopAll();
    });

    it("leaves a session alone when nothing tracks its workspace", async () => {
      const registry = new AgentRuntimeRegistry({ resolveImages: async () => [] });
      const runtime = await registry.getOrStart(descriptor);
      await runtime.command({ type: "prompt", message: "Start the task" }, "first");
      mocks.eventSubscriber?.({ type: "agent_end", messages: [] });
      await vi.waitFor(() => expect(runtime.snapshot().status).toBe("idle"));
      expect(rows(runtime.snapshot().messages)).toEqual(["user:Start the task"]);
      await registry.stopAll();
    });
  });

  it("checks native delivery after restart without replacing the retained display transcript", async () => {
    const displayed = [
      { id: "old-answer", role: "assistant", content: "Keep this completed answer" },
      { role: "user", content: "Continue", overtchatSubmissionId: "pending" },
    ];
    mocks.getMessages.mockResolvedValue({ messages: [
      { role: "compactionSummary", content: "Compacted context" },
      { role: "user", content: "Continue", overtchatSubmissionId: "pending" },
    ] });
    const registry = new AgentRuntimeRegistry({
      resolveImages: async () => [],
      loadTranscript: async () => displayed,
      loadQueuedMessages: () => [{ id: "pending", message: "Continue", status: "sending" }],
      saveQueuedMessages: mocks.saveQueue,
    });
    const runtime = await registry.getOrStart({
      sessionId: "session", connectionId: "connection", workspaceId: "workspace",
      provider: "omp", target: { transport: "local" }, executable: "omp", cwd: "/workspace",
      providerSessionId: "provider-session", providerSessionPath: "/sessions/provider-session.jsonl",
      launchConfig: {},
    });
    expect(runtime.snapshot().messages).toEqual(displayed);
    expect(runtime.snapshot().queuedMessages).toEqual([]);
    expect(mocks.getMessages).toHaveBeenCalledOnce();
    expect(mocks.prompt).not.toHaveBeenCalled();
    await registry.stopAll();
  });

  it("follows a resumed session into the copy its provider continues in", async () => {
    const displayed = [{ id: "old", role: "user", content: "Before the move" }];
    const continued = [...displayed, { id: "new", role: "assistant", content: "After the move" }];
    mocks.getState.mockResolvedValue({
      sessionId: "continued-session",
      sessionFile: "/sessions/continued-session.jsonl",
    });
    mocks.getMessages.mockResolvedValue({ messages: continued });
    const registry = new AgentRuntimeRegistry({
      resolveImages: async () => [],
      loadTranscript: async () => displayed,
    });
    const runtime = await registry.getOrStart({
      sessionId: "session", connectionId: "connection", workspaceId: "workspace",
      provider: "omp", target: { transport: "local" }, executable: "omp", cwd: "/workspace",
      providerSessionId: "provider-session", providerSessionPath: "/sessions/provider-session.jsonl",
      launchConfig: {},
    });

    expect(mocks.launches).toEqual([
      expect.objectContaining({
        resume: { providerSessionId: "provider-session", providerSessionPath: "/sessions/provider-session.jsonl" },
      }),
    ]);
    expect(runtime.movedSession()).toEqual({
      providerSessionId: "continued-session",
      providerSessionPath: "/sessions/continued-session.jsonl",
    });
    // The stored transcript belongs to the session that was asked for.
    expect(runtime.snapshot().messages).toEqual(continued);
    expect(mocks.stop).not.toHaveBeenCalled();
    await registry.stopAll();
  });

  it("still refuses a different session from a provider that never moves one", async () => {
    mocks.getState.mockResolvedValue({ sessionId: "other-session" });
    const registry = new AgentRuntimeRegistry({ resolveImages: async () => [] });
    await expect(registry.getOrStart({
      sessionId: "session", connectionId: "connection", workspaceId: "workspace",
      provider: "codex", target: { transport: "local" }, executable: "codex", cwd: "/workspace",
      providerSessionId: "provider-session", providerSessionPath: "/sessions/provider-session.jsonl",
      launchConfig: {},
    })).rejects.toThrow("Codex opened a different session than requested.");
    expect(mocks.stop).toHaveBeenCalledOnce();
    expect(registry.get("session")).toBeNull();
  });

  it("reports a session its provider moves while it runs, once", async () => {
    const sessionMoved = vi.fn();
    const registry = new AgentRuntimeRegistry({ resolveImages: async () => [], sessionMoved });
    const runtime = await registry.getOrStart({
      sessionId: "session", connectionId: "connection", workspaceId: "workspace",
      provider: "omp", target: { transport: "local" }, executable: "omp", cwd: "/workspace",
      providerSessionId: "provider-session", providerSessionPath: "/sessions/provider-session.jsonl",
      launchConfig: {},
    });
    expect(runtime.movedSession()).toBeNull();
    await runtime.refreshState();
    expect(sessionMoved).not.toHaveBeenCalled();

    // The provider announces the move mid-turn; the runtime does not wait for
    // the turn to end, and leaves the turn's own state alone.
    mocks.getState.mockResolvedValue({
      sessionId: "continued-session",
      sessionFile: "/sessions/continued-session.jsonl",
      isStreaming: false,
    });
    mocks.eventSubscriber?.({ type: "agent_start" });
    mocks.eventSubscriber?.({ type: "notice", source: "session-persistence" });
    await vi.waitFor(() => expect(sessionMoved).toHaveBeenCalledOnce());
    expect(runtime.snapshot().status).toBe("running");
    await runtime.refreshState();
    await runtime.refreshState();

    expect(sessionMoved).toHaveBeenCalledOnce();
    expect(sessionMoved).toHaveBeenCalledWith("session", runtime);
    expect(runtime.movedSession()).toEqual({
      providerSessionId: "continued-session",
      providerSessionPath: "/sessions/continued-session.jsonl",
    });
    await registry.stopAll();
  });

  it("retains an interrupted compaction marker when the provider restarts", async () => {
    const displayed = [
      { id: "old", role: "user", content: "Keep this history" },
      { id: "compaction:old", role: "compactionSummary", status: "running", trigger: "auto", timestamp: 1 },
    ];
    const registry = new AgentRuntimeRegistry({
      resolveImages: async () => [],
      loadTranscript: async () => displayed,
    });
    const runtime = await registry.getOrStart({
      sessionId: "session", connectionId: "connection", workspaceId: "workspace",
      provider: "omp", target: { transport: "local" }, executable: "omp", cwd: "/workspace",
      providerSessionId: "provider-session", providerSessionPath: "/sessions/provider-session.jsonl",
      launchConfig: {},
    });
    expect(runtime.snapshot().messages).toEqual([displayed[0], { ...displayed[1], status: "interrupted" }]);
    expect(mocks.getMessages).not.toHaveBeenCalled();
    await registry.stopAll();
  });

  it("refreshes the existing runtime after adopting an edited provider session", async () => {
    mocks.getState
      .mockResolvedValueOnce({
        isStreaming: false,
        sessionId: "provider-session",
        sessionFile: "/sessions/provider-session.jsonl",
      })
      .mockResolvedValueOnce({
        isStreaming: false,
        sessionId: "edited-provider-session",
        sessionFile: "/sessions/edited-provider-session.jsonl",
      });
    mocks.getMessages
      .mockResolvedValueOnce({
        messages: [{ id: "source-user", role: "user", content: "Original" }],
      })
      .mockResolvedValueOnce({ messages: [] });
    mocks.forkSession.mockResolvedValueOnce({
      session: {
        providerSessionId: "edited-provider-session",
        providerSessionPath: "/sessions/edited-provider-session.jsonl",
        name: null,
        firstMessage: null,
        messageCount: 0,
        createdAt: null,
        modifiedAt: null,
      },
      draft: "Original",
      replacesCurrentSession: true,
    });
    const registry = new AgentRuntimeRegistry({
      resolveImages: async () => [],
      saveQueuedMessages: mocks.saveQueue,
    });
    const runtime = await registry.getOrStart({
      sessionId: "session",
      connectionId: "connection",
      workspaceId: "workspace",
      provider: "codex",
      target: { transport: "local" },
      executable: "codex",
      cwd: "/workspace",
      providerSessionId: "provider-session",
      providerSessionPath: "/sessions/provider-session.jsonl",
      launchConfig: {},
    });

    await expect(
      registry.changeSessionHistory(runtime, {
        type: "edit_message",
        messageId: "source-user",
      }),
    ).resolves.toMatchObject({
      replacesCurrentSession: true,
      draft: "Original",
    });

    expect(runtime.snapshot()).toMatchObject({
      sessionId: "session",
      state: {
        sessionId: "edited-provider-session",
        sessionFile: "/sessions/edited-provider-session.jsonl",
      },
      messages: [],
    });
  });

  it("rewinds provider history and publishes a replacement without stale submissions", async () => {
    mocks.getMessages.mockResolvedValue({
      messages: [
        { role: "user", id: "native-user", content: "Restore me" },
        {
          role: "assistant",
          id: "native-answer",
          content: [{ type: "text", text: "Discard me" }],
        },
      ],
    });
    const registry = new AgentRuntimeRegistry({
        resolveImages: async () => [],
      });
    const runtime = await registry.getOrStart({
      connectionId: "connection",
      workspaceId: "workspace",
      provider: "codex",
      target: { transport: "local" },
      executable: "codex",
      cwd: "/workspace",
      sessionId: "session",
      providerSessionId: "provider-session",
      providerSessionPath: "/sessions/provider-session.jsonl",
      launchConfig: {},
    });
    const events: unknown[] = [];
    runtime.observe((event) => events.push(event));
    mocks.rewind.mockImplementationOnce(async () => {
      mocks.getMessages.mockResolvedValue({ messages: [] });
    });
    await expect(
      registry.changeSessionHistory(runtime, {
        type: "rewind",
        messageId: "native-user",
        mode: "conversation",
      }),
    ).resolves.toMatchObject({
      draft: "Restore me",
      replacesCurrentSession: true,
    });
    expect(mocks.rewind).toHaveBeenCalledWith("native-user", "conversation");
    expect(runtime.snapshot().messages).toEqual([]);
    expect(events).toContainEqual(
      expect.objectContaining({
        type: "snapshot",
        data: expect.objectContaining({ messages: [] }),
      }),
    );
    // Replaced rows are never published as a change of state alone.
    expect(
      events.filter(
        (event) =>
          Reflect.get(event as object, "type") === "snapshot" &&
          Reflect.get(event as object, "rows") === undefined,
      ),
    ).toHaveLength(1);
    await registry.stopAll();
  });

  it("rejects an unsupported rewind or unknown prompt before aborting active work", async () => {
    mocks.getState.mockResolvedValue({
      isStreaming: true,
      sessionId: "provider-session",
      sessionFile: "/sessions/provider-session.jsonl",
    });
    const registry = new AgentRuntimeRegistry({
        resolveImages: async () => [],
      });
    const runtime = await registry.getOrStart({
      connectionId: "connection",
      workspaceId: "workspace",
      provider: "codex",
      target: { transport: "local" },
      executable: "codex",
      cwd: "/workspace",
      sessionId: "session",
      providerSessionId: "provider-session",
      providerSessionPath: "/sessions/provider-session.jsonl",
      launchConfig: {},
    });
    await expect(runtime.rewind("missing", "files")).rejects.toThrow(
      "does not support",
    );
    await expect(runtime.rewind("missing", "conversation")).rejects.toThrow(
      "not been acknowledged",
    );
    expect(mocks.abort).not.toHaveBeenCalled();
    await registry.stopAll();
  });

  it("removes a restored send already accepted by the provider", async () => {
    mocks.getMessages.mockResolvedValueOnce({
      messages: [
        {
          role: "user",
          content: "Continue the task",
          overtchatSubmissionId: "message-1",
        },
      ],
    });
    const registry = new AgentRuntimeRegistry({
      resolveImages: async () => [],
      loadQueuedMessages: () => [
        {
          id: "message-1",
          message: "Continue the task",
          status: "sending",
        },
      ],
      saveQueuedMessages: mocks.saveQueue,
    });

    const runtime = await registry.getOrStart({
      connectionId: "connection",
      workspaceId: "workspace",
      provider: "codex",
      target: { transport: "local" },
      executable: "codex",
      cwd: "/workspace",
      sessionId: "session",
      providerSessionId: "provider-session",
      providerSessionPath: "/sessions/provider-session.jsonl",
      launchConfig: {},
    });

    await vi.waitFor(() => {
      expect(mocks.saveQueue).toHaveBeenCalledWith("session", []);
    });
    expect(mocks.prompt).not.toHaveBeenCalled();
    expect(runtime.snapshot().queuedMessages).toEqual([]);
    await registry.stopAll();
  });

  it("marks an unconfirmed restored send as delivery-uncertain", async () => {
    mocks.getState.mockResolvedValueOnce({
      isStreaming: true,
      sessionId: "provider-session",
      sessionFile: "/sessions/provider-session.jsonl",
    });
    const registry = new AgentRuntimeRegistry({
      resolveImages: async () => [],
      loadQueuedMessages: () => [
        {
          id: "message-1",
          message: "Continue the task",
          status: "sending",
        },
      ],
      saveQueuedMessages: mocks.saveQueue,
    });

    const runtime = await registry.getOrStart({
      connectionId: "connection",
      workspaceId: "workspace",
      provider: "codex",
      target: { transport: "local" },
      executable: "codex",
      cwd: "/workspace",
      sessionId: "session",
      providerSessionId: "provider-session",
      providerSessionPath: "/sessions/provider-session.jsonl",
      launchConfig: {},
    });

    await Promise.resolve();
    expect(mocks.prompt).not.toHaveBeenCalled();
    expect(mocks.saveQueue).toHaveBeenCalledWith("session", [
      expect.objectContaining({ id: "message-1", status: "uncertain" }),
    ]);
    expect(runtime.snapshot().queuedMessages).toEqual([
      expect.objectContaining({ id: "message-1", status: "uncertain" }),
    ]);
    await registry.stopAll();
  });

  it("reconciles an in-flight restored send from provider history before draining", async () => {
    mocks.getState
      .mockResolvedValueOnce({
        isStreaming: true,
        sessionId: "provider-session",
        sessionFile: "/sessions/provider-session.jsonl",
      })
      .mockResolvedValue({
        isStreaming: false,
        sessionId: "provider-session",
        sessionFile: "/sessions/provider-session.jsonl",
      });
    mocks.getMessages
      .mockResolvedValueOnce({ messages: [] })
      .mockResolvedValue({
        messages: [
          {
            role: "user",
            content: "Continue the task",
            overtchatSubmissionId: "message-1",
          },
        ],
      });
    const registry = new AgentRuntimeRegistry({
      resolveImages: async () => [],
      loadQueuedMessages: () => [
        {
          id: "message-1",
          message: "Continue the task",
          status: "sending",
        },
      ],
      saveQueuedMessages: mocks.saveQueue,
    });
    const runtime = await registry.getOrStart({
      connectionId: "connection",
      workspaceId: "workspace",
      provider: "codex",
      target: { transport: "local" },
      executable: "codex",
      cwd: "/workspace",
      sessionId: "session",
      providerSessionId: "provider-session",
      providerSessionPath: "/sessions/provider-session.jsonl",
      launchConfig: {},
    });

    mocks.eventSubscriber?.({ type: "agent_end", messages: [] });
    await vi.waitFor(() => {
      expect(runtime.snapshot().queuedMessages).toEqual([]);
    });
    expect(mocks.prompt).not.toHaveBeenCalled();
    expect(mocks.saveQueue).toHaveBeenCalledWith("session", []);
    await registry.stopAll();
  });

  it("does not infer acceptance or replay from matching text alone", async () => {
    mocks.getMessages.mockResolvedValueOnce({
      messages: [{ role: "user", content: "Continue the task" }],
    });
    const registry = new AgentRuntimeRegistry({
      resolveImages: async () => [],
      loadQueuedMessages: () => [
        {
          id: "message-1",
          message: "Continue the task",
          status: "sending",
        },
      ],
      saveQueuedMessages: mocks.saveQueue,
    });

    const runtime = await registry.getOrStart({
      connectionId: "connection",
      workspaceId: "workspace",
      provider: "codex",
      target: { transport: "local" },
      executable: "codex",
      cwd: "/workspace",
      sessionId: "session",
      providerSessionId: "provider-session",
      providerSessionPath: "/sessions/provider-session.jsonl",
      launchConfig: {},
    });

    await Promise.resolve();
    expect(mocks.prompt).not.toHaveBeenCalled();
    expect(mocks.saveQueue).toHaveBeenCalledWith("session", [
      expect.objectContaining({ id: "message-1", status: "uncertain" }),
    ]);
    expect(runtime.snapshot().queuedMessages).toEqual([
      expect.objectContaining({ id: "message-1", status: "uncertain" }),
    ]);
    await registry.stopAll();
  });

  it("keeps a repeated identical restored send uncertain and blocks later queue items", async () => {
    mocks.getMessages.mockResolvedValueOnce({
      messages: [{ role: "user", content: "Repeat this" }],
    });
    const registry = new AgentRuntimeRegistry({
      resolveImages: async () => [],
      loadQueuedMessages: () => [
        {
          id: "message-2",
          message: "Repeat this",
          status: "sending",
        },
        {
          id: "message-3",
          message: "This must remain behind the ambiguous send",
          status: "pending",
        },
      ],
      saveQueuedMessages: mocks.saveQueue,
    });

    const runtime = await registry.getOrStart({
      connectionId: "connection",
      workspaceId: "workspace",
      provider: "pi",
      target: { transport: "local" },
      executable: "pi",
      cwd: "/workspace",
      sessionId: "session",
      providerSessionId: "provider-session",
      providerSessionPath: "/sessions/provider-session.jsonl",
      launchConfig: {},
    });

    await Promise.resolve();
    expect(mocks.prompt).not.toHaveBeenCalled();
    expect(mocks.saveQueue).toHaveBeenCalledWith(
      "session",
      expect.arrayContaining([
        expect.objectContaining({ id: "message-2", status: "uncertain" }),
      ]),
    );
    expect(runtime.snapshot().queuedMessages).toEqual([
      expect.objectContaining({
        id: "message-2",
        status: "uncertain",
      }),
      expect.objectContaining({ id: "message-3", status: "pending" }),
    ]);
    await registry.stopAll();
  });

  it("lets users remove an uncertain restored send without replaying it", async () => {
    const registry = new AgentRuntimeRegistry({
      resolveImages: async () => [],
      loadQueuedMessages: () => [
        {
          id: "message-1",
          message: "Continue the task",
          status: "uncertain",
        },
      ],
      saveQueuedMessages: mocks.saveQueue,
    });
    const runtime = await registry.getOrStart({
      connectionId: "connection",
      workspaceId: "workspace",
      provider: "pi",
      target: { transport: "local" },
      executable: "pi",
      cwd: "/workspace",
      sessionId: "session",
      providerSessionId: "provider-session",
      providerSessionPath: "/sessions/provider-session.jsonl",
      launchConfig: {},
    });

    await runtime.command({
      type: "remove_queued_message",
      id: "message-1",
    });

    expect(mocks.prompt).not.toHaveBeenCalled();
    expect(runtime.snapshot().queuedMessages).toEqual([]);
    expect(mocks.saveQueue).toHaveBeenLastCalledWith("session", []);
    await registry.stopAll();
  });

  it("clears an uncertain send when a later provider event proves its identity", async () => {
    const registry = new AgentRuntimeRegistry({
      resolveImages: async () => [],
      loadQueuedMessages: () => [
        {
          id: "message-1",
          message: "Continue the task",
          status: "uncertain",
        },
      ],
      saveQueuedMessages: mocks.saveQueue,
    });
    const runtime = await registry.getOrStart({
      connectionId: "connection",
      workspaceId: "workspace",
      provider: "codex",
      target: { transport: "local" },
      executable: "codex",
      cwd: "/workspace",
      sessionId: "session",
      providerSessionId: "provider-session",
      providerSessionPath: "/sessions/provider-session.jsonl",
      launchConfig: {},
    });

    mocks.eventSubscriber?.({
      type: "message_start",
      message: {
        role: "user",
        content: "Continue the task",
        overtchatSubmissionId: "message-1",
      },
    });

    await vi.waitFor(() => {
      expect(runtime.snapshot().queuedMessages).toEqual([]);
    });
    expect(mocks.saveQueue).toHaveBeenLastCalledWith("session", []);
    expect(mocks.prompt).not.toHaveBeenCalled();
    await registry.stopAll();
  });

  it("does not infer delivery from later identical provider history", async () => {
    mocks.getMessages.mockResolvedValueOnce({
      messages: [
        { role: "user", content: "Repeat this" },
        { role: "user", content: "Repeat this" },
      ],
    });
    const registry = new AgentRuntimeRegistry({
      resolveImages: async () => [],
      loadQueuedMessages: () => [
        {
          id: "message-2",
          message: "Repeat this",
          status: "sending",
        },
      ],
      saveQueuedMessages: mocks.saveQueue,
    });

    const runtime = await registry.getOrStart({
      connectionId: "connection",
      workspaceId: "workspace",
      provider: "omp",
      target: { transport: "local" },
      executable: "omp",
      cwd: "/workspace",
      sessionId: "session",
      providerSessionId: "provider-session",
      providerSessionPath: "/sessions/provider-session.jsonl",
      launchConfig: {},
    });

    await vi.waitFor(() => {
      expect(mocks.saveQueue).toHaveBeenCalledWith("session", [
        expect.objectContaining({ id: "message-2", status: "uncertain" }),
      ]);
    });
    expect(mocks.prompt).not.toHaveBeenCalled();
    expect(runtime.snapshot().queuedMessages).toEqual([
      expect.objectContaining({ id: "message-2", status: "uncertain" }),
    ]);
    await registry.stopAll();
  });

  it("does not infer image-only acceptance from arbitrary history advancement", async () => {
    mocks.getMessages.mockResolvedValueOnce({
      messages: [{ role: "user", content: "An unrelated prompt" }],
    });
    const registry = new AgentRuntimeRegistry({
      resolveImages: async () => [],
      loadQueuedMessages: () => [
        {
          id: "image-message",
          message: "",
          images: [
            {
              uploadId: "11111111-1111-4111-8111-111111111111",
              filename: "screen.png",
              mediaType: "image/png",
            },
          ],
          status: "sending",
        },
      ],
      saveQueuedMessages: mocks.saveQueue,
    });

    const runtime = await registry.getOrStart({
      connectionId: "connection",
      workspaceId: "workspace",
      provider: "pi",
      target: { transport: "local" },
      executable: "pi",
      cwd: "/workspace",
      sessionId: "session",
      providerSessionId: "provider-session",
      providerSessionPath: "/sessions/provider-session.jsonl",
      launchConfig: {},
    });

    await vi.waitFor(() => {
      expect(runtime.snapshot().queuedMessages).toEqual([
        expect.objectContaining({
          id: "image-message",
          status: "uncertain",
        }),
      ]);
    });
    expect(mocks.prompt).not.toHaveBeenCalled();
    await registry.stopAll();
  });

  it.each(["pi", "omp"] as const)("preserves %s display history across compaction, settings and settle", async (provider) => {
    mocks.getMessages
      .mockResolvedValueOnce({ messages: [] })
      .mockResolvedValueOnce({
        messages: [
          { id: "final", role: "assistant", content: [{ type: "text", text: "Done" }] },
          {
            id: "tools",
            role: "assistant",
            content: [{ type: "toolCall", id: "call-1", name: "bash", arguments: {} }],
          },
        ],
      });
    const registry = new AgentRuntimeRegistry({
        resolveImages: async () => [],
      });
    const runtime = await registry.getOrStart({
      connectionId: "connection",
      workspaceId: "workspace",
      provider,
      target: { transport: "local" },
      executable: provider,
      cwd: "/workspace",
      sessionId: "session",
      providerSessionId: "provider-session",
      providerSessionPath: "/sessions/provider-session.jsonl",
      launchConfig: {},
    });

    mocks.eventSubscriber?.({
      type: "message_end",
      message: {
        id: "tools",
        role: "assistant",
        content: [
          { type: "toolCall", id: "call-1", name: "bash", arguments: {} },
        ],
      },
    });
    mocks.eventSubscriber?.({
      type: "tool_execution_end",
      toolCallId: "call-1",
      toolName: "bash",
      result: { content: [{ type: "text", text: "output" }] },
    });
    mocks.eventSubscriber?.({
      type: "message_end",
      message: {
        role: "custom",
        customType: "async-result",
        content: "<system-notice>Background job bg_4 completed</system-notice>",
        timestamp: 2,
      },
    });
    mocks.eventSubscriber?.({
      type: "message_end",
      message: {
        id: "final",
        role: "assistant",
        content: [{ type: "text", text: "Done" }],
      },
    });
    mocks.eventSubscriber?.({
      type: "agent_end",
      messages: [{ role: "assistant", content: "Done" }],
    });

    await vi.waitFor(() => expect(runtime.snapshot().status).toBe("idle"));
    await runtime.refreshState();
    const displayed = structuredClone(runtime.snapshot().messages);
    // Compaction changes the model context; it does not rewrite past UI rows.
    mocks.eventSubscriber?.({ type: "compaction_start" });
    mocks.eventSubscriber?.({ type: "compaction_end" });
    await runtime.refreshState();
    await runtime.command({ type: "set_model", modelId: "other/model" });
    await runtime.command({ type: "set_thinking_level", level: "low" });
    expect(runtime.snapshot().messages).toEqual(displayed);
    expect(mocks.getMessages).toHaveBeenCalledOnce();
    expect(
      runtime.snapshot().messages.map((message) =>
        message && typeof message === "object"
          ? Reflect.get(message, "role")
          : null,
      ),
    ).toEqual(["assistant", "toolResult", "custom", "assistant"]);
    await registry.stopAll();
  });

  it("keeps a tool result's image out of the transcript, the events and the snapshot", async () => {
    const bytes = "QUJD".repeat(4_096);
    mocks.getMessages.mockResolvedValueOnce({
      messages: [
        {
          id: "asked",
          role: "user",
          content: [
            { type: "text", text: "What is on screen?" },
            { type: "image", mimeType: "image/png", data: bytes },
          ],
        },
        {
          role: "toolResult",
          toolCallId: "call-1",
          toolName: "read",
          content: [
            { type: "text", text: "Read screen.png" },
            { type: "image", mimeType: "image/png", data: bytes },
          ],
          timestamp: 1,
        },
      ],
    });
    const registry = new AgentRuntimeRegistry({
      resolveImages: async () => [],
    });
    const runtime = await registry.getOrStart({
      connectionId: "connection",
      workspaceId: "workspace",
      provider: "pi",
      target: { transport: "local" },
      executable: "pi",
      cwd: "/workspace",
      sessionId: "session",
      providerSessionId: "provider-session",
      providerSessionPath: "/sessions/provider-session.jsonl",
      launchConfig: {},
    });
    const published: unknown[] = [];
    runtime.observe((envelope) => published.push(envelope));

    mocks.eventSubscriber?.({
      type: "tool_execution_end",
      toolCallId: "call-2",
      toolName: "Read",
      result: {
        content: [
          {
            type: "image",
            source: { type: "base64", media_type: "image/jpeg", data: bytes },
          },
        ],
      },
    });

    const results = runtime
      .snapshot()
      .messages.filter(
        (message) =>
          message &&
          typeof message === "object" &&
          Reflect.get(message, "role") === "toolResult",
      );
    expect(results).toEqual([
      expect.objectContaining({
        toolCallId: "call-1",
        content: [
          { type: "text", text: "Read screen.png" },
          { type: "image", mimeType: "image/png" },
        ],
      }),
      expect.objectContaining({
        toolCallId: "call-2",
        content: [{ type: "image", mimeType: "image/jpeg" }],
      }),
    ]);
    expect(JSON.stringify(results)).not.toContain(bytes);
    expect(JSON.stringify(published)).not.toContain(bytes);
    // What a person attached is theirs to see again.
    expect(JSON.stringify(runtime.snapshot().messages[0])).toContain(bytes);
    await registry.stopAll();
  });

  it("publishes a settled turn and a new title as state whose rows are unchanged", async () => {
    mocks.getState.mockResolvedValue({
      isStreaming: false,
      sessionId: "provider-session",
      sessionFile: "/sessions/provider-session.jsonl",
    });
    mocks.getMessages.mockResolvedValue({
      messages: [{ id: "asked", role: "user", content: "Hello" }],
    });
    const registry = new AgentRuntimeRegistry({
      resolveImages: async () => [],
    });
    const runtime = await registry.getOrStart({
      connectionId: "connection",
      workspaceId: "workspace",
      provider: "codex",
      target: { transport: "local" },
      executable: "codex",
      cwd: "/workspace",
      sessionId: "session",
      providerSessionId: "provider-session",
      providerSessionPath: "/sessions/provider-session.jsonl",
      launchConfig: {},
    });
    const snapshots: Array<{ rows?: string; data: { status: string; state: Record<string, unknown> } }> = [];
    runtime.observe((envelope) => {
      if (envelope.type === "snapshot") snapshots.push(envelope);
    });

    mocks.eventSubscriber?.({ type: "agent_start" });
    mocks.eventSubscriber?.({
      type: "message_end",
      message: { id: "reply", role: "assistant", content: [{ type: "text", text: "Hi" }] },
    });
    mocks.eventSubscriber?.({ type: "agent_end" });
    await vi.waitFor(() => expect(snapshots).toHaveLength(1));
    expect(snapshots[0]).toMatchObject({ rows: "unchanged", data: { status: "idle" } });
    // The snapshot still holds the rows, for a reader that takes it whole.
    expect(runtime.snapshot().messages).toHaveLength(2);
    expect(Reflect.get(snapshots[0]!.data, "messages")).toHaveLength(2);

    mocks.eventSubscriber?.({ type: "session_info_update", title: "Greeting" });
    expect(snapshots).toHaveLength(2);
    expect(snapshots[1]).toMatchObject({
      rows: "unchanged",
      data: { state: { sessionName: "Greeting" } },
    });

    await registry.stopAll();
    // The exit is a whole snapshot.
    expect(snapshots.at(-1)).toMatchObject({ data: { status: "exited" } });
    expect(snapshots.at(-1)!.rows).toBeUndefined();
  });

  it("limits a finished row's text and leaves a streaming reply as the provider sent it", async () => {
    const limit = AGENT_TRANSCRIPT_ROW_CHARACTERS;
    const huge = "x".repeat(limit * 3);
    mocks.getMessages.mockResolvedValueOnce({
      messages: [
        { id: "asked", role: "user", content: huge },
        {
          role: "toolResult",
          toolCallId: "call-1",
          toolName: "bash",
          content: [{ type: "text", text: huge }],
          timestamp: 1,
        },
      ],
    });
    const registry = new AgentRuntimeRegistry({
      resolveImages: async () => [],
    });
    const runtime = await registry.getOrStart({
      connectionId: "connection",
      workspaceId: "workspace",
      provider: "pi",
      target: { transport: "local" },
      executable: "pi",
      cwd: "/workspace",
      sessionId: "session",
      providerSessionId: "provider-session",
      providerSessionPath: "/sessions/provider-session.jsonl",
      launchConfig: {},
    });
    const text = (id: string) => {
      const row = runtime
        .snapshot()
        .messages.find(
          (message) =>
            message &&
            typeof message === "object" &&
            (Reflect.get(message, "id") === id ||
              Reflect.get(message, "toolCallId") === id),
        ) as { content: string | Array<{ text: string }> };
      return typeof row.content === "string" ? row.content : row.content[0]!.text;
    };
    // History: the person's message whole, the tool output within the limit.
    expect(text("asked")).toBe(huge);
    expect(text("call-1").length).toBeLessThanOrEqual(limit);
    expect(text("call-1")).toMatch(/\n… \[\d+ characters truncated\]$/);

    mocks.eventSubscriber?.({
      type: "tool_execution_end",
      toolCallId: "call-2",
      toolName: "bash",
      result: { content: [{ type: "text", text: huge }] },
    });
    expect(text("call-2").length).toBeLessThanOrEqual(limit);

    const reply = {
      id: "reply",
      role: "assistant",
      content: [{ type: "text", text: huge }],
    };
    mocks.eventSubscriber?.({ type: "message_update", message: reply });
    expect(text("reply")).toBe(huge);
    mocks.eventSubscriber?.({ type: "message_end", message: reply });
    expect(text("reply").length).toBeLessThanOrEqual(limit);
    await registry.stopAll();
  });

  it("persists the sending state before invoking the provider", async () => {
    let releaseSave: (() => void) | undefined;
    mocks.saveQueue.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          releaseSave = resolve;
        }),
    );
    const registry = new AgentRuntimeRegistry({
      resolveImages: async () => [],
      loadQueuedMessages: () => [
        {
          id: "message-1",
          message: "Continue the task",
          status: "pending",
        },
      ],
      saveQueuedMessages: mocks.saveQueue,
    });

    await registry.getOrStart({
      connectionId: "connection",
      workspaceId: "workspace",
      provider: "codex",
      target: { transport: "local" },
      executable: "codex",
      cwd: "/workspace",
      sessionId: "session",
      providerSessionId: "provider-session",
      providerSessionPath: "/sessions/provider-session.jsonl",
      launchConfig: {},
    });

    await vi.waitFor(() => expect(mocks.saveQueue).toHaveBeenCalledOnce());
    expect(mocks.saveQueue).toHaveBeenCalledWith("session", [
      expect.objectContaining({
        id: "message-1",
        status: "sending",
      }),
    ]);
    expect(mocks.prompt).not.toHaveBeenCalled();
    releaseSave?.();
    await vi.waitFor(() => expect(mocks.prompt).toHaveBeenCalledOnce());
    await registry.stopAll();
  });

  it("surfaces queue persistence failure without invoking the provider", async () => {
    mocks.saveQueue.mockRejectedValueOnce(new Error("disk full"));
    const registry = new AgentRuntimeRegistry({
      resolveImages: async () => [],
      saveQueuedMessages: mocks.saveQueue,
    });
    const runtime = await registry.getOrStart({
      connectionId: "connection",
      workspaceId: "workspace",
      provider: "codex",
      target: { transport: "local" },
      executable: "codex",
      cwd: "/workspace",
      sessionId: "session",
      providerSessionId: "provider-session",
      providerSessionPath: "/sessions/provider-session.jsonl",
      launchConfig: {},
    });

    await expect(
      runtime.command(
        { type: "queue", message: "Continue the task" },
        "message-1",
      ),
    ).rejects.toThrow("disk full");
    expect(mocks.prompt).not.toHaveBeenCalled();
    expect(runtime.snapshot().error).toBe(
      "Unable to persist queued messages: disk full",
    );
    expect(runtime.snapshot().queuedMessages).toEqual([]);
    await registry.stopAll();
  });

  it("drains queued messages once in FIFO order as turns become idle", async () => {
    const registry = new AgentRuntimeRegistry({
      resolveImages: async () => [],
    });
    const runtime = await registry.getOrStart({
      connectionId: "connection",
      workspaceId: "workspace",
      provider: "codex",
      target: { transport: "local" },
      executable: "codex",
      cwd: "/workspace",
      sessionId: "session",
      providerSessionId: "provider-session",
      providerSessionPath: "/sessions/provider-session.jsonl",
      launchConfig: {},
    });

    await runtime.command(
      { type: "prompt", message: "Start the task" },
      "initial-message",
    );
    await runtime.command(
      { type: "queue", message: "First follow-up" },
      "queued-first",
    );
    await runtime.command(
      { type: "queue", message: "Second follow-up" },
      "queued-second",
    );

    mocks.eventSubscriber?.({ type: "agent_end", messages: [] });
    await vi.waitFor(() => expect(mocks.prompt).toHaveBeenCalledTimes(2));
    expect(mocks.prompt.mock.calls[1]).toEqual([
      "First follow-up",
      undefined,
      { clientMessageId: "queued-first" },
    ]);
    expect(runtime.snapshot().queuedMessages).toEqual([
      expect.objectContaining({
        id: "queued-second",
        status: "pending",
      }),
    ]);

    mocks.eventSubscriber?.({ type: "agent_end", messages: [] });
    await vi.waitFor(() => expect(mocks.prompt).toHaveBeenCalledTimes(3));
    expect(mocks.prompt.mock.calls[2]).toEqual([
      "Second follow-up",
      undefined,
      { clientMessageId: "queued-second" },
    ]);
    expect(runtime.snapshot().queuedMessages).toEqual([]);
    await registry.stopAll();
  });

  it("holds queued prompts until compaction finishes", async () => {
    const registry = new AgentRuntimeRegistry({
      resolveImages: async () => [],
      saveQueuedMessages: mocks.saveQueue,
    });
    const runtime = await registry.getOrStart({
      connectionId: "connection",
      workspaceId: "workspace",
      provider: "codex",
      target: { transport: "local" },
      executable: "codex",
      cwd: "/workspace",
      sessionId: "session",
      providerSessionId: "provider-session",
      providerSessionPath: "/sessions/provider-session.jsonl",
      launchConfig: {},
    });

    mocks.eventSubscriber?.({ type: "compaction_start" });
    await runtime.command(
      { type: "queue", message: "Continue after compaction" },
      "after-compaction",
    );

    expect(runtime.snapshot()).toMatchObject({
      status: "running",
      state: { isCompacting: true },
      queuedMessages: [
        {
          id: "after-compaction",
          message: "Continue after compaction",
          status: "pending",
        },
      ],
    });
    expect(mocks.prompt).not.toHaveBeenCalled();

    mocks.eventSubscriber?.({ type: "compaction_end" });
    await vi.waitFor(() => {
      expect(mocks.prompt).toHaveBeenCalledWith(
        "Continue after compaction",
        undefined,
        { clientMessageId: "after-compaction" },
      );
    });
    await vi.waitFor(() => {
      expect(runtime.snapshot().queuedMessages).toEqual([]);
    });
    await registry.stopAll();
  });

  it("acknowledges a manual compaction once it starts and queues prompts behind it", async () => {
    const registry = new AgentRuntimeRegistry({
      resolveImages: async () => [],
      saveQueuedMessages: mocks.saveQueue,
    });
    const runtime = await registry.getOrStart({
      connectionId: "connection",
      workspaceId: "workspace",
      provider: "omp",
      target: { transport: "local" },
      executable: "omp",
      cwd: "/workspace",
      sessionId: "session",
      providerSessionId: "provider-session",
      providerSessionPath: "/sessions/provider-session.jsonl",
      launchConfig: {},
    });
    let finishCompaction!: (result: unknown) => void;
    mocks.compact.mockImplementation(() => {
      mocks.eventSubscriber?.({ type: "compaction_start", reason: "manual" });
      return new Promise((resolve) => {
        finishCompaction = resolve;
      });
    });

    await expect(runtime.command({ type: "compact" })).resolves.toBeUndefined();
    expect(mocks.compact).toHaveBeenCalledWith(undefined);
    expect(runtime.snapshot()).toMatchObject({
      status: "running",
      state: { isCompacting: true },
    });

    await runtime.command(
      { type: "queue", message: "Continue after compaction" },
      "after-compaction",
    );
    expect(runtime.snapshot().queuedMessages).toMatchObject([
      { id: "after-compaction", status: "pending" },
    ]);
    expect(mocks.prompt).not.toHaveBeenCalled();

    finishCompaction({ tokensBefore: 42_000 });
    mocks.eventSubscriber?.({ type: "compaction_end" });
    await vi.waitFor(() => {
      expect(mocks.prompt).toHaveBeenCalledWith(
        "Continue after compaction",
        undefined,
        { clientMessageId: "after-compaction" },
      );
    });
    expect(runtime.snapshot().error).toBeUndefined();
    await registry.stopAll();
  });

  it("rejects a compaction the provider refuses and reports one that fails after starting", async () => {
    const registry = new AgentRuntimeRegistry({
      resolveImages: async () => [],
      saveQueuedMessages: mocks.saveQueue,
    });
    const runtime = await registry.getOrStart({
      connectionId: "connection",
      workspaceId: "workspace",
      provider: "omp",
      target: { transport: "local" },
      executable: "omp",
      cwd: "/workspace",
      sessionId: "session",
      providerSessionId: "provider-session",
      providerSessionPath: "/sessions/provider-session.jsonl",
      launchConfig: {},
    });
    const events: unknown[] = [];
    runtime.subscribe((envelope) => events.push(envelope));

    mocks.compact.mockRejectedValueOnce(new Error("Context compaction is already running."));
    await expect(runtime.command({ type: "compact" })).rejects.toThrow(
      "Context compaction is already running.",
    );
    expect(runtime.snapshot().error).toBeUndefined();

    let failCompaction!: (error: Error) => void;
    mocks.compact.mockImplementationOnce(() => {
      mocks.eventSubscriber?.({ type: "compaction_start", reason: "manual" });
      return new Promise((_resolve, reject) => {
        failCompaction = reject;
      });
    });
    await expect(runtime.command({ type: "compact", customInstructions: "Keep names" })).resolves.toBeUndefined();
    expect(mocks.compact).toHaveBeenLastCalledWith("Keep names");
    failCompaction(new Error("Summarizer unavailable."));
    await vi.waitFor(() => {
      expect(runtime.snapshot().error).toBe("Summarizer unavailable.");
    });
    expect(events).toContainEqual(
      expect.objectContaining({
        type: "runtime_event",
        data: { type: "rpc_error", command: "compact", error: "Summarizer unavailable." },
      }),
    );
    mocks.eventSubscriber?.({ type: "compaction_end", error: "Summarizer unavailable." });
    await vi.waitFor(() => {
      expect(runtime.snapshot().status).toBe("idle");
    });
    await registry.stopAll();
  });

  it("marks a queued prompt uncertain when the provider call rejects", async () => {
    mocks.prompt.mockRejectedValueOnce(new Error("transport disconnected"));
    const registry = new AgentRuntimeRegistry({
      resolveImages: async () => [],
      loadQueuedMessages: () => [
        {
          id: "queued-message",
          message: "Continue the task",
          status: "pending",
        },
      ],
      saveQueuedMessages: mocks.saveQueue,
    });
    const runtime = await registry.getOrStart({
      connectionId: "connection",
      workspaceId: "workspace",
      provider: "pi",
      target: { transport: "local" },
      executable: "pi",
      cwd: "/workspace",
      sessionId: "session",
      providerSessionId: "provider-session",
      providerSessionPath: "/sessions/provider-session.jsonl",
      launchConfig: {},
    });

    await vi.waitFor(() => expect(mocks.prompt).toHaveBeenCalledOnce());
    await vi.waitFor(() => {
      expect(runtime.snapshot().queuedMessages).toEqual([
        expect.objectContaining({
          id: "queued-message",
          status: "uncertain",
        }),
      ]);
    });
    await Promise.resolve();
    expect(mocks.prompt).toHaveBeenCalledOnce();

    await runtime.command({
      type: "remove_queued_message",
      id: "queued-message",
    });
    expect(runtime.snapshot().queuedMessages).toEqual([]);
    await registry.stopAll();
  });

  it.each([
    "an identical user message without a submission ID",
    "a terminal event without a submission ID",
  ])(
    "keeps a queued prompt uncertain when %s precedes a transport rejection",
    async (eventKind) => {
      mocks.prompt.mockImplementationOnce(async () => {
        if (eventKind.startsWith("an identical")) {
          mocks.eventSubscriber?.({
            type: "message_start",
            message: {
              id: "provider-message",
              role: "user",
              content: "Continue the task",
            },
          });
        } else {
          mocks.eventSubscriber?.({ type: "agent_end", messages: [] });
        }
        throw new Error("transport disconnected after ambiguous provider event");
      });
      const registry = new AgentRuntimeRegistry({
        resolveImages: async () => [],
        loadQueuedMessages: () => [
          {
            id: "queued-message",
            message: "Continue the task",
            status: "pending",
          },
        ],
        saveQueuedMessages: mocks.saveQueue,
      });
      const runtime = await registry.getOrStart({
        connectionId: "connection",
        workspaceId: "workspace",
        provider: "pi",
        target: { transport: "local" },
        executable: "pi",
        cwd: "/workspace",
        sessionId: "session",
        providerSessionId: "provider-session",
        providerSessionPath: "/sessions/provider-session.jsonl",
      launchConfig: {},
      });

      await vi.waitFor(() => {
        expect(runtime.snapshot().queuedMessages).toEqual([
          expect.objectContaining({
            id: "queued-message",
            status: "uncertain",
          }),
        ]);
      });
      expect(mocks.prompt).toHaveBeenCalledOnce();
      expect(mocks.saveQueue).not.toHaveBeenCalledWith("session", []);

      mocks.eventSubscriber?.({ type: "agent_end", messages: [] });
      await vi.waitFor(() => expect(runtime.snapshot().status).toBe("idle"));
      expect(mocks.prompt).toHaveBeenCalledOnce();
      expect(runtime.snapshot().queuedMessages).toEqual([
        expect.objectContaining({
          id: "queued-message",
          status: "uncertain",
        }),
      ]);
      expect(mocks.saveQueue).not.toHaveBeenCalledWith("session", []);
      await registry.stopAll();
    },
  );

  it("keeps a queued prompt pending when preparation fails before provider invocation", async () => {
    const registry = new AgentRuntimeRegistry({
      resolveImages: async () => {
        throw new Error("attachment disappeared");
      },
      loadQueuedMessages: () => [
        {
          id: "queued-message",
          message: "",
          images: [
            {
              uploadId: "11111111-1111-4111-8111-111111111111",
              filename: "screen.png",
              mediaType: "image/png",
            },
          ],
          status: "pending",
        },
      ],
      saveQueuedMessages: mocks.saveQueue,
    });
    const runtime = await registry.getOrStart({
      connectionId: "connection",
      workspaceId: "workspace",
      provider: "pi",
      target: { transport: "local" },
      executable: "pi",
      cwd: "/workspace",
      sessionId: "session",
      providerSessionId: "provider-session",
      providerSessionPath: "/sessions/provider-session.jsonl",
      launchConfig: {},
    });

    await vi.waitFor(() => {
      expect(mocks.saveQueue).toHaveBeenLastCalledWith("session", [
        expect.objectContaining({
          id: "queued-message",
          status: "pending",
        }),
      ]);
    });
    expect(mocks.prompt).not.toHaveBeenCalled();
    expect(runtime.snapshot().queuedMessages).toEqual([
      expect.objectContaining({ id: "queued-message", status: "pending" }),
    ]);
    await registry.stopAll();
  });

  it("marks a queued steer uncertain when the provider call rejects", async () => {
    const registry = new AgentRuntimeRegistry({
      resolveImages: async () => [],
    });
    const runtime = await registry.getOrStart({
      connectionId: "connection",
      workspaceId: "workspace",
      provider: "codex",
      target: { transport: "local" },
      executable: "codex",
      cwd: "/workspace",
      sessionId: "session",
      providerSessionId: "provider-session",
      providerSessionPath: "/sessions/provider-session.jsonl",
      launchConfig: {},
    });

    await runtime.command(
      { type: "prompt", message: "Start the task" },
      "initial-message",
    );
    await runtime.command(
      { type: "queue", message: "Try this approach" },
      "queued-message",
    );
    mocks.steer.mockRejectedValueOnce(new Error("Provider rejected steer"));

    await expect(
      runtime.command({
        type: "steer_queued_message",
        id: "queued-message",
      }),
    ).rejects.toThrow("Provider rejected steer");
    expect(runtime.snapshot().queuedMessages).toEqual([
      expect.objectContaining({
        id: "queued-message",
        status: "uncertain",
      }),
    ]);
    expect(
      runtime
        .snapshot()
        .messages.some(
          (message) =>
            message &&
            typeof message === "object" &&
            Reflect.get(message, "overtchatSubmissionId") ===
              "queued-message",
        ),
    ).toBe(false);
    await runtime.command({
      type: "remove_queued_message",
      id: "queued-message",
    });
    expect(runtime.snapshot().queuedMessages).toEqual([]);
    await registry.stopAll();
  });

  describe("directory status", () => {
    async function startCodex(provider: AgentProviderId = "codex") {
      const registry = new AgentRuntimeRegistry({
        resolveImages: async () => [],
      });
      const runtime = await registry.getOrStart({
        connectionId: "connection",
        workspaceId: "workspace",
        provider,
        target: { transport: "local" },
        executable: provider,
        cwd: "/workspace",
        sessionId: "session",
        providerSessionId: "provider-session",
        providerSessionPath: "/sessions/provider-session.jsonl",
        launchConfig: {},
      });
      return { registry, runtime };
    }

    it("reports a completed turn with a preview of the reply", async () => {
      const { registry, runtime } = await startCodex();
      expect(runtime.directoryStatus()).toEqual({
        runtimeStatus: "idle",
        turnStartedAt: null,
        attention: null,
        lastTurn: null,
      });

      await runtime.command({ type: "prompt", message: "Fix it" }, "message");
      const { turnStartedAt } = runtime.directoryStatus();
      expect(runtime.directoryStatus()).toMatchObject({
        runtimeStatus: "running",
        turnStartedAt: expect.any(Number),
      });
      mocks.eventSubscriber?.({ type: "agent_start" });
      mocks.eventSubscriber?.({
        type: "message_end",
        message: {
          role: "assistant",
          content: [{ type: "text", text: "Fixed the **flaky** test." }],
        },
      });
      mocks.eventSubscriber?.({ type: "agent_end", messages: [] });

      await vi.waitFor(() =>
        expect(runtime.directoryStatus().lastTurn).toMatchObject({
          outcome: "completed",
          startedAt: turnStartedAt,
          preview: "Fixed the flaky test.",
        }),
      );
      expect(runtime.directoryStatus()).toMatchObject({
        runtimeStatus: "idle",
        turnStartedAt: null,
      });
      await registry.stopAll();
    });

    it("keeps a mid-turn provider error after settling clears it", async () => {
      const { registry, runtime } = await startCodex();
      await runtime.command({ type: "prompt", message: "Fix it" }, "message");
      mocks.eventSubscriber?.({ type: "agent_start" });
      mocks.eventSubscriber?.({
        type: "rpc_error",
        command: "prompt",
        error: "Rate limit reached",
      });
      mocks.eventSubscriber?.({ type: "agent_end", messages: [] });

      await vi.waitFor(() =>
        expect(runtime.directoryStatus().lastTurn).toMatchObject({
          outcome: "failed",
          error: "Rate limit reached",
        }),
      );
      expect(runtime.snapshot().error).toBeUndefined();
      await registry.stopAll();
    });

    it("fails a turn whose end the provider reports as failed", async () => {
      const { registry, runtime } = await startCodex();
      await runtime.command({ type: "prompt", message: "Fix it" }, "message");
      mocks.eventSubscriber?.({ type: "agent_start" });
      mocks.eventSubscriber?.({ type: "turn_end", status: "failed" });
      mocks.eventSubscriber?.({ type: "agent_end", messages: [] });

      await vi.waitFor(() =>
        expect(runtime.directoryStatus().lastTurn?.outcome).toBe("failed"),
      );
      await registry.stopAll();
    });

    it("reports a user abort as stopped", async () => {
      const { registry, runtime } = await startCodex();
      await runtime.command({ type: "prompt", message: "Fix it" }, "message");
      await runtime.command({ type: "abort" });

      expect(runtime.directoryStatus().lastTurn).toMatchObject({
        outcome: "stopped",
      });
      await registry.stopAll();
    });

    it("reports a stop as stopped when the provider settles after acknowledging it", async () => {
      const { registry, runtime } = await startCodex("opencode");
      await runtime.command({ type: "prompt", message: "Fix it" }, "message");
      mocks.eventSubscriber?.({ type: "agent_start" });
      // The provider still reports work right after acknowledging the abort.
      mocks.getState.mockResolvedValueOnce({
        isStreaming: true,
        sessionId: "provider-session",
        sessionFile: "/sessions/provider-session.jsonl",
      });
      await runtime.command({ type: "abort" });
      expect(runtime.directoryStatus().runtimeStatus).toBe("running");

      mocks.eventSubscriber?.({ type: "agent_end", messages: [] });
      await vi.waitFor(() =>
        expect(runtime.directoryStatus().lastTurn?.outcome).toBe("stopped"),
      );
      await registry.stopAll();
    });

    it("summarizes a pending approval until it resolves", async () => {
      const { registry, runtime } = await startCodex();
      await runtime.command({ type: "prompt", message: "Fix it" }, "message");
      mocks.eventSubscriber?.({
        type: "interaction_request",
        id: "approval",
        method: "select",
        title: "Allow Bash?",
        approvalKind: "tool",
        toolDetail: { type: "shell", command: "npm ci" },
      });
      expect(runtime.directoryStatus().attention).toEqual({
        kind: "approval",
        id: "approval",
        requestedAt: expect.any(Number),
        title: "Allow Bash",
        detail: "npm ci",
      });

      mocks.eventSubscriber?.({ type: "interaction_resolved", id: "approval" });
      expect(runtime.directoryStatus().attention).toBeNull();
      await registry.stopAll();
    });
  });

  it("stops the active turn without starting a replacement prompt", async () => {
    const registry = new AgentRuntimeRegistry({
      resolveImages: async () => [],
    });
    const runtime = await registry.getOrStart({
      connectionId: "connection",
      workspaceId: "workspace",
      provider: "codex",
      target: { transport: "local" },
      executable: "codex",
      cwd: "/workspace",
      sessionId: "session",
      providerSessionId: "provider-session",
      providerSessionPath: "/sessions/provider-session.jsonl",
      launchConfig: {},
    });

    await runtime.command(
      { type: "prompt", message: "Start the task" },
      "initial-message",
    );
    await runtime.command({ type: "abort" });

    expect(mocks.abort).toHaveBeenCalledOnce();
    expect(mocks.prompt).toHaveBeenCalledOnce();
    expect(runtime.snapshot().status).toBe("idle");
    await registry.stopAll();
  });

  it.each(["pi", "omp"] as const)(
    "uses the shared durable queue and steering path for %s",
    async (provider) => {
      const registry = new AgentRuntimeRegistry({
        resolveImages: async () => [],
      });
      const runtime = await registry.getOrStart({
        connectionId: "connection",
        workspaceId: "workspace",
        provider,
        target: { transport: "local" },
        executable: provider,
        cwd: "/workspace",
        sessionId: `session-${provider}`,
        providerSessionId: "provider-session",
        providerSessionPath: "/sessions/provider-session.jsonl",
      launchConfig: {},
      });

      await runtime.command(
        { type: "prompt", message: "Start the task" },
        `initial-${provider}`,
      );
      await runtime.command(
        { type: "queue", message: "Replace the approach" },
        `queued-${provider}`,
      );
      await runtime.command({
        type: "steer_queued_message",
        id: `queued-${provider}`,
      });

      expect(mocks.steer).toHaveBeenCalledWith(
        "Replace the approach",
        undefined,
        { clientMessageId: `queued-${provider}` },
      );
      expect(runtime.snapshot().provider).toBe(provider);
      expect(runtime.snapshot().queuedMessages).toEqual([]);
      await registry.stopAll();
    },
  );

  it("keeps a replacement queued when cancellation fails, without submitting it", async () => {
    mocks.abort.mockRejectedValueOnce(new Error("Cancellation failed"));
    const registry = new AgentRuntimeRegistry({ resolveImages: async () => [] });
    try {
      const runtime = await registry.getOrStart({
        connectionId: "connection",
        workspaceId: "workspace",
        provider: "hermes",
        target: { transport: "local" },
        executable: "hermes",
        cwd: "/workspace",
        sessionId: "session",
        providerSessionId: "provider-session",
        providerSessionPath: "provider-session",
        launchConfig: {},
      });
      await runtime.command({ type: "prompt", message: "Original" }, "original");
      await runtime.command({ type: "queue", message: "Correction" }, "correction");
      await expect(
        runtime.command({ type: "steer_queued_message", id: "correction" }),
      ).rejects.toThrow("Cancellation failed");
      expect(mocks.prompt).toHaveBeenCalledTimes(1);
      expect(mocks.steer).not.toHaveBeenCalled();
      expect(runtime.snapshot().queuedMessages).toEqual([
        expect.objectContaining({ id: "correction", status: "pending" }),
      ]);
    } finally {
      await registry.stopAll();
    }
  });

  it("publishes one canonical user message when a provider echoes before accepting", async () => {
    mocks.prompt.mockImplementation(async (_message, _images, options) => {
      mocks.eventSubscriber?.({
        type: "message_start",
        message: {
          id: "provider-message",
          role: "user",
          content: "Continue the task",
          timestamp: 123,
          overtchatSubmissionId: options?.clientMessageId,
        },
      });
      return { accepted: true };
    });
    const registry = new AgentRuntimeRegistry({
      resolveImages: async () => [],
    });
    const runtime = await registry.getOrStart({
      connectionId: "connection",
      workspaceId: "workspace",
      provider: "codex",
      target: { transport: "local" },
      executable: "codex",
      cwd: "/workspace",
      sessionId: "session",
      providerSessionId: "provider-session",
      providerSessionPath: "/sessions/provider-session.jsonl",
      launchConfig: {},
    });

    await runtime.command(
      { type: "prompt", message: "Continue the task" },
      "client-message",
    );

    expect(runtime.snapshot().messages).toEqual([
      {
        id: "provider-message",
        role: "user",
        content: "Continue the task",
        timestamp: expect.any(Number),
        overtchatProviderTimestamp: 123,
        overtchatSubmissionId: "client-message",
      },
    ]);
    await registry.stopAll();
  });

  it("keeps submitted image presentation when a turn settles", async () => {
    mocks.getState.mockResolvedValue({
      isStreaming: false,
      sessionId: "provider-session",
      sessionFile: "/sessions/provider-session.jsonl",
      model: { provider: "codex", id: "gpt-5" },
    });
    mocks.getAvailableModels.mockResolvedValue([
      {
        provider: "codex",
        id: "gpt-5",
        name: "GPT-5",
        input: ["text", "image"],
      },
    ]);
    mocks.getMessages
      .mockResolvedValueOnce({ messages: [] })
      .mockResolvedValueOnce({
        messages: [
          {
            id: "provider-message",
            role: "user",
            content: [
              { type: "text", text: "Inspect this" },
              { data: "aW1hZ2U=", mimeType: "image/png" },
            ],
            timestamp: 200,
          },
        ],
      });
    mocks.prompt.mockImplementation(async (_message, _images, options) => {
      mocks.eventSubscriber?.({
        type: "message_start",
        message: {
          id: "provider-message",
          role: "user",
          content: [
            { type: "text", text: "Inspect this" },
            { data: "aW1hZ2U=", mimeType: "image/png" },
          ],
          timestamp: 200,
          overtchatSubmissionId: options?.clientMessageId,
        },
      });
      return { accepted: true };
    });
    const registry = new AgentRuntimeRegistry({
      resolveImages: async () => [
        {
          uploadId: "11111111-1111-4111-8111-111111111111",
          filename: "screen.png",
          mediaType: "image/png",
          data: "aW1hZ2U=",
        },
      ],
    });
    const runtime = await registry.getOrStart({
      connectionId: "connection",
      workspaceId: "workspace",
      provider: "codex",
      target: { transport: "local" },
      executable: "codex",
      cwd: "/workspace",
      sessionId: "session",
      providerSessionId: "provider-session",
      providerSessionPath: "/sessions/provider-session.jsonl",
      launchConfig: {},
    });

    await runtime.command(
      {
        type: "prompt",
        message: "Inspect this",
        images: [
          {
            uploadId: "11111111-1111-4111-8111-111111111111",
            filename: "screen.png",
            mediaType: "image/png",
          },
        ],
      },
      "client-message",
    );
    const submitted = runtime.snapshot().messages[0] as Record<string, unknown>;

    mocks.eventSubscriber?.({ type: "agent_end", messages: [] });
    await runtime.refreshState();
    expect(mocks.getMessages).toHaveBeenCalledOnce();

    expect(runtime.snapshot().messages).toEqual([
      {
        id: "provider-message",
        role: "user",
        content: submitted.content,
        timestamp: submitted.timestamp,
        overtchatProviderTimestamp: 200,
        overtchatSubmissionId: "client-message",
      },
    ]);
    await registry.stopAll();
  });

  it("keeps an acknowledged prompt when the transport rejects afterward", async () => {
    mocks.prompt.mockImplementation(async (_message, _images, options) => {
      mocks.eventSubscriber?.({
        type: "message_start",
        message: {
          id: "provider-message",
          role: "user",
          content: "Continue the task",
          timestamp: 123,
          overtchatSubmissionId: options?.clientMessageId,
        },
      });
      throw new Error("Transport closed after provider acceptance");
    });
    const registry = new AgentRuntimeRegistry({
      resolveImages: async () => [],
    });
    const runtime = await registry.getOrStart({
      connectionId: "connection",
      workspaceId: "workspace",
      provider: "codex",
      target: { transport: "local" },
      executable: "codex",
      cwd: "/workspace",
      sessionId: "session",
      providerSessionId: "provider-session",
      providerSessionPath: "/sessions/provider-session.jsonl",
      launchConfig: {},
    });

    await expect(
      runtime.command(
        { type: "prompt", message: "Continue the task" },
        "client-message",
      ),
    ).resolves.toEqual({ accepted: true, providerAcknowledged: true });
    expect(runtime.snapshot().messages).toEqual([
      expect.objectContaining({
        id: "provider-message",
        content: "Continue the task",
        overtchatSubmissionId: "client-message",
      }),
    ]);
    expect(runtime.snapshot().error).toBeUndefined();
    await registry.stopAll();
  });

  it("removes the canonical user message when the provider rejects it", async () => {
    mocks.prompt.mockRejectedValue(new Error("Provider rejected the prompt"));
    const registry = new AgentRuntimeRegistry({
      resolveImages: async () => [],
    });
    const runtime = await registry.getOrStart({
      connectionId: "connection",
      workspaceId: "workspace",
      provider: "codex",
      target: { transport: "local" },
      executable: "codex",
      cwd: "/workspace",
      sessionId: "session",
      providerSessionId: "provider-session",
      providerSessionPath: "/sessions/provider-session.jsonl",
      launchConfig: {},
    });

    await expect(
      runtime.command(
        { type: "prompt", message: "Continue the task" },
        "client-message",
      ),
    ).rejects.toThrow("Provider rejected the prompt");
    expect(runtime.snapshot().messages).toEqual([]);
    await registry.stopAll();
  });

  it("reconciles a native steering echo with the canonical steer message", async () => {
    mocks.prompt.mockImplementation(async (_message, _images, options) => {
      mocks.eventSubscriber?.({
        type: "message_start",
        message: {
          id: "provider-prompt",
          role: "user",
          content: "Start the task",
          timestamp: 123,
          overtchatSubmissionId: options?.clientMessageId,
        },
      });
      return { accepted: true };
    });
    mocks.steer.mockImplementation(async (_message, _images, options) => {
      mocks.eventSubscriber?.({
        type: "message_start",
        message: {
          id: "provider-steer",
          role: "user",
          content: "Use the other approach",
          timestamp: 124,
          overtchatSubmissionId: options?.clientMessageId,
        },
      });
      return { accepted: true };
    });
    const registry = new AgentRuntimeRegistry({
      resolveImages: async () => [],
    });
    const runtime = await registry.getOrStart({
      connectionId: "connection",
      workspaceId: "workspace",
      provider: "codex",
      target: { transport: "local" },
      executable: "codex",
      cwd: "/workspace",
      sessionId: "session",
      providerSessionId: "provider-session",
      providerSessionPath: "/sessions/provider-session.jsonl",
      launchConfig: {},
    });

    await runtime.command(
      { type: "prompt", message: "Start the task" },
      "client-prompt",
    );
    await runtime.command(
      { type: "queue", message: "Use the other approach" },
      "client-steer",
    );
    await runtime.command({
      type: "steer_queued_message",
      id: "client-steer",
    });

    expect(runtime.snapshot().messages).toEqual([
      expect.objectContaining({
        id: "provider-prompt",
        content: "Start the task",
      }),
      expect.objectContaining({
        id: "provider-steer",
        content: "Use the other approach",
      }),
    ]);
    await registry.stopAll();
  });

  it("keeps the connector snapshot in canonical turn order after a steer race", async () => {
    const registry = new AgentRuntimeRegistry({
      resolveImages: async () => [],
    });
    const runtime = await registry.getOrStart({
      connectionId: "connection",
      workspaceId: "workspace",
      provider: "codex",
      target: { transport: "local" },
      executable: "codex",
      cwd: "/workspace",
      sessionId: "session",
      providerSessionId: "provider-session",
      providerSessionPath: "/sessions/provider-session.jsonl",
      launchConfig: {},
    });

    await runtime.command(
      { type: "prompt", message: "write a paragraph on overtchat" },
      "client-prompt",
    );
    await runtime.command(
      { type: "queue", message: "2 more now" },
      "client-steer",
    );
    await runtime.command({
      type: "steer_queued_message",
      id: "client-steer",
    });
    mocks.eventSubscriber?.({
      type: "overtchat_turn_update",
      turnId: "turn-1",
      messages: [
        {
          id: "turn-1:user:0",
          role: "user",
          content: "write a paragraph on overtchat",
          overtchatSubmissionId: "client-prompt",
          overtchatTurnId: "turn-1",
        },
        {
          id: "assistant-1",
          role: "assistant",
          content: [{ type: "text", text: "First paragraph" }],
          overtchatTurnId: "turn-1",
        },
        {
          id: "turn-1:user:1",
          role: "user",
          content: "2 more now",
          overtchatSubmissionId: "client-steer",
          overtchatTurnId: "turn-1",
        },
        {
          id: "assistant-2",
          role: "assistant",
          content: [{ type: "text", text: "Two more paragraphs" }],
          overtchatTurnId: "turn-1",
        },
        {
          id: "turn-1:footer",
          role: "turnFooter",
          content: "First paragraph\n\nTwo more paragraphs",
          overtchatTurnId: "turn-1",
        },
      ],
    });

    expect(
      runtime.snapshot().messages.map((message) =>
        message && typeof message === "object"
          ? [Reflect.get(message, "role"), Reflect.get(message, "id")]
          : null,
      ),
    ).toEqual([
      ["user", "turn-1:user:0"],
      ["assistant", "assistant-1"],
      ["user", "turn-1:user:1"],
      ["assistant", "assistant-2"],
      ["turnFooter", "turn-1:footer"],
    ]);
    await registry.stopAll();
  });

  it("keeps an acknowledged steer when the transport rejects afterward", async () => {
    mocks.steer.mockImplementation(async (_message, _images, options) => {
      mocks.eventSubscriber?.({
        type: "overtchat_turn_update",
        turnId: "turn-1",
        messages: [
          {
            id: "provider-steer",
            role: "user",
            content: "Use the other approach",
            timestamp: 124,
            overtchatSubmissionId: options?.clientMessageId,
            overtchatTurnId: "turn-1",
          },
        ],
      });
      throw new Error("Transport closed after provider acceptance");
    });
    const registry = new AgentRuntimeRegistry({
      resolveImages: async () => [],
    });
    const runtime = await registry.getOrStart({
      connectionId: "connection",
      workspaceId: "workspace",
      provider: "codex",
      target: { transport: "local" },
      executable: "codex",
      cwd: "/workspace",
      sessionId: "session",
      providerSessionId: "provider-session",
      providerSessionPath: "/sessions/provider-session.jsonl",
      launchConfig: {},
    });

    await runtime.command(
      { type: "prompt", message: "Start the task" },
      "client-prompt",
    );
    await expect(
      runtime
        .command(
          { type: "queue", message: "Use the other approach" },
          "client-steer",
        )
        .then(() =>
          runtime.command({
            type: "steer_queued_message",
            id: "client-steer",
          }),
        ),
    ).resolves.toEqual({ accepted: true, providerAcknowledged: true });
    expect(runtime.snapshot().messages).toEqual([
      expect.objectContaining({ content: "Start the task" }),
      expect.objectContaining({
        id: "provider-steer",
        content: "Use the other approach",
        overtchatSubmissionId: "client-steer",
      }),
    ]);
    expect(runtime.snapshot().error).toBeUndefined();
    await registry.stopAll();
  });

  it("does not consume a private sequence when another subscriber joins", async () => {
    const registry = new AgentRuntimeRegistry({
        resolveImages: async () => [],
      });
    const runtime = await registry.getOrStart({
      connectionId: "connection",
      workspaceId: "workspace",
      provider: "codex",
      target: { transport: "local" },
      executable: "codex",
      cwd: "/workspace",
      sessionId: "session",
      providerSessionId: "provider-session",
      providerSessionPath: "/sessions/provider-session.jsonl",
      launchConfig: {},
    });
    const first: number[] = [];
    const second: number[] = [];
    const unsubscribeFirst = runtime.subscribe((event) => {
      first.push(event.sequence);
    });
    mocks.eventSubscriber?.({
      type: "overtchat_status",
      status: "running",
      startedAt: 1,
    });
    const unsubscribeSecond = runtime.subscribe((event) => {
      second.push(event.sequence);
    });
    mocks.eventSubscriber?.({
      type: "overtchat_status",
      status: "idle",
      startedAt: null,
    });

    expect(first).toEqual([1, 2]);
    expect(second).toEqual([1, 2]);
    unsubscribeFirst();
    unsubscribeSecond();
    await registry.stopAll();
  });

  it("stamps provider events once before updating state and publishing", async () => {
    const registry = new AgentRuntimeRegistry({
        resolveImages: async () => [],
      });
    const runtime = await registry.getOrStart({
      connectionId: "connection",
      workspaceId: "workspace",
      provider: "codex",
      target: { transport: "local" },
      executable: "codex",
      cwd: "/workspace",
      sessionId: "session",
      providerSessionId: "provider-session",
      providerSessionPath: "/sessions/provider-session.jsonl",
      launchConfig: {},
    });
    const observed: Array<Record<string, unknown>> = [];
    runtime.observe((envelope) => {
      if (envelope.type === "runtime_event") observed.push(envelope.data);
    });
    const providerEvent: AgentRuntimeEvent = {
      type: "command_output",
      text: "Current model: GPT-5.6",
    };

    mocks.eventSubscriber?.(providerEvent);

    const recordedAt = observed[0]?.overtchatRecordedAt;
    expect(recordedAt).toEqual(expect.any(Number));
    expect(runtime.snapshot().messages).toEqual([
      expect.objectContaining({
        role: "custom",
        content: "Current model: GPT-5.6",
        timestamp: recordedAt,
      }),
    ]);
    expect(providerEvent).not.toHaveProperty("overtchatRecordedAt");
    await registry.stopAll();
  });

  it("resets synchronization when the cursor is from another epoch or ahead", async () => {
    const registry = new AgentRuntimeRegistry({
        resolveImages: async () => [],
      });
    const runtime = await registry.getOrStart({
      connectionId: "connection",
      workspaceId: "workspace",
      provider: "codex",
      target: { transport: "local" },
      executable: "codex",
      cwd: "/workspace",
      sessionId: "session",
      providerSessionId: "provider-session",
      providerSessionPath: "/sessions/provider-session.jsonl",
      launchConfig: {},
    });
    mocks.eventSubscriber?.({
      type: "overtchat_status",
      status: "running",
      startedAt: 1,
    });
    const current = runtime.sync();
    expect(current.reset).toBe(true);
    expect(runtime.sync({ epoch: "old", sequence: 0 }).reset).toBe(true);
    expect(
      runtime.sync({
        epoch: current.cursor.epoch,
        sequence: current.cursor.sequence + 1,
      }).reset,
    ).toBe(true);
    expect(runtime.sync(current.cursor)).toEqual({
      reset: false,
      cursor: current.cursor,
      events: [],
    });
    await registry.stopAll();
  });

  it("resolves provider defaults into an explicit launch tuple", async () => {
    const registry = new AgentRuntimeRegistry({
        resolveImages: async () => [],
      });
    const created = await registry.create("session", {
      connectionId: "connection",
      workspaceId: "workspace",
      provider: "codex",
      target: { transport: "local" },
      executable: "codex",
      cwd: "/workspace",
    });

    expect(created.launchConfig).toEqual({
      model: "default-model",
      thinkingOptionId: "high",
      modeId: "auto",
    });
    expect(mocks.launches).toContainEqual(
      expect.objectContaining(created.launchConfig),
    );
    await registry.stopAll();
  });

  it("uses a connector-supplied catalog without probing the provider again", async () => {
    const resolveCatalog = vi.fn().mockResolvedValue({
      provider: "codex",
      models: [
        {
          provider: "codex",
          id: "cached-model",
          label: "Cached model",
          isDefault: true,
          api: "codex-app-server",
          baseUrl: "",
          reasoning: true,
          input: ["text"],
          contextWindow: null,
          maxTokens: null,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        },
      ],
      modes: [],
      defaultModeId: null,
    });
    const registry = new AgentRuntimeRegistry({
      resolveImages: async () => [],
      resolveCatalog,
    });

    const created = await registry.create("session", {
      connectionId: "connection",
      workspaceId: "workspace",
      provider: "codex",
      target: { transport: "local" },
      executable: "codex",
      cwd: "/workspace",
    });

    expect(resolveCatalog).toHaveBeenCalledOnce();
    expect(mocks.fetchCatalog).not.toHaveBeenCalled();
    expect(created.launchConfig.model).toBe("cached-model");
    await registry.stopAll();
  });

  it("persists live model, thinking, and mode selections into resume metadata", async () => {
    const updateSessionMetadata = vi.fn();
    const registry = new AgentRuntimeRegistry({
      resolveImages: async () => [],
      updateSessionMetadata,
    });
    const { runtime } = await registry.create("session", {
      connectionId: "connection",
      workspaceId: "workspace",
      provider: "codex",
      target: { transport: "local" },
      executable: "codex",
      cwd: "/workspace",
    });

    await runtime.command({ type: "set_model", modelId: "other/model" });
    await runtime.command({ type: "set_thinking_level", level: "low" });
    await runtime.command({ type: "set_mode", modeId: "manual" });

    expect(updateSessionMetadata).toHaveBeenLastCalledWith("session", {
      launchConfig: {
        model: "other/model",
        thinkingOptionId: "low",
        modeId: "manual",
      },
    });
    await registry.stopAll();
  });

  it("publishes live usage and prevents an older refresh overwriting the context count", async () => {
    const registry = new AgentRuntimeRegistry({
        resolveImages: async () => [],
      });
    const runtime = await registry.getOrStart({
      sessionId: "session",
      connectionId: "connection",
      workspaceId: "workspace",
      provider: "codex",
      target: { transport: "local" },
      executable: "codex",
      cwd: "/workspace",
      providerSessionId: "provider-session",
      providerSessionPath: "/sessions/provider-session.jsonl",
      launchConfig: {},
    });
    const envelopes: unknown[] = [];
    runtime.observe((envelope) => envelopes.push(envelope));
    let finish!: (value: Record<string, unknown>) => void;
    mocks.getState.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    mocks.getSessionStats.mockResolvedValue({
      ...stats,
      cost: 2,
      contextUsage: { tokens: 90000, contextWindow: 100000, percent: 90 },
    });
    const refresh = runtime.refreshState();
    mocks.eventSubscriber?.({
      type: "usage_update",
      usage: {
        contextUsage: { tokens: 12000, contextWindow: 100000, percent: 12 },
      },
    });
    expect(runtime.snapshot().stats.contextUsage?.tokens).toBe(12000);
    expect(envelopes).toContainEqual(
      expect.objectContaining({
        type: "runtime_event",
        data: expect.objectContaining({ type: "usage_update" }),
      }),
    );
    finish({ isStreaming: false });
    await refresh;
    expect(runtime.snapshot().stats.contextUsage?.tokens).toBe(12000);
    expect(runtime.snapshot().stats.cost).toBe(2);
    mocks.eventSubscriber?.({
      type: "usage_update",
      usage: { contextUsage: null },
    });
    expect(runtime.snapshot().stats.contextUsage).toBeUndefined();
    mocks.getSessionStats.mockRejectedValueOnce(
      new Error("temporary stats failure"),
    );
    await runtime.refreshState();
    expect(runtime.snapshot().stats.cost).toBe(2);
    await registry.stopAll();
  });

  it.each(["pi", "omp"] as const)(
    "polls %s usage during a turn and stops on shutdown",
    async (provider) => {
      vi.useFakeTimers();
      const registry = new AgentRuntimeRegistry({
        resolveImages: async () => [],
      });
      try {
        const runtime = await registry.getOrStart({
          sessionId: "session",
          connectionId: "connection",
          workspaceId: "workspace",
          provider,
          target: { transport: "local" },
          executable: provider,
          cwd: "/workspace",
          providerSessionId: "provider-session",
          providerSessionPath: "/sessions/provider-session.jsonl",
          launchConfig: {},
        });
        mocks.eventSubscriber?.({ type: "agent_start" });
        mocks.getSessionStats.mockResolvedValue({
          ...stats,
          contextUsage: { tokens: 12000, contextWindow: 100000, percent: 12 },
        });
        await vi.advanceTimersByTimeAsync(3000);
        expect(runtime.snapshot().stats.contextUsage?.tokens).toBe(12000);
        expect(runtime.snapshot().status).toBe("running");
        await registry.stopAll();
        const calls = mocks.getSessionStats.mock.calls.length;
        await vi.advanceTimersByTimeAsync(10000);
        expect(mocks.getSessionStats).toHaveBeenCalledTimes(calls);
      } finally {
        await registry.stopAll();
        vi.useRealTimers();
      }
    },
  );
});
