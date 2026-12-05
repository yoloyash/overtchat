import { PassThrough } from "node:stream";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  make: vi.fn(),
  acquire: vi.fn(),
}));

vi.mock("@opencode/client", () => ({ OpenCode: { make: mocks.make } }));
vi.mock("@overtchat/agent-runtime/opencode/server", () => ({
  openCodeServerPool: { acquire: mocks.acquire },
}));
vi.mock("@overtchat/agent-runtime/runtime/filesystem", () => ({
  probeAgentWorkspace: vi.fn((_target, path: string) => Promise.resolve({ path })),
}));

import { listOpenCodeSessions, OpenCodeRuntimeClient } from "./client";

function modelInfo(id: string, providerID = "provider") {
  return {
    id,
    modelID: id,
    providerID,
    name: id.toUpperCase(),
    family: "test",
    capabilities: { tools: true, input: ["text"], output: ["text"] },
    variants: [{ id: "default" }, { id: "high" }],
    time: { released: 0 },
    cost: [{ input: 1, output: 2, cache: { read: 0, write: 0 } }],
    status: "active",
    enabled: true,
    limit: { context: 100_000, output: 10_000 },
  };
}

function sdkFixture() {
  const prompt = vi.fn((input: { text: string; metadata?: Record<string, unknown> }) => Promise.resolve({
    id: "msg-1",
    sessionID: "ses-1",
    time: { created: 1 },
    type: "user",
    payload: { text: input.text, metadata: input.metadata },
    delivery: "queue",
  }));
  const streams: PassThrough[] = [];
  function subscribe({ signal }: { signal: AbortSignal }, connect = true) {
    const stream = new PassThrough({ objectMode: true });
    streams.push(stream);
    signal.addEventListener("abort", () => stream.destroy(), { once: true });
    if (connect) stream.write({ type: "server.connected" });
    return stream;
  }
  function emit(type: string, data: unknown) {
    streams.at(-1)!.write({ type, data, created: Date.now() });
  }
  const session = {
    id: "ses-1",
    title: "New session",
    metadata: {},
    projectID: "proj-1",
    time: { created: 1, updated: 1 },
    model: { providerID: "provider", id: "model-a", variant: "high" },
    agent: "build",
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    location: { directory: "/workspace" },
  };
  const client = {
    event: { subscribe: vi.fn((options: { signal: AbortSignal }) => subscribe(options)) },
    location: { get: vi.fn().mockResolvedValue({ directory: "/workspace" }) },
    model: {
      list: vi.fn().mockResolvedValue({
        location: { directory: "/workspace" },
        data: [modelInfo("model-a"), modelInfo("model-b")],
      }),
      default: vi.fn().mockResolvedValue({
        location: { directory: "/workspace" },
        data: modelInfo("model-a"),
      }),
    },
    agent: {
      list: vi.fn().mockResolvedValue({
        location: { directory: "/workspace" },
        data: [
          { id: "build", name: "Build", mode: "primary", description: "Build", hidden: false },
          { id: "review", name: "Review", mode: "primary", description: "Review", hidden: false },
        ],
      }),
    },
    command: { list: vi.fn().mockResolvedValue({ location: { directory: "/workspace" }, data: [] }) },
    skill: { list: vi.fn().mockResolvedValue({ location: { directory: "/workspace" }, data: [] }) },
    plugin: { list: vi.fn().mockResolvedValue({ location: { directory: "/workspace" }, data: [{ id: "core" }] }) },
    config: {
      get: vi.fn().mockResolvedValue([
        { type: "document", info: { model: "provider/model-a", default_agent: "build" } },
      ]),
    },
    session: {
      create: vi.fn().mockResolvedValue(session),
      get: vi.fn().mockResolvedValue(session),
      active: vi.fn().mockResolvedValue({}),
      inbox: { list: vi.fn().mockResolvedValue([]) },
      message: { get: vi.fn() },
      interrupt: vi.fn().mockResolvedValue({ interrupted: true }),
      switchModel: vi.fn().mockResolvedValue(undefined),
      switchAgent: vi.fn().mockResolvedValue(undefined),
      update: vi.fn().mockResolvedValue(undefined),
      prompt,
      command: vi.fn().mockResolvedValue(undefined),
      compact: vi.fn().mockResolvedValue({}),
      revert: {
        stage: vi.fn().mockResolvedValue({}),
        commit: vi.fn().mockResolvedValue(undefined),
      },
      form: {
        list: vi.fn().mockResolvedValue([]),
        reply: vi.fn().mockResolvedValue(undefined),
        cancel: vi.fn().mockResolvedValue(undefined),
      },
    },
    permission: {
      list: vi.fn().mockResolvedValue([]),
      reply: vi.fn().mockResolvedValue(undefined),
    },
    message: { list: vi.fn().mockResolvedValue({ data: [], cursor: {} }) },
  };
  return { client, prompt, session, streams, subscribe, emit };
}

