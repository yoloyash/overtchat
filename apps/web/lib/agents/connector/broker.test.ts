import { describe, expect, it, vi } from "vitest";
import type {
  AgentDaemonSessionDescriptor,
  AgentRuntimeSnapshot,
  AgentSessionDirectoryEntry,
  AgentWorkspaceGitStatus,
  HostConnectorCommand,
  HostConnectorEvent,
} from "@overtchat/agent-bridge";

vi.mock("server-only", () => ({}));
const notifications = vi.hoisted(() => ({
  notifyAgentAttention: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/notifications/sender", () => notifications);
const database = vi.hoisted(() => ({
  recordAgentSessionLastTurn: vi.fn(),
  moveAgentSessionProviderSession: vi.fn(),
  updateAgentSessionMetadata: vi.fn(),
}));
vi.mock("@/lib/db/agentConnections", () => ({
  recordAgentSessionLastTurn: database.recordAgentSessionLastTurn,
  moveAgentSessionProviderSession: database.moveAgentSessionProviderSession,
  updateAgentSessionMetadata: database.updateAgentSessionMetadata,
}));

import { HostConnectorBroker } from "./broker";

const session: AgentDaemonSessionDescriptor = {
  connectionId: "connection",
  workspaceId: "workspace",
  provider: "codex",
  target: { transport: "local", shellMode: "interactive" },
  executable: "codex",
  cwd: "/workspace",
  sessionId: "session",
  providerSessionId: "thread",
  providerSessionPath: "/thread.jsonl",
  launchConfig: {},
};

const runtimeSnapshot: AgentRuntimeSnapshot = {
  sessionId: "session",
  provider: "codex",
  capabilities: { steer: true },
  status: "idle",
  activeTurn: null,
  state: {},
  messages: [],
  models: [],
  commands: [],
  stats: {
    sessionFile: null,
    sessionId: null,
    userMessages: 0,
    assistantMessages: 0,
    toolCalls: 0,
    toolResults: 0,
    totalMessages: 0,
    tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    cost: 0,
  },
  queuedMessages: [],
};

function response(
  sequence: number,
  requestId: string,
  data: unknown,
): HostConnectorEvent {
  return {
    sequence,
    payload: { type: "response", requestId, success: true, data },
  };
}

describe("host connector daemon broker", () => {
  it("reports negotiated connector capabilities", () => {
    const broker = new HostConnectorBroker();
    expect(broker.supports("connector", "workspace-files-v1")).toBe(false);

    broker.register("connector", [], vi.fn(), ["workspace-files-v1"]);

    expect(broker.isOnline("connector")).toBe(true);
    expect(broker.supports("connector", "workspace-files-v1")).toBe(true);
    expect(broker.supports("connector", "command-wal-v1")).toBe(false);
  });

  it("knows the links a connector reports until that connector goes away", async () => {
    const broker = new HostConnectorBroker();
    const disconnect = broker.register("hub", [], vi.fn());
    broker.register("hub-2", [], vi.fn());
    const link = (
      sequence: number,
      sshAlias: string,
      state: "connecting" | "up" | "down",
      error: string | null = null,
    ): HostConnectorEvent => ({
      sequence,
      payload: { type: "machine_link", sshAlias, state, error },
    });

    expect(broker.machineLink("hub", "laptop")).toBeNull();
    await broker.acceptBatch("hub", "epoch", [
      link(1, "laptop", "connecting"),
      link(2, "desktop", "down", "No route to host."),
      link(3, "laptop", "up"),
    ]);
    await broker.acceptBatch("hub-2", "epoch-2", [link(1, "laptop", "down")]);

    expect(broker.machineLink("hub", "laptop")).toEqual({
      state: "up",
      error: null,
    });
    expect(broker.machineLink("hub", "desktop")).toEqual({
      state: "down",
      error: "No route to host.",
    });

    // Its links end with it; another connector's link of the same name stays.
    disconnect();
    expect(broker.machineLink("hub", "laptop")).toBeNull();
    expect(broker.machineLink("hub", "desktop")).toBeNull();
    expect(broker.machineLink("hub-2", "laptop")).toEqual({
      state: "down",
      error: null,
    });
  });

  it("records finished turns and republishes only meaningful changes", async () => {
    const listener = vi.fn();
    const broker = new HostConnectorBroker(0);
    broker.subscribeSessionDirectory(["session"], listener);
    broker.register("connector", ["session"], vi.fn());
    listener.mockClear();
    const attention = {
      kind: "question",
      id: "request",
      requestedAt: 5,
      title: "Route",
    } as const;
    const lastTurn = { outcome: "completed", startedAt: 1, endedAt: 4 } as const;
    const update = (
      sequence: number,
      session: Omit<AgentSessionDirectoryEntry, "sessionId">,
    ) =>
      broker.acceptBatch("connector", "daemon-epoch", [
        {
          sequence,
          payload: {
            type: "session_update",
            session: { sessionId: "session", ...session },
          },
        },
      ]);

    await update(1, { runtimeStatus: "running", turnStartedAt: 3, attention, lastTurn });
    await update(2, {
      runtimeStatus: "running",
      turnStartedAt: 3,
      attention: { ...attention },
      lastTurn: { ...lastTurn },
    });
    await update(3, { runtimeStatus: "running", turnStartedAt: 3, attention: null, lastTurn });

    expect(listener.mock.calls.map(([event]) => event.session.attention)).toEqual([
      attention,
      null,
    ]);
    expect(broker.sessionDirectoryEntry("session")).toMatchObject({ lastTurn });
    expect(database.recordAgentSessionLastTurn).toHaveBeenCalledWith("session", lastTurn);
  });

  it("moves a session to the provider session its connector reports", async () => {
    const broker = new HostConnectorBroker(0);
    const disconnect = broker.register("connector", ["session"], vi.fn());
    await broker.acceptBatch("connector", "daemon-epoch", [
      {
        sequence: 1,
        payload: {
          type: "session_metadata",
          sessionId: "session",
          patch: {
            providerSessionId: "continued",
            providerSessionPath: "/sessions/continued.jsonl",
          },
        },
      },
      {
        sequence: 2,
        payload: { type: "session_metadata", sessionId: "session", patch: { name: "Title" } },
      },
    ]);

    // Scoped to the reporting connector, which the database checks owns it.
    expect(database.moveAgentSessionProviderSession.mock.calls).toEqual([
      [
        "connector",
        "session",
        { providerSessionId: "continued", providerSessionPath: "/sessions/continued.jsonl" },
      ],
    ]);
    expect(database.updateAgentSessionMetadata.mock.calls).toEqual([
      ["session", {}],
      ["session", { name: "Title" }],
    ]);
    disconnect();
  });

  it("projects the global session directory without a detail subscription", async () => {
    const listener = vi.fn();
    const broker = new HostConnectorBroker(0);
    const unsubscribe = broker.subscribeSessionDirectory(["session"], listener);
    const disconnect = broker.register(
      "connector",
      ["session"],
      vi.fn(),
    );

    expect(listener).toHaveBeenCalledWith({
      type: "snapshot",
      sessions: [{ sessionId: "session", runtimeStatus: "idle" }],
    });
    await broker.acceptBatch("connector", "daemon-epoch", [
      {
        sequence: 1,
        payload: {
          type: "session_directory",
          sessions: [
            { sessionId: "session", runtimeStatus: "running" },
            { sessionId: "unowned", runtimeStatus: "running" },
          ],
        },
      },
    ]);

    expect(broker.runtimeStatusForSession("session")).toBe("running");
    expect(broker.runtimeStatusForSession("unowned")).toBe("idle");
    expect(listener).toHaveBeenLastCalledWith({
      type: "update",
      session: { sessionId: "session", runtimeStatus: "running" },
    });
    const reconnectListener = vi.fn();
    const unsubscribeReconnect = broker.subscribeSessionDirectory(["session"], reconnectListener);
    expect(reconnectListener).toHaveBeenCalledWith({
      type: "snapshot",
      sessions: [{ sessionId: "session", runtimeStatus: "running" }],
    });
    unsubscribeReconnect();
    disconnect();
    await vi.waitFor(() => {
      expect(broker.runtimeStatusForSession("session")).toBe("exited");
    });
    expect(listener).toHaveBeenLastCalledWith({
      type: "update",
      session: {
        sessionId: "session",
        runtimeStatus: "exited",
        turnStartedAt: null,
        attention: null,
      },
    });
    unsubscribe();
    await broker.acceptBatch("connector", "daemon-epoch", [
      {
        sequence: 2,
        payload: {
          type: "session_update",
          session: { sessionId: "session", runtimeStatus: "idle" },
        },
      },
    ]);
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it("stops a connector's work for workspaces that moved and ignores its reports", async () => {
    const commands: HostConnectorCommand[] = [];
    const broker = new HostConnectorBroker(0);
    broker.register("server", ["moved", "kept"], (command) =>
      commands.push(command),
    );
    await broker.acceptBatch("server", "daemon-epoch", [
      {
        sequence: 1,
        payload: {
          type: "session_directory",
          sessions: [
            { sessionId: "moved", runtimeStatus: "running" },
            { sessionId: "kept", runtimeStatus: "running" },
          ],
        },
      },
    ]);

    const released = broker.releaseWorkspaces("server", {
      workspaceIds: ["workspace"],
      sessionIds: ["moved"],
    });
    const request = commands.at(-1);
    expect(request).toMatchObject({
      type: "request",
      request: { type: "stop_workspace", workspaceId: "workspace" },
    });
    if (request?.type !== "request") throw new Error("missing request");
    expect(broker.runtimeStatusForSession("moved")).toBe("idle");
    await broker.acceptBatch("server", "daemon-epoch", [
      response(2, request.requestId, { stopped: true }),
      {
        sequence: 3,
        payload: {
          type: "session_update",
          session: { sessionId: "moved", runtimeStatus: "running" },
        },
      },
    ]);
    await released;

    // The machine's own connector reports the session from here on.
    expect(broker.runtimeStatusForSession("moved")).toBe("idle");
    expect(broker.runtimeStatusForSession("kept")).toBe("running");
    broker.register("laptop", ["moved"], vi.fn());
    await broker.acceptBatch("laptop", "laptop-epoch", [
      {
        sequence: 1,
        payload: {
          type: "session_update",
          session: { sessionId: "moved", runtimeStatus: "running" },
        },
      },
    ]);
    expect(broker.runtimeStatusForSession("moved")).toBe("running");
  });

  it("leaves an offline connector alone when its workspaces move", async () => {
    const broker = new HostConnectorBroker(0);

    await expect(
      broker.releaseWorkspaces("offline", {
        workspaceIds: ["workspace"],
        sessionIds: ["moved"],
      }),
    ).resolves.toBeUndefined();
  });

  it("does not keep a pairing connector waiting on one that does not answer", async () => {
    vi.useFakeTimers();
    try {
      const broker = new HostConnectorBroker(0);
      broker.register("server", ["moved"], () => {});
      let released = false;
      void broker
        .releaseWorkspaces("server", {
          workspaceIds: ["workspace"],
          sessionIds: ["moved"],
        })
        .then(() => {
          released = true;
        });

      await vi.advanceTimersByTimeAsync(29_000);
      expect(released).toBe(false);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(released).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("starts an exact connection epoch and resolves agent-level requests", async () => {
    const commands: HostConnectorCommand[] = [];
    const broker = new HostConnectorBroker();
    broker.register("connector", ["session"], (command) => commands.push(command));

    expect(commands[0]).toMatchObject({
      type: "sync",
      activeSessionIds: ["session"],
    });
    const pending = broker.request("connector", { type: "open_session", session });
    const request = commands.at(-1);
    expect(request).toMatchObject({
      type: "request",
      request: { type: "open_session" },
    });
    if (request?.type !== "request") throw new Error("missing request");

    await expect(
      broker.acceptBatch("connector", "daemon-epoch", [
        response(1, request.requestId, { snapshot: "ready" }),
      ]),
    ).resolves.toEqual({
      connectorEpoch: "daemon-epoch",
      acknowledgedSequence: 1,
    });
    await expect(pending).resolves.toEqual({ snapshot: "ready" });
  });

  it("passes on what kind of failure a connector reports", async () => {
    const commands: HostConnectorCommand[] = [];
    const broker = new HostConnectorBroker();
    broker.register("connector", [], (command) => commands.push(command));
    const pending = broker.request("connector", {
      type: "link_machine",
      sshAlias: "laptop",
      pairCode: "ocp_pair.secret",
      name: "laptop",
    });
    const request = commands.at(-1);
    if (request?.type !== "request") throw new Error("missing request");
    const failed = pending.catch((error: unknown) => error);

    await broker.acceptBatch("connector", "daemon-epoch", [
      {
        sequence: 1,
        payload: {
          type: "response",
          requestId: request.requestId,
          success: false,
          error: "laptop runs Windows.",
          code: "machine_unsupported",
        },
      },
    ]);

    await expect(failed).resolves.toMatchObject({
      message: "laptop runs Windows.",
      code: "machine_unsupported",
    });
  });

  it("replays ledger-backed session commands across connector replacement", async () => {
    const firstCommands: HostConnectorCommand[] = [];
    const secondCommands: HostConnectorCommand[] = [];
    const broker = new HostConnectorBroker();
    broker.register(
      "connector",
      [],
      (command) => firstCommands.push(command),
      ["command-wal-v1"],
    );
    const pending = broker.request("connector", {
      type: "session_command",
      commandId: "command-1",
      clientMessageId: "message-1",
      session,
      command: {
        type: "queue",
        message: "Run tests",
        clientMessageId: "message-1",
      },
    });
    const original = firstCommands.at(-1);
    if (
      original?.type !== "request" ||
      original.request.type !== "session_command"
    ) {
      throw new Error("missing original session command");
    }

    broker.register(
      "connector",
      [],
      (command) => secondCommands.push(command),
      ["command-wal-v1"],
    );
    const replay = secondCommands.at(-1);
    if (replay?.type !== "request") {
      throw new Error("missing replayed session command");
    }

    expect(secondCommands[0]?.type).toBe("sync");
    expect(replay.requestId).toBe(original.requestId);
    expect(replay.request).toEqual(original.request);
    expect(replay.request).toMatchObject({
      type: "session_command",
      commandId: "command-1",
      clientMessageId: "message-1",
      command: { clientMessageId: "message-1" },
    });
    await broker.acceptBatch("connector", "replacement-epoch", [
      response(1, replay.requestId, { queuedMessages: [] }),
    ]);
    await expect(pending).resolves.toEqual({ queuedMessages: [] });
  });

  it("does not replay a read-only usage request across connector replacement", async () => {
    const replacementCommands: HostConnectorCommand[] = [];
    const broker = new HostConnectorBroker();
    broker.register(
      "connector",
      [],
      () => {},
      ["command-wal-v1"],
    );
    const pending = broker.request("connector", {
      type: "session_command",
      commandId: "usage-command",
      session,
      command: { type: "show_usage" },
    });
    const rejected = expect(pending).rejects.toThrow(
      "reconnected before the request completed",
    );

    broker.register(
      "connector",
      [],
      (command) => replacementCommands.push(command),
      ["command-wal-v1"],
    );

    await rejected;
    expect(replacementCommands).toHaveLength(1);
    expect(replacementCommands[0]?.type).toBe("sync");
  });

  it("rejects a pending session command when the replacement lacks a WAL", async () => {
    const firstCommands: HostConnectorCommand[] = [];
    const replacementCommands: HostConnectorCommand[] = [];
    const broker = new HostConnectorBroker();
    broker.register(
      "connector",
      [],
      (command) => firstCommands.push(command),
      ["command-wal-v1"],
    );
    const pending = broker.request("connector", {
      type: "session_command",
      commandId: "command-1",
      session,
      command: { type: "prompt", message: "Run tests" },
    });
    const rejected = expect(pending).rejects.toThrow(
      "command outcome is unknown",
    );

    broker.register("connector", [], (command) =>
      replacementCommands.push(command),
    );

    await rejected;
    expect(firstCommands.at(-1)?.type).toBe("request");
    expect(replacementCommands).toHaveLength(1);
    expect(replacementCommands[0]?.type).toBe("sync");
  });

  it("does not replay a command originally sent to a connector without a WAL", async () => {
    const replacementCommands: HostConnectorCommand[] = [];
    const broker = new HostConnectorBroker();
    broker.register("connector", [], () => {});
    const pending = broker.request("connector", {
      type: "session_command",
      commandId: "command-1",
      session,
      command: { type: "prompt", message: "Run tests" },
    });
    const rejected = expect(pending).rejects.toThrow(
      "command outcome is unknown",
    );

    broker.register(
      "connector",
      [],
      (command) => replacementCommands.push(command),
      ["command-wal-v1"],
    );

    await rejected;
    expect(replacementCommands).toHaveLength(1);
    expect(replacementCommands[0]?.type).toBe("sync");
  });

  it("replays a WAL-backed command after the disconnect grace expires", async () => {
    vi.useFakeTimers();
    try {
      const originalCommands: HostConnectorCommand[] = [];
      const replacementCommands: HostConnectorCommand[] = [];
      const broker = new HostConnectorBroker(100);
      const unregister = broker.register(
        "connector",
        [],
        (command) => originalCommands.push(command),
        ["command-wal-v1"],
      );
      const pending = broker.request("connector", {
        type: "session_command",
        commandId: "command-1",
        session,
        command: { type: "prompt", message: "Run tests" },
      });
      const original = originalCommands.at(-1);
      if (original?.type !== "request") {
        throw new Error("missing original command");
      }

      unregister();
      await vi.advanceTimersByTimeAsync(101);
      broker.register(
        "connector",
        [],
        (command) => replacementCommands.push(command),
        ["command-wal-v1"],
      );
      const replay = replacementCommands.at(-1);
      if (replay?.type !== "request") {
        throw new Error("missing replayed command");
      }

      expect(replay.requestId).toBe(original.requestId);
      expect(replay.request).toEqual(original.request);
      await broker.acceptBatch("connector", "replacement-epoch", [
        response(1, replay.requestId, { accepted: true }),
      ]);
      await expect(pending).resolves.toEqual({ accepted: true });
    } finally {
      vi.useRealTimers();
    }
  });

  it("rejects reads and subscriptions when the disconnect grace expires", async () => {
    vi.useFakeTimers();
    try {
      const broker = new HostConnectorBroker(100);
      const unregister = broker.register("connector", ["session"], () => {});
      const read = broker.request("connector", { type: "list_ssh_hosts" });
      const subscribed = broker.subscribeSession(
        "connector",
        session,
        undefined,
        vi.fn(),
        vi.fn(),
        vi.fn(),
      );
      const readRejected = expect(read).rejects.toThrow(
        "Host Connector is offline",
      );
      const subscriptionRejected = expect(subscribed).rejects.toThrow(
        "Host Connector is offline",
      );

      unregister();
      await vi.advanceTimersByTimeAsync(101);

      await Promise.all([readRejected, subscriptionRejected]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("reports an unknown outcome when a WAL-backed command times out", async () => {
    vi.useFakeTimers();
    try {
      const broker = new HostConnectorBroker();
      broker.register("connector", [], () => {}, ["command-wal-v1"]);
      const pending = broker.request("connector", {
        type: "session_command",
        commandId: "command-1",
        session,
        command: { type: "prompt", message: "Run tests" },
      });
      const rejected = expect(pending).rejects.toThrow(
        "command outcome is unknown; inspect the session before retrying",
      );

      await vi.advanceTimersByTimeAsync(180_000);
      await rejected;
    } finally {
      vi.useRealTimers();
    }
  });

  it("waits longer for a request that asks for it", async () => {
    vi.useFakeTimers();
    try {
      const broker = new HostConnectorBroker();
      broker.register("connector", [], () => {}, ["connector-install-v1"]);
      let settled = false;
      const pending = broker.request(
        "connector",
        {
          type: "install_connector",
          sshAlias: "laptop",
          version: "0.22.0",
          serverUrl: "https://chat.example.com",
          pairCode: "ocp_pair.secret",
          name: "laptop",
          allowInsecureHttp: false,
        },
        600_000,
      );
      const rejected = expect(
        pending.finally(() => {
          settled = true;
        }),
      ).rejects.toThrow("Timed out waiting for the Host Connector.");

      await vi.advanceTimersByTimeAsync(180_000);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(420_000);
      await rejected;
    } finally {
      vi.useRealTimers();
    }
  });

  it("rejects pending reads and non-idempotent operations on replacement", async () => {
    const firstCommands: HostConnectorCommand[] = [];
    const secondCommands: HostConnectorCommand[] = [];
    const broker = new HostConnectorBroker();
    broker.register("connector", [], (command) => firstCommands.push(command));
    const read = broker.request("connector", { type: "list_ssh_hosts" });
    const create = broker.request("connector", {
      type: "create_session",
      sessionId: "new-session",
      workspace: session,
      launchConfig: {},
    });
    const readRejected = expect(read).rejects.toThrow(
      "reconnected before the request completed",
    );
    const createRejected = expect(create).rejects.toThrow(
      "reconnected before the request completed",
    );

    broker.register("connector", [], (command) => secondCommands.push(command));

    await Promise.all([readRejected, createRejected]);
    expect(secondCommands).toHaveLength(1);
    expect(secondCommands[0]?.type).toBe("sync");
  });

  it("rejects and removes a replay when the replacement send fails", async () => {
    const firstCommands: HostConnectorCommand[] = [];
    const secondCommands: HostConnectorCommand[] = [];
    const thirdCommands: HostConnectorCommand[] = [];
    const broker = new HostConnectorBroker();
    broker.register(
      "connector",
      [],
      (command) => firstCommands.push(command),
      ["command-wal-v1"],
    );
    const pending = broker.request("connector", {
      type: "session_command",
      commandId: "command-1",
      clientMessageId: "message-1",
      session,
      command: {
        type: "queue",
        message: "Run tests",
        clientMessageId: "message-1",
      },
    });
    const replayFailure = new Error("replacement send failed");
    const rejected = expect(pending).rejects.toBe(replayFailure);

    broker.register(
      "connector",
      [],
      (command) => {
        secondCommands.push(command);
        if (command.type === "request") throw replayFailure;
      },
      ["command-wal-v1"],
    );

    await rejected;
    expect(secondCommands.map((command) => command.type)).toEqual([
      "sync",
      "request",
    ]);
    broker.register("connector", [], (command) => thirdCommands.push(command));
    expect(thirdCommands).toHaveLength(1);
    expect(thirdCommands[0]?.type).toBe("sync");
  });

  it("acknowledges duplicate transport events without applying them twice", async () => {
    const commands: HostConnectorCommand[] = [];
    const broker = new HostConnectorBroker();
    broker.register("connector", [], (command) => commands.push(command));
    const pending = broker.request("connector", { type: "list_ssh_hosts" });
    const request = commands.at(-1);
    if (request?.type !== "request") throw new Error("missing request");
    const event = response(1, request.requestId, []);

    await broker.acceptBatch("connector", "daemon-epoch", [event]);
    await broker.acceptBatch("connector", "daemon-epoch", [event]);

    await expect(pending).resolves.toEqual([]);
    await expect(
      broker.acceptBatch("connector", "daemon-epoch", [event]),
    ).resolves.toEqual({
      connectorEpoch: "daemon-epoch",
      acknowledgedSequence: 1,
    });
  });

  it("does not replay notifications when durable and live epochs alternate", async () => {
    const broker = new HostConnectorBroker();
    const accepts = vi.spyOn(broker as unknown as { accept(id: string, payload: unknown, fresh: boolean): Promise<void> }, "accept").mockResolvedValue(undefined);
    await broker.acceptBatch("connector", "durable", [response(1, "request", null)]);
    await broker.acceptBatch("connector", "live", [response(1, "live", null)]);
    await broker.acceptBatch("connector", "durable", [response(1, "request", null)]);
    expect(accepts.mock.calls.map((call) => call[2])).toEqual([true, true, false]);
  });

  it("acknowledges each connector epoch at the delivered batch tail", async () => {
    const broker = new HostConnectorBroker();

    await expect(
      broker.acceptBatch("connector", "epoch-a", [
        response(1, "request-a", null),
      ]),
    ).resolves.toEqual({ connectorEpoch: "epoch-a", acknowledgedSequence: 1 });
    await expect(
      broker.acceptBatch("connector", "epoch-b", [
        response(1, "request-b", null),
      ]),
    ).resolves.toEqual({ connectorEpoch: "epoch-b", acknowledgedSequence: 1 });
    await expect(
      broker.acceptBatch("connector", "epoch-a", [
        response(2, "request-a2", null),
      ]),
    ).resolves.toEqual({ connectorEpoch: "epoch-a", acknowledgedSequence: 2 });
  });

  it("accepts a high sequence after the web broker restarts", async () => {
    const restarted = new HostConnectorBroker();

    await expect(
      restarted.acceptBatch("connector", "durable-connector-epoch", [
        response(26_618, "stale-request", null),
        response(26_619, "stale-request-2", null),
      ]),
    ).resolves.toEqual({
      connectorEpoch: "durable-connector-epoch",
      acknowledgedSequence: 26_619,
    });
  });

  it("rejects gaps inside one delivered batch", async () => {
    const broker = new HostConnectorBroker();

    await expect(
      broker.acceptBatch("connector", "daemon-epoch", [
        response(4, "request-a", null),
        response(6, "request-b", null),
      ]),
    ).rejects.toThrow("not contiguous");
  });

  it("deduplicates session timeline events by daemon epoch and sequence", async () => {
    const commands: HostConnectorCommand[] = [];
    const received: number[] = [];
    const broker = new HostConnectorBroker();
    broker.register("connector", ["session"], (command) => commands.push(command));
    const subscribed = broker.subscribeSession(
      "connector",
      session,
      undefined,
      (envelope) => received.push(envelope.sequence),
      vi.fn(),
      vi.fn(),
    );
    const request = commands.at(-1);
    if (request?.type !== "request") throw new Error("missing request");
    await broker.acceptBatch("connector", "daemon-epoch", [
      response(1, request.requestId, { subscribed: true }),
    ]);
    const { unsubscribe } = await subscribed;
    const event: HostConnectorEvent = {
      sequence: 2,
      payload: {
        type: "session_event",
        subscriptionId:
          request.request.type === "subscribe_session"
            ? request.request.subscriptionId
            : "missing",
        sessionId: "session",
        envelope: {
          epoch: "runtime-epoch",
          sequence: 1,
          type: "runtime_event",
          data: { type: "turn_start" },
        },
      },
    };
    await broker.acceptBatch("connector", "daemon-epoch", [event]);
    await broker.acceptBatch("connector", "daemon-epoch", [event]);
    await broker.acceptBatch("connector", "daemon-epoch", [
      {
        ...event,
        sequence: 3,
      },
    ]);

    expect(received).toEqual([1]);
    unsubscribe();
  });

  it("advances across legacy private-snapshot gaps before reconnecting", async () => {
    const commands: HostConnectorCommand[] = [];
    const received: number[] = [];
    const broker = new HostConnectorBroker(1_000);
    const unregister = broker.register(
      "connector",
      ["session"],
      (command) => commands.push(command),
    );
    const subscribed = broker.subscribeSession(
      "connector",
      session,
      undefined,
      (envelope) => received.push(envelope.sequence),
      vi.fn(),
      vi.fn(),
    );
    const initial = commands.at(-1);
    if (
      initial?.type !== "request" ||
      initial.request.type !== "subscribe_session"
    ) {
      throw new Error("missing initial subscription");
    }
    await broker.acceptBatch("connector", "transport", [
      response(1, initial.requestId, { subscribed: true }),
    ]);
    const subscription = await subscribed;
    await broker.acceptBatch("connector", "transport", [
      {
        sequence: 2,
        payload: {
          type: "session_event",
          subscriptionId: initial.request.subscriptionId,
          sessionId: "session",
          envelope: {
            epoch: "legacy-runtime",
            sequence: 1,
            type: "snapshot",
            data: runtimeSnapshot,
          },
        },
      },
      {
        sequence: 3,
        payload: {
          type: "session_event",
          subscriptionId: initial.request.subscriptionId,
          sessionId: "session",
          envelope: {
            epoch: "legacy-runtime",
            sequence: 3,
            type: "runtime_event",
            data: { type: "turn_start" },
          },
        },
      },
    ]);
    expect(received).toEqual([1, 3]);
    unregister();

    broker.register(
      "connector",
      ["session"],
      (command) => commands.push(command),
    );
    await vi.waitFor(() => {
      expect(
        commands.some(
          (command) =>
            command.type === "request" &&
            command.request.type === "subscribe_session" &&
            command.request.after?.sequence === 3,
        ),
      ).toBe(true);
    });
    const reconnect = commands.findLast(
      (command) =>
        command.type === "request" &&
        command.request.type === "subscribe_session" &&
        command.request.after?.sequence === 3,
    );
    if (reconnect?.type !== "request") {
      throw new Error("missing reconnect subscription");
    }
    await broker.acceptBatch("connector", "transport", [
      response(4, reconnect.requestId, { subscribed: true }),
    ]);
    subscription.unsubscribe();
  });

  it("delivers an authoritative sync when the connector channel reconnects", async () => {
    const commands: HostConnectorCommand[] = [];
    const order: string[] = [];
    const synchronize = vi.fn((sync: { cursor: { sequence: number } }) => {
      order.push(`sync:${sync.cursor.sequence}`);
    });
    const broker = new HostConnectorBroker(1_000);
    const unregister = broker.register(
      "connector",
      ["session"],
      (command) => commands.push(command),
      ["session-sync-v1"],
    );
    const subscribed = broker.subscribeSession(
      "connector",
      session,
      undefined,
      (envelope) => order.push(`runtime:${envelope.sequence}`),
      synchronize,
      vi.fn(),
    );
    const initial = commands.at(-1);
    if (initial?.type !== "request") throw new Error("missing request");
    const initialSync = {
      reset: true as const,
      cursor: { epoch: "runtime-epoch", sequence: 5 },
      snapshot: { ...runtimeSnapshot, status: "running" as const },
    };
    await broker.acceptBatch("connector", "transport", [
      response(1, initial.requestId, {
        subscribed: true,
        sync: initialSync,
      }),
    ]);
    const subscription = await subscribed;
    expect(subscription.sync).toEqual(initialSync);
    expect(subscription.authoritative).toBe(true);
    broker.replaceSessionProviderSession("connector", "session", {
      providerSessionId: "edited-thread",
      providerSessionPath: "/edited-thread.jsonl",
    });
    unregister();

    broker.register(
      "connector",
      ["session"],
      (command) => commands.push(command),
      ["session-sync-v1"],
    );
    await vi.waitFor(() => {
      expect(
        commands.some(
          (command) =>
            command.type === "request" &&
            command.request.type === "subscribe_session" &&
            command.request.after?.sequence === 5,
        ),
      ).toBe(true);
    });
    const reconnect = commands.findLast(
      (command) =>
        command.type === "request" &&
        command.request.type === "subscribe_session" &&
        command.request.after?.sequence === 5,
    );
    if (reconnect?.type !== "request") throw new Error("missing reconnect");
    if (reconnect.request.type !== "subscribe_session") {
      throw new Error("missing reconnect subscription");
    }
    expect(reconnect.request.session).toMatchObject({
      providerSessionId: "edited-thread",
      providerSessionPath: "/edited-thread.jsonl",
    });
    await broker.acceptBatch("connector", "transport", [
      {
        sequence: 2,
        payload: {
          type: "session_event",
          subscriptionId: reconnect.request.subscriptionId,
          sessionId: "session",
          envelope: {
            epoch: "runtime-epoch",
            sequence: 8,
            type: "runtime_event",
            data: { type: "turn_end" },
          },
        },
      },
    ]);
    expect(order).toEqual([]);
    const reconnectSync = {
      reset: false as const,
      cursor: { epoch: "runtime-epoch", sequence: 7 },
      events: [
        {
          epoch: "runtime-epoch",
          sequence: 6,
          type: "snapshot" as const,
          data: { ...runtimeSnapshot, status: "running" as const },
        },
        {
          epoch: "runtime-epoch",
          sequence: 7,
          type: "runtime_event" as const,
          data: { type: "overtchat_status", status: "exited" },
        },
      ],
    };
    await broker.acceptBatch("connector", "transport", [
      response(3, reconnect.requestId, {
        subscribed: true,
        sync: reconnectSync,
      }),
    ]);
    await vi.waitFor(() => expect(synchronize).toHaveBeenCalledWith(reconnectSync));
    expect(order).toEqual(["sync:7", "runtime:8"]);
    subscription.unsubscribe();
  });

  it("rejects an initial subscription when its connector is superseded", async () => {
    const firstCommands: HostConnectorCommand[] = [];
    const secondCommands: HostConnectorCommand[] = [];
    const subscriber = vi.fn();
    const synchronize = vi.fn();
    const broker = new HostConnectorBroker(1_000);
    broker.register(
      "connector",
      ["session"],
      (command) => firstCommands.push(command),
      ["session-sync-v1"],
    );
    const subscribed = broker.subscribeSession(
      "connector",
      session,
      undefined,
      subscriber,
      synchronize,
      vi.fn(),
    );
    const initial = firstCommands.at(-1);
    if (
      initial?.type !== "request" ||
      initial.request.type !== "subscribe_session"
    ) {
      throw new Error("missing initial subscription");
    }

    const rejected = expect(subscribed).rejects.toThrow(
      "reconnected before the request completed",
    );
    broker.register(
      "connector",
      ["session"],
      (command) => secondCommands.push(command),
      ["session-sync-v1"],
    );
    await rejected;
    await broker.acceptBatch("connector", "first-transport", [
      response(1, initial.requestId, {
        subscribed: true,
        sync: {
          reset: true,
          cursor: { epoch: "stale-runtime", sequence: 1 },
          snapshot: runtimeSnapshot,
        },
      }),
    ]);

    expect(synchronize).not.toHaveBeenCalled();
    expect(subscriber).not.toHaveBeenCalled();
    expect(
      secondCommands.some(
        (command) =>
          command.type === "request" &&
          command.request.type === "subscribe_session",
      ),
    ).toBe(false);
    expect(secondCommands).toContainEqual(
      expect.objectContaining({
        type: "request",
        request: {
          type: "unsubscribe_session",
          subscriptionId: initial.request.subscriptionId,
        },
      }),
    );
  });

  it("does not return a zombie initial subscription after a mode change", async () => {
    const firstCommands: HostConnectorCommand[] = [];
    const secondCommands: HostConnectorCommand[] = [];
    const disconnect = vi.fn();
    const broker = new HostConnectorBroker(1_000);
    broker.register("connector", ["session"], (command) =>
      firstCommands.push(command),
    );
    const subscribed = broker.subscribeSession(
      "connector",
      session,
      undefined,
      vi.fn(),
      vi.fn(),
      disconnect,
    );
    const initial = firstCommands.at(-1);
    if (
      initial?.type !== "request" ||
      initial.request.type !== "subscribe_session"
    ) {
      throw new Error("missing initial subscription");
    }

    const rejected = expect(subscribed).rejects.toThrow(
      "reconnected before the request completed",
    );
    broker.register(
      "connector",
      ["session"],
      (command) => secondCommands.push(command),
      ["session-sync-v1"],
    );
    await rejected;
    await broker.acceptBatch("connector", "first-transport", [
      response(1, initial.requestId, { subscribed: true }),
    ]);

    expect(disconnect).not.toHaveBeenCalled();
    expect(
      secondCommands.some(
        (command) =>
          command.type === "request" &&
          command.request.type === "subscribe_session",
      ),
    ).toBe(false);
    expect(secondCommands).toContainEqual(
      expect.objectContaining({
        type: "request",
        request: {
          type: "unsubscribe_session",
          subscriptionId: initial.request.subscriptionId,
        },
      }),
    );
  });

  it("releases the connector lease when the initial sync is invalid", async () => {
    const commands: HostConnectorCommand[] = [];
    const broker = new HostConnectorBroker();
    broker.register(
      "connector",
      ["session"],
      (command) => commands.push(command),
      ["session-sync-v1"],
    );
    const subscribed = broker.subscribeSession(
      "connector",
      session,
      undefined,
      vi.fn(),
      vi.fn(),
      vi.fn(),
    );
    const request = commands.at(-1);
    if (
      request?.type !== "request" ||
      request.request.type !== "subscribe_session"
    ) {
      throw new Error("missing subscription request");
    }

    await broker.acceptBatch("connector", "transport", [
      response(1, request.requestId, {
        subscribed: true,
        sync: { reset: "not-a-boolean" },
      }),
    ]);

    await expect(subscribed).rejects.toThrow("invalid session sync");
    expect(commands).toContainEqual(
      expect.objectContaining({
        type: "request",
        request: {
          type: "unsubscribe_session",
          subscriptionId: request.request.subscriptionId,
        },
      }),
    );
  });

  it("asks for state events on the subscription and again when it is restored", async () => {
    const commands: HostConnectorCommand[] = [];
    const broker = new HostConnectorBroker(1_000);
    const subscriptions = () =>
      commands.flatMap((command) =>
        command.type === "request" && command.request.type === "subscribe_session"
          ? [command]
          : [],
      );
    const unregister = broker.register(
      "connector",
      ["session"],
      (command) => commands.push(command),
      ["session-sync-v1"],
    );
    const sync = {
      reset: true,
      cursor: { epoch: "runtime", sequence: 1 },
      snapshot: { sessionId: "session", status: "idle" },
    };
    const subscribe = async (stateEvents?: boolean) => {
      const subscribed = broker.subscribeSession(
        "connector",
        session,
        undefined,
        vi.fn(),
        vi.fn(),
        vi.fn(),
        stateEvents,
      );
      const request = subscriptions().at(-1)!;
      await broker.acceptBatch("connector", "transport", [
        response(subscriptions().length, request.requestId, { subscribed: true, sync }),
      ]);
      await subscribed;
      return request.request;
    };

    // An older client's subscription carries no flag, so it is sent snapshots.
    expect(await subscribe()).not.toHaveProperty("stateEvents");
    expect(await subscribe(true)).toMatchObject({ stateEvents: true });

    unregister();
    broker.register(
      "connector",
      ["session"],
      (command) => commands.push(command),
      ["session-sync-v1"],
    );
    await vi.waitFor(() => expect(subscriptions()).toHaveLength(4));
    expect(
      subscriptions()
        .slice(2)
        .map((command) => Reflect.get(command.request, "stateEvents"))
        .sort(),
    ).toEqual([true, undefined]);
  });

  it("disconnects a browser stream when connector resubscription fails", async () => {
    const commands: HostConnectorCommand[] = [];
    const disconnect = vi.fn();
    const broker = new HostConnectorBroker(1_000);
    const unregister = broker.register(
      "connector",
      ["session"],
      (command) => commands.push(command),
      ["session-sync-v1"],
    );
    const subscribed = broker.subscribeSession(
      "connector",
      session,
      undefined,
      vi.fn(),
      vi.fn(),
      disconnect,
    );
    const initial = commands.at(-1);
    if (
      initial?.type !== "request" ||
      initial.request.type !== "subscribe_session"
    ) {
      throw new Error("missing initial subscription");
    }
    await broker.acceptBatch("connector", "transport", [
      response(1, initial.requestId, {
        subscribed: true,
        sync: {
          reset: true,
          cursor: { epoch: "runtime", sequence: 1 },
          snapshot: { sessionId: "session", status: "idle" },
        },
      }),
    ]);
    await subscribed;
    unregister();

    broker.register(
      "connector",
      ["session"],
      (command) => commands.push(command),
      ["session-sync-v1"],
    );
    await vi.waitFor(() => {
      expect(
        commands.some(
          (command) =>
            command.type === "request" &&
            command.request.type === "subscribe_session" &&
            command.request.after?.sequence === 1,
        ),
      ).toBe(true);
    });
    const reconnect = commands.findLast(
      (command) =>
        command.type === "request" &&
        command.request.type === "subscribe_session" &&
        command.request.after?.sequence === 1,
    );
    if (
      reconnect?.type !== "request" ||
      reconnect.request.type !== "subscribe_session"
    ) {
      throw new Error("missing reconnect subscription");
    }

    await broker.acceptBatch("connector", "transport", [
      {
        sequence: 2,
        payload: {
          type: "response",
          requestId: reconnect.requestId,
          success: false,
          error: "could not restore subscription",
        },
      },
    ]);

    await vi.waitFor(() =>
      expect(disconnect).toHaveBeenCalledWith(
        expect.objectContaining({ message: "could not restore subscription" }),
      ),
    );
    expect(commands).toContainEqual(
      expect.objectContaining({
        type: "request",
        request: {
          type: "unsubscribe_session",
          subscriptionId: reconnect.request.subscriptionId,
        },
      }),
    );
  });
});

function gitStatus(branch: string): AgentWorkspaceGitStatus {
  return {
    isGit: true,
    repositoryRoot: "/workspace",
    branch,
    upstream: null,
    ahead: null,
    behind: null,
    dirty: false,
    changedFiles: 0,
    additions: 0,
    deletions: 0,
    lineStatsComplete: true,
    files: [],
  };
}

const gitWatchTarget = {
  connectorId: "connector",
  workspaceId: "workspace",
  target: { transport: "local" as const, shellMode: "login" as const },
  path: "/workspace",
};

function lastRequest(
  commands: HostConnectorCommand[],
  type: string,
): Extract<HostConnectorCommand, { type: "request" }> {
  const command = commands.findLast(
    (entry) => entry.type === "request" && entry.request.type === type,
  );
  if (command?.type !== "request") throw new Error(`missing ${type}`);
  return command;
}

function gitPush(
  sequence: number,
  watchId: string,
  revision: number,
  branch: string,
): HostConnectorEvent {
  return {
    sequence,
    payload: {
      type: "workspace_git_status",
      watchId,
      revision,
      status: gitStatus(branch),
    },
  };
}

describe("broker workspace git watches", () => {
  it("does not watch through a connector without the capability", () => {
    const commands: HostConnectorCommand[] = [];
    const broker = new HostConnectorBroker();
    broker.register("connector", [], (command) => commands.push(command));
    const events: unknown[] = [];

    broker.watchWorkspaceGit(gitWatchTarget, (event) => events.push(event));

    expect(events).toEqual([{ type: "live", live: false }]);
    expect(commands.some((command) => command.type === "request")).toBe(false);
  });

  it("shares one connector watch and pushes newer statuses to every listener", async () => {
    const commands: HostConnectorCommand[] = [];
    const broker = new HostConnectorBroker();
    broker.register("connector", [], (command) => commands.push(command), [
      "workspace-git-watch-v1",
    ]);
    const first: unknown[] = [];
    const second: unknown[] = [];

    broker.watchWorkspaceGit(gitWatchTarget, (event) => first.push(event));
    broker.watchWorkspaceGit(gitWatchTarget, (event) => second.push(event));
    const watch = lastRequest(commands, "watch_git_status");
    expect(
      commands.filter(
        (command) =>
          command.type === "request" &&
          command.request.type === "watch_git_status",
      ),
    ).toHaveLength(1);
    if (watch.request.type !== "watch_git_status") throw new Error("type");
    const { watchId } = watch.request;

    await broker.acceptBatch("connector", "durable", [
      response(1, watch.requestId, { status: gitStatus("main"), revision: 1 }),
    ]);
    await broker.acceptBatch("connector", "live", [
      gitPush(1, watchId, 2, "feature"),
    ]);

    for (const events of [first, second]) {
      expect(events).toEqual([
        { type: "live", live: false },
        { type: "live", live: true },
        { type: "status", status: gitStatus("main") },
        { type: "status", status: gitStatus("feature") },
      ]);
    }
    expect(broker.workspaceGitStatus("connector", "workspace")).toEqual(
      gitStatus("feature"),
    );
  });

  it("keeps a push that overtakes the older watch response", async () => {
    const commands: HostConnectorCommand[] = [];
    const broker = new HostConnectorBroker();
    broker.register("connector", [], (command) => commands.push(command), [
      "workspace-git-watch-v1",
    ]);
    const events: unknown[] = [];
    broker.watchWorkspaceGit(gitWatchTarget, (event) => events.push(event));
    const watch = lastRequest(commands, "watch_git_status");
    if (watch.request.type !== "watch_git_status") throw new Error("type");

    await broker.acceptBatch("connector", "live", [
      gitPush(1, watch.request.watchId, 2, "newer"),
    ]);
    await broker.acceptBatch("connector", "durable", [
      response(1, watch.requestId, { status: gitStatus("older"), revision: 1 }),
    ]);

    expect(broker.workspaceGitStatus("connector", "workspace")).toEqual(
      gitStatus("newer"),
    );
    expect(events.at(-1)).toEqual({ type: "status", status: gitStatus("newer") });
  });

  it("re-watches after the connector reconnects and goes non-live while offline", async () => {
    const firstCommands: HostConnectorCommand[] = [];
    const broker = new HostConnectorBroker(60_000);
    const unregister = broker.register(
      "connector",
      [],
      (command) => firstCommands.push(command),
      ["workspace-git-watch-v1"],
    );
    const events: unknown[] = [];
    broker.watchWorkspaceGit(gitWatchTarget, (event) => events.push(event));
    const firstWatch = lastRequest(firstCommands, "watch_git_status");
    await broker.acceptBatch("connector", "durable", [
      response(1, firstWatch.requestId, { status: gitStatus("main"), revision: 1 }),
    ]);

    unregister();
    expect(events.at(-1)).toEqual({ type: "live", live: false });
    expect(broker.workspaceGitStatus("connector", "workspace")).toBeNull();

    const secondCommands: HostConnectorCommand[] = [];
    broker.register("connector", [], (command) => secondCommands.push(command), [
      "workspace-git-watch-v1",
    ]);
    const secondWatch = lastRequest(secondCommands, "watch_git_status");
    await broker.acceptBatch("connector", "durable-2", [
      response(1, secondWatch.requestId, {
        status: gitStatus("after"),
        revision: 1,
      }),
    ]);

    expect(events.at(-1)).toEqual({ type: "status", status: gitStatus("after") });
  });

  it("unwatches on the connector only after the release grace", async () => {
    vi.useFakeTimers();
    try {
      const commands: HostConnectorCommand[] = [];
      const broker = new HostConnectorBroker(5_000, 1_000);
      broker.register("connector", [], (command) => commands.push(command), [
        "workspace-git-watch-v1",
      ]);
      const stop = broker.watchWorkspaceGit(gitWatchTarget, vi.fn());
      const watch = lastRequest(commands, "watch_git_status");
      await broker.acceptBatch("connector", "durable", [
        response(1, watch.requestId, { status: gitStatus("main"), revision: 1 }),
      ]);

      stop();
      await vi.advanceTimersByTimeAsync(500);
      const resumed = broker.watchWorkspaceGit(gitWatchTarget, vi.fn());
      await vi.advanceTimersByTimeAsync(1_000);
      expect(() => lastRequest(commands, "unwatch_git_status")).toThrow();

      resumed();
      await vi.advanceTimersByTimeAsync(1_000);
      const unwatch = lastRequest(commands, "unwatch_git_status");
      expect(unwatch.request).toEqual({
        type: "unwatch_git_status",
        watchId: watch.request.type === "watch_git_status" ? watch.request.watchId : "",
      });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("broker attention notification integration", () => {
  it("uses live updates without a detail subscription and ignores batch replays", async () => {
    vi.useFakeTimers();
    try {
      notifications.notifyAgentAttention.mockClear();
      const broker = new HostConnectorBroker();
      const disconnect = broker.register("connector", ["session"], vi.fn());
      const batch: HostConnectorEvent[] = [
        {
          sequence: 1,
          payload: {
            type: "session_directory",
            sessions: [{ sessionId: "session", runtimeStatus: "idle" }],
          },
        },
        {
          sequence: 2,
          payload: {
            type: "session_update",
            session: { sessionId: "session", runtimeStatus: "running" },
          },
        },
        {
          sequence: 3,
          payload: {
            type: "session_update",
            session: { sessionId: "session", runtimeStatus: "idle" },
          },
        },
      ];
      await broker.acceptBatch("connector", "epoch", batch);
      vi.advanceTimersByTime(5000);
      expect(notifications.notifyAgentAttention).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ sessionId: "session", reason: "completed" }),
      );
      await broker.acceptBatch("connector", "epoch", batch);
      vi.advanceTimersByTime(5000);
      expect(notifications.notifyAgentAttention).toHaveBeenCalledTimes(1);
      disconnect();
    } finally {
      vi.useRealTimers();
    }
  });
});