describe("OpenCode runtime client", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.acquire.mockResolvedValue({
      baseUrl: "http://127.0.0.1:4096",
      headers: { Authorization: "Basic dGVzdA==" },
      exit: new Promise(() => {}),
      release: vi.fn().mockResolvedValue(undefined),
    });
  });

  it("waits for the native event stream handshake before sending a prompt", async () => {
    const { client, prompt, emit, subscribe } = sdkFixture();
    client.event.subscribe.mockImplementation((options) => subscribe(options, false));
    mocks.make.mockReturnValue(client);
    const runtime = new OpenCodeRuntimeClient(
      { transport: "local" },
      { executable: "opencode", cwd: "/workspace" },
    );
    try {
      const sending = runtime.prompt("First prompt");
      await vi.waitFor(() => expect(client.event.subscribe).toHaveBeenCalledOnce());
      expect(prompt).not.toHaveBeenCalled();
      emit("server.connected", {});
      await sending;
      expect(prompt).toHaveBeenCalledOnce();
    } finally {
      await runtime.stop();
    }
  });

  it("reconciles an interrupted stream before accepting another prompt", async () => {
    const { client, emit, prompt, session, streams, subscribe } = sdkFixture();
    mocks.make.mockReturnValue(client);
    const runtime = new OpenCodeRuntimeClient(
      { transport: "local" },
      { executable: "opencode", cwd: "/workspace" },
    );
    const events: Array<Record<string, unknown>> = [];
    runtime.onEvent((event) => events.push(event));
    try {
      await runtime.getState();
      await runtime.prompt("First prompt"); // Neither the start nor the end reaches OvertChat.
      client.event.subscribe.mockImplementation((options) => subscribe(options, false));
      streams[0].end();
      await vi.waitFor(() => expect(client.event.subscribe).toHaveBeenCalledTimes(2));
      const sending = runtime.prompt("After reconnect");
      client.session.get.mockResolvedValue({ ...session, outcome: "succeeded" });
      client.session.form.list.mockResolvedValue([{
        id: "form-1", sessionID: "ses-1", title: "Recovered", fields: [{ key: "value", type: "string" }],
      }]);
      expect(client.session.get).not.toHaveBeenCalled();
      expect(prompt).toHaveBeenCalledTimes(1);
      emit("server.connected", {});
      await sending;
      expect(prompt).toHaveBeenCalledTimes(2);
      expect(events).toContainEqual({ type: "turn_end", status: "completed" });
      expect(events).toContainEqual(expect.objectContaining({
        type: "interaction_request", id: "opencode:form:form-1",
      }));
    } finally {
      await runtime.stop();
    }
  });

  it("checks the inbox when the prompt response is lost and doesn't send it again", async () => {
    const { client, prompt } = sdkFixture();
    mocks.make.mockReturnValue(client);
    const runtime = new OpenCodeRuntimeClient(
      { transport: "local" },
      { executable: "opencode", cwd: "/workspace" },
    );
    try {
      await runtime.getState();
      prompt.mockImplementationOnce(async (input) => {
        client.session.inbox.list.mockResolvedValue([{
          id: "msg-delivered",
          type: "user",
          time: { created: 3 },
          payload: { text: input.text, metadata: input.metadata },
        }]);
        throw new Error("response lost");
      });
      const options = { clientMessageId: "submission-1" };
      await expect(runtime.prompt("Test", [], options)).resolves.toBeUndefined();
      await expect(runtime.prompt("Test", [], options)).resolves.toBeUndefined();
      expect(prompt).toHaveBeenCalledOnce();
      expect(prompt).toHaveBeenCalledWith(expect.objectContaining({ metadata: { overtchatSubmissionId: "submission-1" } }));
      expect(client.session.update).not.toHaveBeenCalled();
      expect((await runtime.getMessages()).messages).toEqual([
        expect.objectContaining({ id: "msg-delivered", overtchatSubmissionId: "submission-1" }),
      ]);
    } finally {
      await runtime.stop();
    }
  });

  it("resumes with OpenCode's actual selection and rejects a different workspace", async () => {
    const { client, session } = sdkFixture();
    mocks.make.mockReturnValue(client);
    const launch = { executable: "opencode", cwd: "/workspace", resumeSessionId: "ses-1", model: "provider/model-b", modeId: "review" };
    const runtime = new OpenCodeRuntimeClient({ transport: "local" }, launch);
    try {
      await expect(runtime.getState()).resolves.toMatchObject({
        model: { id: "provider/model-a" }, modeId: "build", thinkingLevel: "high", isStreaming: false,
      });
      expect(client.session.switchModel).not.toHaveBeenCalled();
    } finally {
      await runtime.stop();
    }
    client.session.interrupt.mockClear();
    client.session.get.mockResolvedValue({ ...session, location: { directory: "/outside" } });
    const foreign = new OpenCodeRuntimeClient({ transport: "local" }, launch);
    await expect(foreign.getState()).rejects.toThrow("different workspace");
    expect(client.session.interrupt).not.toHaveBeenCalled();
  });

  it("waits for a cold server's model catalog instead of failing the start", async () => {
    const { client } = sdkFixture();
    client.model.list.mockResolvedValueOnce({ location: { directory: "/workspace" }, data: [] });
    mocks.make.mockReturnValue(client);
    const runtime = new OpenCodeRuntimeClient(
      { transport: "local" },
      { executable: "opencode", cwd: "/workspace" },
    );
    try {
      await expect(runtime.getState()).resolves.toMatchObject({ model: { provider: "opencode", id: "provider/model-a" } });
      expect(client.model.list.mock.calls.length).toBeGreaterThanOrEqual(2);
    } finally {
      await runtime.stop();
    }
  });

  it("waits past OpenCode's built-in models until the configured provider loads", async () => {
    const { client } = sdkFixture();
    const location = { directory: "/workspace" };
    client.model.list
      .mockResolvedValueOnce({ location, data: [] })
      .mockResolvedValueOnce({ location, data: [modelInfo("built-in", "opencode")] })
      .mockResolvedValue({ location, data: [modelInfo("built-in", "opencode"), modelInfo("model-a"), modelInfo("model-b")] });
    mocks.make.mockReturnValue(client);
    const runtime = new OpenCodeRuntimeClient(
      { transport: "local" },
      { executable: "opencode", cwd: "/workspace", model: "provider/model-a" },
    );
    try {
      await expect(runtime.getState()).resolves.toMatchObject({
        model: { provider: "opencode", id: "provider/model-a" },
      });
      expect(client.model.list.mock.calls.length).toBeGreaterThanOrEqual(3);
    } finally {
      await runtime.stop();
    }
  });

  it("switches the session model and agent on the server, and reports them locally", async () => {
    const { client, prompt } = sdkFixture();
    mocks.make.mockReturnValue(client);

    const runtime = new OpenCodeRuntimeClient(
      { transport: "local" },
      {
        executable: "opencode",
        cwd: "/workspace",
        model: "provider/model-a",
        thinkingOptionId: "high",
        modeId: "build",
      },
    );
    try {
      await runtime.getState();
      await runtime.prompt("First");
      await runtime.setModel("provider/model-b");
      await runtime.setThinkingLevel("default");
      await runtime.setMode("review");
      await runtime.steer("Steer");

      expect(prompt).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({ sessionID: "ses-1", text: "First", delivery: "queue" }),
      );
      expect(prompt).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({ sessionID: "ses-1", text: "Steer", delivery: "steer" }),
      );
      expect(client.session.switchModel).toHaveBeenCalledWith({
        sessionID: "ses-1",
        model: { providerID: "provider", id: "model-b" },
      });
      expect(client.session.switchAgent).toHaveBeenCalledWith({ sessionID: "ses-1", agent: "review" });
      await expect(runtime.getState()).resolves.toMatchObject({
        model: { provider: "opencode", id: "provider/model-b" },
        thinkingLevel: "default",
        modeId: "review",
      });
    } finally {
      await runtime.stop();
    }
  });

  it("interrupts a session before releasing its shared server and joins concurrent stops", async () => {
    const { client } = sdkFixture();
    mocks.make.mockReturnValue(client);
    let finishInterrupt!: () => void;
    client.session.interrupt.mockImplementation(
      () =>
        new Promise((resolve) => {
          finishInterrupt = () => resolve({ interrupted: true });
        }),
    );
    const lease = await mocks.acquire();
    const runtime = new OpenCodeRuntimeClient(
      { transport: "local" },
      { executable: "opencode", cwd: "/workspace" },
    );
    await runtime.getState();
    const stopping = runtime.stop();
    expect(runtime.stop()).toBe(stopping);
    await vi.waitFor(() => expect(client.session.interrupt).toHaveBeenCalledOnce());
    expect(client.session.interrupt).toHaveBeenCalledWith(
      { sessionID: "ses-1" },
      { signal: expect.any(AbortSignal) },
    );
    expect(lease.release).not.toHaveBeenCalled();
    finishInterrupt();
    await stopping;
    expect(lease.release).toHaveBeenCalledOnce();
  });

  it("releases its lease even when the provider rejects session interrupt", async () => {
    const { client } = sdkFixture();
    mocks.make.mockReturnValue(client);
    client.session.interrupt.mockRejectedValue(new Error("provider unavailable"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const lease = await mocks.acquire();
    const runtime = new OpenCodeRuntimeClient(
      { transport: "local" },
      { executable: "opencode", cwd: "/workspace" },
    );
    try {
      await runtime.getState();
      await runtime.stop();
      expect(lease.release).toHaveBeenCalledOnce();
      expect(warn).toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });

  it("bounds a stalled interrupt and still releases the server", async () => {
    const { client } = sdkFixture();
    mocks.make.mockReturnValue(client);
    client.session.interrupt.mockImplementation(() => new Promise(() => {}));
    const lease = await mocks.acquire();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const runtime = new OpenCodeRuntimeClient(
      { transport: "local" },
      { executable: "opencode", cwd: "/workspace" },
    );
    try {
      await runtime.getState();
      vi.useFakeTimers();
      const stopping = runtime.stop();
      await vi.advanceTimersByTimeAsync(2_001);
      await stopping;
      expect(lease.release).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
      warn.mockRestore();
    }
  });

  it("lists the root sessions of exactly the workspace folder", async () => {
    const release = vi.fn().mockResolvedValue(undefined);
    mocks.acquire.mockResolvedValueOnce({
      baseUrl: "http://127.0.0.1:4096",
      authHeader: "Basic dGVzdA==",
      exit: new Promise(() => {}),
      release,
    });
    const own = { id: "ses-1", title: "First", location: { directory: "/real/workspace" }, time: { created: 1, updated: 2 } };
    const list = vi.fn().mockResolvedValueOnce({
      data: [
        // A list wider than the folder must not leak into the workspace.
        { ...own, id: "ses-2", location: { directory: "/real/workspace/packages/app" } },
        { ...own, id: "ses-3", location: { directory: "/somewhere/else" } },
      ],
      cursor: { next: "next-page" },
    }).mockResolvedValueOnce({ data: [own], cursor: {} });
    mocks.make.mockReturnValue({
      // The workspace is reached through a symlink; OpenCode resolves it.
      location: { get: vi.fn().mockResolvedValue({ directory: "/real/workspace" }) },
      session: { list },
    });

    await expect(
      listOpenCodeSessions({ transport: "local" }, "opencode", "/link/workspace"),
    ).resolves.toEqual([own]);
    expect(list).toHaveBeenNthCalledWith(1, {
      directory: "/real/workspace",
      parentID: null,
      limit: 200,
      cursor: undefined,
    });
    expect(list).toHaveBeenNthCalledWith(2, {
      directory: "/real/workspace", parentID: null, limit: 200, cursor: "next-page",
    });
    expect(release).toHaveBeenCalledOnce();
  });

  it("releases the server when the session list fails", async () => {
    const release = vi.fn().mockResolvedValue(undefined);
    mocks.acquire.mockResolvedValueOnce({
      baseUrl: "http://127.0.0.1:4096",
      authHeader: "Basic dGVzdA==",
      exit: new Promise(() => {}),
      release,
    });
    mocks.make.mockReturnValue({
      location: { get: vi.fn().mockResolvedValue({ directory: "/workspace" }) },
      session: { list: vi.fn().mockRejectedValue(new Error("database is locked")) },
    });

    await expect(
      listOpenCodeSessions({ transport: "local" }, "opencode", "/workspace"),
    ).rejects.toThrow("database is locked");
    expect(release).toHaveBeenCalledOnce();
  });

  it("releases the server without starting SSE when configuration is invalid", async () => {
    const release = vi.fn().mockResolvedValue(undefined);
    mocks.acquire.mockResolvedValueOnce({
      baseUrl: "http://127.0.0.1:4096",
      authHeader: "Basic dGVzdA==",
      exit: new Promise(() => {}),
      release,
    });
    const { client } = sdkFixture();
    mocks.make.mockReturnValue(client);

    const runtime = new OpenCodeRuntimeClient(
      { transport: "local" },
      { executable: "opencode", cwd: "/workspace", model: "provider/missing" },
    );

    await expect(runtime.getState()).rejects.toThrow(
      "OpenCode did not report configured model provider/missing",
    );
    expect(client.event.subscribe).not.toHaveBeenCalled();
    expect(release).toHaveBeenCalledOnce();
  });

  it("streams text and tool events into message updates, and tracks running context usage", async () => {
    const { client, emit } = sdkFixture();
    mocks.make.mockReturnValue(client);
    const runtime = new OpenCodeRuntimeClient(
      { transport: "local" },
      { executable: "opencode", cwd: "/workspace", model: "provider/model-a" },
    );
    const events: Array<Record<string, unknown>> = [];
    runtime.onEvent((event) => events.push(event));
    try {
      await runtime.getState();
      emit("session.execution.started", { sessionID: "ses-1" });
      await vi.waitFor(() => expect(events.at(-1)).toMatchObject({ type: "turn_start" }));

      const step = { sessionID: "ses-1", assistantMessageID: "asst-1" };
      emit("session.text.started", { ...step, ordinal: 0 });
      emit("session.text.delta", { ...step, ordinal: 0, delta: "Hel" });
      emit("session.text.delta", { ...step, ordinal: 0, delta: "lo" });
      await vi.waitFor(() => expect(events.filter((event) => event.type === "message_update")).toHaveLength(3));
      const lastUpdate = events.filter((event) => event.type === "message_update").at(-1);
      expect(lastUpdate).toMatchObject({
        message: { role: "assistant", content: [{ type: "text", text: "Hello" }] },
      });

      emit("session.tool.input.started", { ...step, id: "call-1", name: "shell" });
      emit("session.tool.called", { ...step, id: "call-1", input: { command: "ls" }, executed: false });
      await vi.waitFor(() => expect(events.find((event) => event.type === "tool_execution_update")).toMatchObject({
        toolCallId: "call-1", toolName: "shell",
      }));
      emit("session.tool.success", {
        ...step,
        id: "call-1",
        content: [{ type: "text", text: "file.txt" }],
      });
      await vi.waitFor(() => expect(events.find((event) => event.type === "tool_execution_end")).toMatchObject({
        toolCallId: "call-1",
        isError: false,
      }));

      const tokens = { input: 50, output: 10, reasoning: 0, cache: { read: 0, write: 0 } };
      client.session.message.get.mockResolvedValue({
        id: "asst-1", type: "assistant", time: { created: 1, completed: 2 },
        model: { id: "model-a", providerID: "provider" }, content: [],
      });
      emit("session.usage.updated", { sessionID: "ses-1", cost: 0.01, tokens });
      emit("session.step.ended", { ...step, tokens });
      emit("session.execution.succeeded", { sessionID: "ses-1" });
      await vi.waitFor(() => expect(events.at(-1)).toMatchObject({ type: "turn_end", status: "completed" }));
      expect(events).toContainEqual(expect.objectContaining({
        type: "usage_update", usage: { contextUsage: expect.objectContaining({ tokens: 60 }) },
      }));
      expect((await runtime.getState()).isStreaming).toBe(false);
    } finally {
      await runtime.stop();
    }
  });

  it("asks and resolves a permission request through the current session", async () => {
    const { client, emit } = sdkFixture();
    mocks.make.mockReturnValue(client);
    const runtime = new OpenCodeRuntimeClient(
      { transport: "local" },
      { executable: "opencode", cwd: "/workspace" },
    );
    const events: Array<Record<string, unknown>> = [];
    runtime.onEvent((event) => events.push(event));
    try {
      await runtime.getState();
      emit("permission.asked", { sessionID: "ses-1", id: "perm-1", action: "shell.exec", resources: ["npm test"] });
      await vi.waitFor(() => expect(events).toHaveLength(1));
      const request = events.find((event) => event.type === "interaction_request")!;
      expect(request).toMatchObject({ id: "opencode:permission:perm-1", method: "select" });
      // The answer failed and OpenCode still has the request, so it stays open.
      client.permission.reply.mockRejectedValueOnce(new Error("offline"));
      client.permission.list.mockResolvedValueOnce([{ id: "perm-1", sessionID: "ses-1" }]);
      await expect(runtime.respondToInteraction(request.id as string, { value: "Allow once" })).rejects.toThrow("offline");
      expect(events.at(-1)).toBe(request);
      await runtime.respondToInteraction(request.id as string, { value: "Allow once" });
      expect(client.permission.reply).toHaveBeenLastCalledWith({
        sessionID: "ses-1", requestID: "perm-1", decision: "once",
      });
      expect(events.at(-1)).toMatchObject({ type: "interaction_resolved", id: "opencode:permission:perm-1" });
    } finally {
      await runtime.stop();
    }
  });

  it("resolves a request OpenCode dropped, and shows the next one", async () => {
    const { client, emit } = sdkFixture();
    mocks.make.mockReturnValue(client);
    const runtime = new OpenCodeRuntimeClient(
      { transport: "local" },
      { executable: "opencode", cwd: "/workspace" },
    );
    const events: Array<Record<string, unknown>> = [];
    runtime.onEvent((event) => events.push(event));
    try {
      await runtime.getState();
      emit("permission.asked", { sessionID: "ses-1", id: "perm-1", action: "shell", resources: ["npm test"] });
      await vi.waitFor(() => expect(events).toHaveLength(1));
      expect(events[0]).toMatchObject({
        id: "opencode:permission:perm-1",
        toolDetail: { type: "shell", command: "npm test" },
      });
      // An interrupted turn takes its request with it, without a reply event.
      emit("session.execution.interrupted", { sessionID: "ses-1" });
      await vi.waitFor(() => expect(events).toContainEqual(
        { type: "interaction_resolved", id: "opencode:permission:perm-1" },
      ));
      emit("permission.asked", { sessionID: "ses-1", id: "perm-2", action: "edit", resources: ["/workspace/a.ts"] });
      await vi.waitFor(() => expect(events.at(-1)).toMatchObject({
        type: "interaction_request", id: "opencode:permission:perm-2",
      }));
      expect(events.at(-1)).not.toHaveProperty("toolDetail");
      // Answering a request OpenCode no longer has closes it instead of failing.
      client.permission.reply.mockRejectedValueOnce(new Error("not found"));
      await expect(runtime.respondToInteraction("opencode:permission:perm-2", { value: "Allow once" })).resolves.toBeUndefined();
      expect(events.at(-1)).toEqual({ type: "interaction_resolved", id: "opencode:permission:perm-2" });
    } finally {
      await runtime.stop();
    }
  });

  it("reads a workspace only after its plugins have registered, and starts in the agent's ID", async () => {
    const { client } = sdkFixture();
    client.plugin.list.mockResolvedValueOnce({ location: { directory: "/workspace" }, data: [] });
    mocks.make.mockReturnValue(client);
    const runtime = new OpenCodeRuntimeClient(
      { transport: "local" },
      { executable: "opencode", cwd: "/workspace", modeId: "review" },
    );
    try {
      await expect(runtime.getState()).resolves.toMatchObject({
        modes: [expect.objectContaining({ id: "build", label: "Build" }), expect.objectContaining({ id: "review", label: "Review" })],
      });
      expect(client.plugin.list).toHaveBeenCalledTimes(2);
      for (const read of [client.model.list, client.agent.list, client.command.list]) {
        expect(client.plugin.list.mock.invocationCallOrder[1]).toBeLessThan(read.mock.invocationCallOrder[0]);
      }
      expect(client.session.create).toHaveBeenCalledWith(expect.objectContaining({ agent: "review" }));
    } finally {
      await runtime.stop();
    }
  });

  it("offers skills as slash commands and attaches one to its prompt", async () => {
    const { client, prompt } = sdkFixture();
    client.command.list.mockResolvedValue({
      location: { directory: "/workspace" },
      data: [{ name: "review", description: "Review changes" }],
    });
    client.skill.list.mockResolvedValue({
      location: { directory: "/workspace" },
      data: [
        { id: "pdf", name: "PDF", description: "Work with PDF files" },
        // A command keeps its name over a skill with the same ID.
        { id: "review", name: "Review", description: "A skill" },
      ],
    });
    mocks.make.mockReturnValue(client);
    const runtime = new OpenCodeRuntimeClient(
      { transport: "local" },
      { executable: "opencode", cwd: "/workspace" },
    );
    try {
      await expect(runtime.getCommands()).resolves.toEqual([
        { name: "review", description: "Review changes", source: "custom" },
        { name: "pdf", description: "Work with PDF files", source: "skill" },
      ]);
      await runtime.prompt("/pdf merge these", [], { clientMessageId: "skill-1" });
      expect(prompt).toHaveBeenLastCalledWith(expect.objectContaining({
        text: "@pdf merge these",
        skills: [{ id: "pdf", mention: { start: 0, end: 4, text: "@pdf" } }],
        metadata: { overtchatSubmissionId: "skill-1" },
      }));
      await runtime.prompt("/pdf", [], { clientMessageId: "skill-2" });
      expect(prompt).toHaveBeenLastCalledWith(expect.objectContaining({
        text: "Use the pdf skill.",
        skills: [{ id: "pdf" }],
      }));
      expect(client.session.command).not.toHaveBeenCalled();
      await runtime.prompt("/review now", [], { clientMessageId: "command-1" });
      expect(client.session.command).toHaveBeenCalledWith(expect.objectContaining({ name: "review", text: "now" }));
    } finally {
      await runtime.stop();
    }
  });

  it("ignores another session's form and answers its own", async () => {
    const { client, emit } = sdkFixture();
    mocks.make.mockReturnValue(client);
    const runtime = new OpenCodeRuntimeClient(
      { transport: "local" },
      { executable: "opencode", cwd: "/workspace" },
    );
    const events: Array<Record<string, unknown>> = [];
    runtime.onEvent((event) => events.push(event));
    try {
      await runtime.getState();
      emit("form.created", {
        form: { id: "foreign", sessionID: "ses-2", title: "Other", fields: [{ key: "value", type: "string" }] },
      });
      emit("form.created", {
        form: {
          id: "form-1",
          sessionID: "ses-1",
          title: "Pick a branch",
          fields: [{ key: "branch", type: "string", title: "Branch", required: true }],
        },
      });
      await vi.waitFor(() => expect(events).toHaveLength(1));
      const request = events.find((event) => event.type === "interaction_request")!;
      expect(request).toMatchObject({ id: "opencode:form:form-1", method: "form" });
      await runtime.respondToInteraction(request.id as string, { value: "main" });
      await vi.waitFor(() =>
        expect(client.session.form.reply).toHaveBeenCalledWith({
          sessionID: "ses-1",
          formID: "form-1",
          answer: { branch: "main" },
        }),
      );
    } finally {
      await runtime.stop();
    }
  });
});
