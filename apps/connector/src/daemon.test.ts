import { DatabaseSync } from "node:sqlite";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  AgentDaemonRequest,
  AgentDaemonSessionDescriptor,
  AgentQueuedMessage,
  AgentRuntimeEnvelope,
  HostConnectorCommand,
  HostConnectorEventPayload,
} from "@overtchat/agent-bridge";
import {
  HOST_CONNECTOR_PROTOCOL_VERSION,
  HostConnectorRequestError,
  MACHINE_UNSUPPORTED,
} from "@overtchat/agent-bridge";
import type { MachineLinks } from "./machine-links.js";

const mocks = vi.hoisted(() => ({
  configureProcessSpawner: vi.fn(),
  create: vi.fn(),
  getOrStart: vi.fn(),
  get: vi.fn(),
  changeSessionHistory: vi.fn(),
  stopAll: vi.fn(),
  stopSession: vi.fn(),
  stopWorkspace: vi.fn(),
  stopConnection: vi.fn(),
  command: vi.fn(),
  normalizeCommand: vi.fn(),
  snapshot: vi.fn(),
  directoryStatus: vi.fn(),
  observe: vi.fn(),
  acquireLease: vi.fn(),
  movedSession: vi.fn(),
  listWorkspaceDirectory: vi.fn(),
  readWorkspaceFile: vi.fn(),
  readWorkspaceFileDiff: vi.fn(),
  listWorkspaceChanges: vi.fn(),
  switchGitBranch: vi.fn(),
  createGitWorktree: vi.fn(),
  removeGitWorktree: vi.fn(),
  createTurnChangeTracker: vi.fn(),
  deleteTurnSnapshots: vi.fn(),
  runSelfUpdate: vi.fn(),
  registryOptions: null as {
    trackTurnChanges?: (descriptor: Record<string, unknown>) => unknown;
    runtimeExited?: (sessionId: string, runtime: unknown) => void | Promise<void>;
    sessionMoved?: (sessionId: string, runtime: unknown) => void | Promise<void>;
    saveQueuedMessages?: (
      sessionId: string,
      messages: readonly AgentQueuedMessage[],
    ) => void | Promise<void>;
  } | null,
}));

vi.mock("@overtchat/agent-runtime", async (importOriginal) => {
  const original = await importOriginal<
    typeof import("@overtchat/agent-runtime")
  >();
  return {
    ...original,
    configureProcessSpawner: mocks.configureProcessSpawner,
    switchAgentWorkspaceGitBranch: mocks.switchGitBranch,
    createAgentWorkspaceGitWorktree: mocks.createGitWorktree,
    removeAgentWorkspaceGitWorktree: mocks.removeGitWorktree,
    createAgentTurnChangeTracker: mocks.createTurnChangeTracker,
    deleteAgentTurnSnapshots: mocks.deleteTurnSnapshots,
    workspaceFilesService: {
      listDirectory: mocks.listWorkspaceDirectory,
      readFile: mocks.readWorkspaceFile,
      readFileDiff: mocks.readWorkspaceFileDiff,
      listChanges: mocks.listWorkspaceChanges,
    },
    AgentRuntimeRegistry: class {
      constructor(options: NonNullable<typeof mocks.registryOptions>) {
        mocks.registryOptions = options;
      }
      create = mocks.create;
      getOrStart = mocks.getOrStart;
      get = mocks.get;
      changeSessionHistory = mocks.changeSessionHistory;
      stopAll = mocks.stopAll;
      stopSession = mocks.stopSession;
      stopWorkspace = mocks.stopWorkspace;
      stopConnection = mocks.stopConnection;
    },
  };
});

vi.mock("./self-update.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./self-update.js")>();
  // The real one, unless a test stands in for the upgrade.
  mocks.runSelfUpdate.mockImplementation(actual.runSelfUpdate);
  return { ...actual, runSelfUpdate: mocks.runSelfUpdate };
});

import { ConnectorDaemon } from "./daemon.js";
import { ConnectorStateJournal } from "./state.js";
import { ConnectorTimelineStore } from "./timeline.js";

const directories: string[] = [];

const session: AgentDaemonSessionDescriptor = {
  connectionId: "connection",
  workspaceId: "workspace",
  provider: "codex",
  target: { transport: "local", shellMode: "interactive" },
  executable: "codex",
  cwd: "/workspace",
  sessionId: "session",
  providerSessionId: "provider-session",
  providerSessionPath: "/sessions/provider-session.jsonl",
  launchConfig: {},
};

const workspace = {
  connectionId: session.connectionId,
  workspaceId: session.workspaceId,
  provider: session.provider,
  target: session.target,
  executable: session.executable,
  cwd: session.cwd,
};

function runtime(snapshot: () => { status: string; activeTurn?: { startedAt: number } | null } = mocks.snapshot) {
  return {
    dbSessionId: "session",
    normalizeCommand: mocks.normalizeCommand,
    command: mocks.command,
    snapshot,
    directoryStatus: () => ({
      runtimeStatus: snapshot().status,
      turnStartedAt: snapshot().activeTurn?.startedAt ?? null,
      attention: null,
      lastTurn: null,
      ...mocks.directoryStatus(),
    }),
    observe: mocks.observe,
    acquireLease: mocks.acquireLease,
    movedSession: mocks.movedSession,
  };
}

function command(requestId: string): HostConnectorCommand {
  return {
    type: "request",
    requestId,
    request: {
      type: "session_command",
      commandId: "message-1",
      clientMessageId: "message-1",
      session,
      command: {
        type: "queue",
        message: "Run the tests",
        clientMessageId: "message-1",
      },
    },
  };
}

function deferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
} {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((finish) => {
    resolve = finish;
  });
  return { promise, resolve };
}

async function openJournal(): Promise<{
  file: string;
  journal: ConnectorStateJournal;
  timelineDirectory: string;
  timelines: ConnectorTimelineStore;
}> {
  const directory = await mkdtemp(path.join(os.tmpdir(), "overtchat-daemon-"));
  directories.push(directory);
  const file = path.join(directory, "connector.state.json");
  const timelineDirectory = path.join(directory, "timelines");
  return {
    file,
    journal: await ConnectorStateJournal.open(file),
    timelineDirectory,
    timelines: await ConnectorTimelineStore.open(timelineDirectory),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.directoryStatus.mockReturnValue({});
  mocks.deleteTurnSnapshots.mockResolvedValue(undefined);
  mocks.normalizeCommand.mockImplementation((value) => value);
  mocks.command.mockResolvedValue({ queued: true, id: "message-1" });
  mocks.snapshot.mockReturnValue({
    sessionId: "session",
    provider: "codex",
    capabilities: { steer: true },
    status: "running",
    activeTurn: { startedAt: 42 },
    state: { isStreaming: true },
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
      tokens: {
        input: 0,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
        total: 0,
      },
      cost: 0,
    },
    queuedMessages: [
      { id: "message-1", message: "Run the tests", status: "pending" },
    ],
  });
  mocks.observe.mockReturnValue(() => {});
  mocks.acquireLease.mockReturnValue(() => {});
  mocks.movedSession.mockReturnValue(null);
  mocks.create.mockResolvedValue({
    runtime: runtime(),
    session: {
      providerSessionId: session.providerSessionId,
      providerSessionPath: session.providerSessionPath,
      name: null,
      firstMessage: null,
      messageCount: 0,
      createdAt: new Date(0),
      modifiedAt: new Date(0),
    },
  });
  mocks.getOrStart.mockResolvedValue(runtime());
  mocks.get.mockReturnValue(null);
  mocks.changeSessionHistory.mockResolvedValue({
    session: {
      providerSessionId: "forked-provider-session",
      providerSessionPath: "/sessions/forked-provider-session.jsonl",
      name: null,
      firstMessage: null,
      messageCount: 0,
      createdAt: new Date(1_000),
      modifiedAt: new Date(2_000),
    },
  });
  mocks.stopAll.mockResolvedValue(undefined);
  mocks.stopSession.mockResolvedValue(undefined);
  mocks.stopWorkspace.mockResolvedValue(undefined);
  mocks.stopConnection.mockResolvedValue(undefined);
  mocks.listWorkspaceDirectory.mockResolvedValue({
    path: ".",
    entries: [],
    truncated: false,
  });
  mocks.readWorkspaceFile.mockResolvedValue({
    kind: "text",
    encoding: "utf-8",
    path: "README.md",
    content: "OvertChat",
    size: 8,
    modifiedAt: 1,
  });
  mocks.readWorkspaceFileDiff.mockResolvedValue({
    path: "src/new.ts",
    patch: "@@ -1 +1 @@\n-a\n+b\n",
    truncated: false,
    binary: false,
  });
  mocks.registryOptions = null;
});

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((directory) =>
      rm(directory, { recursive: true, force: true }),
    ),
  );
});

describe("connector daemon command identity", () => {
  it.each(["running", "compacting", "queued", "interaction"])(
    "rejects a history reload while %s before stopping the provider",
    async (busy) => {
      const { journal, timelines } = await openJournal();
      const events: HostConnectorEventPayload[] = [];
      mocks.snapshot.mockReturnValue({
        ...mocks.snapshot(),
        status: busy === "running" ? "running" : "idle",
        state: { isCompacting: busy === "compacting" },
        queuedMessages: busy === "queued" ? [{ id: "queued", message: "Wait", status: "pending" }] : [],
        pendingInteraction: busy === "interaction" ? { id: "approval" } : undefined,
      });
      const daemon = new ConnectorDaemon((event) => events.push(event), async () => [], journal, timelines);
      await daemon.handle({
        type: "request", requestId: "reload", request: {
          type: "session_command", commandId: "reload-command", session,
          command: { type: "reload_history" },
        },
      });
      expect(events).toContainEqual(expect.objectContaining({
        type: "response", success: false,
        error: "Finish or stop the current turn and clear queued messages before reloading history.",
      }));
      expect(mocks.stopSession).not.toHaveBeenCalled();
      expect(mocks.command).not.toHaveBeenCalled();
      await daemon.stop();
      await timelines.close();
      await journal.close();
    },
  );

  it("follows a session its provider moved, at open and while it runs", async () => {
    const { journal, timelines } = await openJournal();
    const events: HostConnectorEventPayload[] = [];
    const moved = (id: string) => ({
      providerSessionId: id,
      providerSessionPath: `/sessions/${id}.jsonl`,
    });
    const metadata = () =>
      events.filter((event) => event.type === "session_metadata");
    const live = runtime();
    mocks.getOrStart.mockResolvedValue(live);
    mocks.movedSession.mockReturnValue(moved("continued"));
    const daemon = new ConnectorDaemon((event) => events.push(event), async () => [], journal, timelines);
    const open = (requestId: string) =>
      daemon.handle({ type: "request", requestId, request: { type: "open_session", session } });

    // A server that cannot take the move is not sent one, but the connector
    // still records the session it actually holds.
    await open("before-capability");
    expect(metadata()).toEqual([]);
    expect(journal.sessionDescriptor("session")).toMatchObject(moved("continued"));
    await expect(timelines.readTranscript("session", "continued")).resolves.toEqual([]);

    await daemon.handle({
      type: "sync",
      connectionEpoch: "connection-1",
      activeSessionIds: ["session"],
      serverInfo: {
        protocolVersion: HOST_CONNECTOR_PROTOCOL_VERSION,
        capabilities: ["session-sync-v1", "session-move-v1"],
      },
    });
    // Every open repeats the move until the server asks for the new session.
    await open("stale-server");
    expect(metadata()).toEqual([
      { type: "session_metadata", sessionId: "session", patch: moved("continued") },
    ]);
    events.length = 0;
    await daemon.handle({
      type: "request",
      requestId: "current-server",
      request: { type: "open_session", session: { ...session, ...moved("continued") } },
    });
    expect(metadata()).toEqual([]);

    // The provider moves the live session again.
    mocks.get.mockReturnValue(live);
    mocks.movedSession.mockReturnValue(moved("continued-again"));
    await mocks.registryOptions!.sessionMoved!("session", live);
    await vi.waitFor(() => {
      expect(metadata()).toEqual([
        { type: "session_metadata", sessionId: "session", patch: moved("continued-again") },
      ]);
    });
    expect(journal.sessionDescriptor("session")).toMatchObject(moved("continued-again"));
    await expect(timelines.readTranscript("session", "continued-again")).resolves.toEqual([]);

    await daemon.stop();
    await timelines.close();
    await journal.close();
  });

  it("restarts the provider when it cannot abort a running turn", async () => {
    const { journal, timelines } = await openJournal();
    const events: HostConnectorEventPayload[] = [];
    const busy = { ...mocks.snapshot(), status: "running", activeTurn: { startedAt: 42, phase: "responding" } };
    mocks.snapshot.mockReturnValue(busy);
    mocks.command.mockRejectedValue(new Error("Timed out waiting for Oh My Pi abort."));
    const daemon = new ConnectorDaemon((event) => events.push(event), async () => [], journal, timelines);
    await daemon.handle({
      type: "request", requestId: "stop", request: {
        type: "session_command", commandId: "stop-command", session,
        command: { type: "abort" },
      },
    });
    expect(events).toContainEqual(expect.objectContaining({ type: "response", success: true }));
    expect(mocks.command).toHaveBeenCalledOnce();
    expect(mocks.stopSession).toHaveBeenCalledWith("session");
    expect(mocks.getOrStart).toHaveBeenCalledTimes(2);
    expect(mocks.getOrStart).toHaveBeenLastCalledWith(
      expect.objectContaining({ sessionId: "session" }),
      { hydrateHistory: false },
    );
    await daemon.stop();
    await timelines.close();
    await journal.close();
  });

  it.each([
    ["aborts the foreground turn without restarting", "responding", undefined],
    ["aborts without restarting while background work remains", "waiting", undefined],
    ["reports a failed abort once the turn already ended", "responding", new Error("Abort failed.")],
  ] as const)("%s", async (_case, phase, failure) => {
    const { journal, timelines } = await openJournal();
    const events: HostConnectorEventPayload[] = [];
    const busy = { ...mocks.snapshot(), status: "running", activeTurn: { startedAt: 42, phase } };
    mocks.snapshot.mockReturnValue(busy);
    mocks.command.mockImplementation(async () => {
      mocks.snapshot.mockReturnValue({ ...busy, status: "idle", activeTurn: null });
      if (failure) throw failure;
      return {};
    });
    const daemon = new ConnectorDaemon((event) => events.push(event), async () => [], journal, timelines);
    await daemon.handle({
      type: "request", requestId: "stop", request: {
        type: "session_command", commandId: "stop-command", session,
        command: { type: "abort" },
      },
    });
    expect(events).toContainEqual(expect.objectContaining(
      failure
        ? { type: "response", success: false, error: expect.stringContaining(failure.message) }
        : { type: "response", success: true },
    ));
    expect(mocks.command).toHaveBeenCalledOnce();
    expect(mocks.stopSession).not.toHaveBeenCalled();
    await daemon.stop();
    await timelines.close();
    await journal.close();
  });

  it("dispatches provider-neutral workspace file operations", async () => {
    const { journal, timelines } = await openJournal();
    const events: HostConnectorEventPayload[] = [];
    const daemon = new ConnectorDaemon(
      (event) => events.push(event),
      async () => [],
      journal,
      timelines,
    );

    await daemon.handle({
      type: "request",
      requestId: "list-files",
      request: {
        type: "list_workspace_directory",
        target: { transport: "ssh", alias: "workstation" },
        root: "/srv/project",
        path: "src",
      },
    });
    await daemon.handle({
      type: "request",
      requestId: "read-file",
      request: {
        type: "read_workspace_file",
        target: { transport: "local" },
        root: "/srv/project",
        path: "README.md",
      },
    });

    expect(mocks.listWorkspaceDirectory).toHaveBeenCalledWith(
      { transport: "ssh", alias: "workstation" },
      "/srv/project",
      "src",
    );
    await daemon.handle({
      type: "request",
      requestId: "read-image",
      request: {
        type: "read_workspace_file",
        target: { transport: "local" },
        root: "/srv/project",
        path: "shot.png",
        images: true,
      },
    });
    await daemon.handle({
      type: "request",
      requestId: "read-diff",
      request: {
        type: "read_workspace_file_diff",
        target: { transport: "local" },
        root: "/srv/project",
        path: "src/new.ts",
        originalPath: "src/old.ts",
      },
    });

    expect(mocks.readWorkspaceFile).toHaveBeenNthCalledWith(
      1,
      { transport: "local" },
      "/srv/project",
      "README.md",
    );
    expect(mocks.readWorkspaceFile).toHaveBeenNthCalledWith(
      2,
      { transport: "local" },
      "/srv/project",
      "shot.png",
      { images: true },
    );
    expect(mocks.readWorkspaceFileDiff).toHaveBeenCalledWith(
      { transport: "local" },
      "/srv/project",
      "src/new.ts",
      "src/old.ts",
    );

    expect(events).toEqual(
      ["list-files", "read-file", "read-image", "read-diff"].map((requestId) =>
        expect.objectContaining({ type: "response", requestId, success: true }),
      ),
    );

    // A comparison other than the default reaches the host; the default
    // keeps the call an older host script understands.
    mocks.listWorkspaceChanges.mockResolvedValue({
      compare: "all", base: null, files: [],
      total: { files: 0, additions: 0, deletions: 0 }, truncated: false,
    });
    for (const [requestId, compare] of [["diff-all", "all"], ["diff-plain", "uncommitted"]]) {
      await daemon.handle({
        type: "request",
        requestId,
        request: {
          type: "read_workspace_file_diff",
          target: { transport: "local" },
          root: "/srv/project",
          path: "src/new.ts",
          compare: compare as "all" | "uncommitted",
        },
      });
    }
    await daemon.handle({
      type: "request",
      requestId: "list-changes",
      request: {
        type: "list_workspace_changes",
        target: { transport: "local" },
        root: "/srv/project",
        compare: "all",
      },
    });
    expect(mocks.readWorkspaceFileDiff.mock.calls.slice(1)).toEqual([
      [{ transport: "local" }, "/srv/project", "src/new.ts", undefined, "all"],
      [{ transport: "local" }, "/srv/project", "src/new.ts", undefined],
    ]);
    expect(mocks.listWorkspaceChanges).toHaveBeenCalledWith(
      { transport: "local" },
      "/srv/project",
      "all",
    );
    await daemon.stop();
    await timelines.close();
    await journal.close();
  });

  it("blocks branch switches with the agents busy on the same host", async () => {
    const { journal, timelines } = await openJournal();
    const events: HostConnectorEventPayload[] = [];
    const sessions = {
      running: { ...session, sessionId: "running", cwd: "/repo/app" },
      queued: { ...session, sessionId: "queued", cwd: "/repo" },
      idle: { ...session, sessionId: "idle", cwd: "/idle" },
      remote: {
        ...session,
        sessionId: "remote",
        target: { transport: "ssh" as const, alias: "workstation" },
        cwd: "/remote",
      },
    };
    for (const descriptor of Object.values(sessions)) {
      await journal.recordSession(descriptor);
    }
    const base = mocks.snapshot();
    const snapshots: Record<string, unknown> = {
      running: { ...base, status: "running", queuedMessages: [] },
      queued: { ...base, status: "idle", state: {}, queuedMessages: base.queuedMessages },
      idle: { ...base, status: "idle", state: {}, queuedMessages: [] },
      remote: { ...base, status: "running", queuedMessages: [] },
    };
    mocks.get.mockImplementation((sessionId: string) =>
      runtime(() => snapshots[sessionId] as { status: string }),
    );
    mocks.switchGitBranch.mockResolvedValue({ status: "agent_running" });
    const daemon = new ConnectorDaemon(
      (event) => events.push(event),
      async () => [],
      journal,
      timelines,
    );

    await daemon.handle({
      type: "request",
      requestId: "switch",
      request: {
        type: "switch_git_branch",
        target: { transport: "local", shellMode: "interactive" },
        path: "/repo",
        branch: { kind: "local", name: "feature" },
        stash: true,
      },
    });

    expect(mocks.switchGitBranch).toHaveBeenCalledWith(
      { transport: "local", shellMode: "interactive" },
      "/repo",
      {
        branch: { kind: "local", name: "feature" },
        stash: true,
        busyPaths: ["/repo/app", "/repo"],
      },
    );
    expect(events).toEqual([
      expect.objectContaining({
        type: "response",
        requestId: "switch",
        success: true,
        data: { status: "agent_running" },
      }),
    ]);
    await daemon.stop();
    await timelines.close();
    await journal.close();
  });

  it("creates and removes worktrees on the requested host", async () => {
    const { journal, timelines } = await openJournal();
    const events: HostConnectorEventPayload[] = [];
    const worktree = { path: "/wt/topic", worktreePath: "/wt/topic", name: "topic", branch: "topic" };
    mocks.createGitWorktree.mockResolvedValue(worktree);
    mocks.removeGitWorktree.mockResolvedValue({ removed: true });
    const daemon = new ConnectorDaemon(
      (event) => events.push(event),
      async () => [],
      journal,
      timelines,
    );
    const target = { transport: "ssh" as const, alias: "workstation", shellMode: "login" as const };

    await daemon.handle({
      type: "request",
      requestId: "create",
      request: {
        type: "create_git_worktree",
        target,
        path: "/repo",
        base: { kind: "remote", remote: "origin", name: "main" },
        branch: "topic",
      },
    });
    await daemon.handle({
      type: "request",
      requestId: "remove",
      request: { type: "remove_git_worktree", target, path: "/wt/topic" },
    });

    expect(mocks.createGitWorktree).toHaveBeenCalledWith(target, "/repo", {
      base: { kind: "remote", remote: "origin", name: "main" },
      branch: "topic",
    });
    expect(mocks.removeGitWorktree).toHaveBeenCalledWith(target, "/wt/topic");
    expect(events).toEqual([
      expect.objectContaining({ requestId: "create", success: true, data: worktree }),
      expect.objectContaining({ requestId: "remove", success: true, data: { removed: true } }),
    ]);
    await daemon.stop();
    await timelines.close();
    await journal.close();
  });

  it("reads usage without entering the durable provider-command ledger", async () => {
    const { journal, timelines } = await openJournal();
    const events: HostConnectorEventPayload[] = [];
    const usage = { planType: "plus", windows: [] };
    mocks.command.mockResolvedValueOnce(usage);
    mocks.get.mockReturnValueOnce(runtime());
    const daemon = new ConnectorDaemon(
      (event) => events.push(event),
      async () => [],
      journal,
      timelines,
    );

    await daemon.handle({
      type: "request",
      requestId: "usage-request",
      request: {
        type: "session_command",
        commandId: "usage-command",
        session,
        command: { type: "show_usage" },
      },
    });

    expect(mocks.command).toHaveBeenCalledWith({ type: "show_usage" });
    expect(mocks.getOrStart).not.toHaveBeenCalled();
    expect(journal.commandEntry("usage-command")).toBeUndefined();
    expect(events).toContainEqual({
      type: "response",
      requestId: "usage-request",
      success: true,
      data: { commandResult: usage },
    });
    await daemon.stop();
    await timelines.close();
    await journal.close();
  });

  it("reads usage concurrently with an active provider command", async () => {
    const { journal, timelines } = await openJournal();
    const finishCommand = deferred<unknown>();
    const usage = { planType: "plus", windows: [] };
    mocks.get.mockReturnValue(runtime());
    mocks.command.mockImplementation((input: { type?: string }) =>
      input.type === "show_usage"
        ? Promise.resolve(usage)
        : finishCommand.promise,
    );
    const events: HostConnectorEventPayload[] = [];
    const daemon = new ConnectorDaemon(
      (event) => events.push(event),
      async () => [],
      journal,
      timelines,
    );

    const runningCommand = daemon.handle(command("provider-command"));
    await vi.waitFor(() => expect(mocks.command).toHaveBeenCalledOnce());
    await daemon.handle({
      type: "request",
      requestId: "usage-request",
      request: {
        type: "session_command",
        commandId: "usage-command",
        session,
        command: { type: "show_usage" },
      },
    });

    expect(events).toContainEqual({
      type: "response",
      requestId: "usage-request",
      success: true,
      data: { commandResult: usage },
    });
    expect(events).not.toContainEqual(
      expect.objectContaining({ requestId: "provider-command" }),
    );

    finishCommand.resolve({ queued: true, id: "message-1" });
    await runningCommand;
    await daemon.stop();
    await timelines.close();
    await journal.close();
  });

  it("executes simultaneous deliveries of one command only once", async () => {
    const { journal, timelines } = await openJournal();
    const events: HostConnectorEventPayload[] = [];
    const daemon = new ConnectorDaemon(
      (event) => events.push(event),
      async () => [],
      journal,
      timelines,
    );

    await Promise.all([
      daemon.handle(command("request-1")),
      daemon.handle(command("request-2")),
    ]);

    expect(mocks.command).toHaveBeenCalledTimes(1);
    expect(events.filter((event) => event.type === "response")).toEqual([
      expect.objectContaining({
        type: "response",
        requestId: "request-1",
        success: true,
      }),
      expect.objectContaining({
        type: "response",
        requestId: "request-2",
        success: true,
      }),
    ]);
    await timelines.close();
    await journal.close();
  });

  it("journals an adopted provider thread and resets the existing timeline", async () => {
    const { file, journal, timelines } = await openJournal();
    const events: HostConnectorEventPayload[] = [];
    const openTimeline = vi.spyOn(timelines, "openSession");
    const activeRuntime = runtime();
    mocks.getOrStart.mockResolvedValue(activeRuntime);
    mocks.changeSessionHistory.mockResolvedValueOnce({
      session: {
        providerSessionId: "edited-provider-session",
        providerSessionPath: "/sessions/edited-provider-session.jsonl",
        name: null,
        firstMessage: null,
        messageCount: 0,
        createdAt: new Date(1_000),
        modifiedAt: new Date(2_000),
      },
      draft: "Rewrite this prompt",
      replacesCurrentSession: true,
    });
    const daemon = new ConnectorDaemon(
      (event) => events.push(event),
      async () => [],
      journal,
      timelines,
    );

    await daemon.handle({
      type: "request",
      requestId: "edit-request",
      request: {
        type: "session_command",
        commandId: "edit-command",
        session,
        command: {
          type: "edit_message",
          messageId: "turn-1:user:0",
        },
      },
    });

    expect(mocks.changeSessionHistory).toHaveBeenCalledWith(activeRuntime, {
      type: "edit_message",
      messageId: "turn-1:user:0",
    });
    expect(openTimeline).toHaveBeenLastCalledWith(
      "session",
      "edited-provider-session",
      mocks.snapshot(),
      false,
    );
    await daemon.handle({
      type: "request",
      requestId: "stale-open-request",
      request: { type: "open_session", session },
    });
    expect(openTimeline).toHaveBeenCalledTimes(2);
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      const row = db.prepare("SELECT state_json FROM sessions WHERE session_id = ?").get("session")!;
      expect(JSON.parse(String(row.state_json)).descriptor).toMatchObject({
        sessionId: "session",
        providerSessionId: "edited-provider-session",
        providerSessionPath: "/sessions/edited-provider-session.jsonl",
      });
    } finally { db.close(); }
    expect(events).toContainEqual({
      type: "response",
      requestId: "edit-request",
      success: true,
      data: {
        sessionChange: expect.objectContaining({
          replacesCurrentSession: true,
          draft: "Rewrite this prompt",
        }),
      },
    });
    await daemon.stop();
    await timelines.close();
    await journal.close();
  });

  it("resets unchanged native identity on rewind and reuses the durable result after restart", async () => {
    const { file, journal, timelineDirectory, timelines } = await openJournal();
    const activeRuntime = runtime();
    mocks.getOrStart.mockResolvedValue(activeRuntime);
    const openTimeline = vi.spyOn(timelines, "openSession");
    mocks.changeSessionHistory.mockResolvedValueOnce({
      session: {
        providerSessionId: session.providerSessionId,
        providerSessionPath: session.providerSessionPath,
      },
      draft: "Restore this prompt",
      replacesCurrentSession: true,
    });
    const request: HostConnectorCommand = {
      type: "request",
      requestId: "rewind-first",
      request: {
        type: "session_command",
        commandId: "rewind-command",
        session,
        command: {
          type: "rewind",
          messageId: "native-user",
          mode: "conversation",
        },
      },
    };
    const firstEvents: HostConnectorEventPayload[] = [];
    const first = new ConnectorDaemon(
      (event) => firstEvents.push(event),
      async () => [],
      journal,
      timelines,
    );
    await first.handle(request);
    expect(openTimeline).toHaveBeenLastCalledWith(
      "session",
      session.providerSessionId,
      mocks.snapshot(),
      true,
    );
    expect(mocks.changeSessionHistory).toHaveBeenCalledTimes(1);
    expect(firstEvents).toContainEqual(
      expect.objectContaining({ type: "response", success: true }),
    );
    await first.stop();
    await timelines.close();
    await journal.close();

    const restored = await ConnectorStateJournal.open(file);
    const restoredTimelines = await ConnectorTimelineStore.open(
      timelineDirectory,
    );
    const replay: HostConnectorEventPayload[] = [];
    const second = new ConnectorDaemon(
      (event) => replay.push(event),
      async () => [],
      restored,
      restoredTimelines,
    );
    await second.handle({ ...request, requestId: "rewind-retry" });
    expect(mocks.changeSessionHistory).toHaveBeenCalledTimes(1);
    expect(replay).toContainEqual(
      expect.objectContaining({
        type: "response",
        success: true,
        data: {
          sessionChange: expect.objectContaining({
            draft: "Restore this prompt",
            replacesCurrentSession: true,
          }),
        },
      }),
    );
    await second.stop();
    await restoredTimelines.close();
    await restored.close();
  });

  it("reuses an accepted result after a daemon restart", async () => {
    const { file, journal, timelineDirectory, timelines } = await openJournal();
    const firstEvents: HostConnectorEventPayload[] = [];
    const first = new ConnectorDaemon(
      (event) => firstEvents.push(event),
      async () => [],
      journal,
      timelines,
    );
    await first.handle(command("request-1"));
    await timelines.close();
    await journal.close();

    mocks.getOrStart.mockClear();
    mocks.command.mockClear();
    const restored = await ConnectorStateJournal.open(file);
    const restoredTimelines = await ConnectorTimelineStore.open(
      timelineDirectory,
    );
    const secondEvents: HostConnectorEventPayload[] = [];
    const second = new ConnectorDaemon(
      (event) => secondEvents.push(event),
      async () => [],
      restored,
      restoredTimelines,
    );
    await second.handle(command("request-2"));

    expect(mocks.getOrStart).not.toHaveBeenCalled();
    expect(mocks.command).not.toHaveBeenCalled();
    expect(secondEvents).toEqual([
      expect.objectContaining({
        type: "response",
        requestId: "request-2",
        success: true,
        data: {},
      }),
    ]);
    await restoredTimelines.close();
    await restored.close();
  });

  it("stops journaled sessions that the server no longer authorizes", async () => {
    const { journal, timelines } = await openJournal();
    await journal.recordSession(session);
    const daemon = new ConnectorDaemon(
      vi.fn(),
      async () => [],
      journal,
      timelines,
    );

    await daemon.handle({
      type: "sync",
      connectionEpoch: "connection-1",
      activeSessionIds: [],
    });

    expect(mocks.stopSession).toHaveBeenCalledWith("session");
    expect(journal.sessionIds()).toEqual([]);
    await timelines.close();
    await journal.close();
  });

  it("persists runtime events before forwarding them to a subscriber", async () => {
    const { journal, timelines } = await openJournal();
    const emitted: HostConnectorEventPayload[] = [];
    let observer: ((event: AgentRuntimeEnvelope) => void) | undefined;
    mocks.observe.mockImplementation((value) => {
      observer = value;
      return () => {};
    });
    const daemon = new ConnectorDaemon(
      (event) => emitted.push(event),
      async () => [],
      journal,
      timelines,
    );
    await daemon.handle({
      type: "sync",
      connectionEpoch: "connection-1",
      activeSessionIds: ["session"],
      serverInfo: {
        protocolVersion: HOST_CONNECTOR_PROTOCOL_VERSION,
        capabilities: ["session-sync-v1"],
      },
    });
    await daemon.handle({
      type: "request",
      requestId: "subscribe",
      request: {
        type: "subscribe_session",
        subscriptionId: "subscription",
        session,
      },
    });
    emitted.length = 0;
    observer?.({
      epoch: "runtime-ephemeral",
      sequence: 99,
      type: "runtime_event",
      data: { type: "turn_start" },
    });

    expect(emitted).toEqual([]);
    await timelines.flush("session");
    await vi.waitFor(() => {
      expect(emitted).toEqual([
        expect.objectContaining({
          type: "session_event",
          envelope: expect.objectContaining({
            epoch: expect.any(String),
            sequence: 1,
            data: expect.objectContaining({
              type: "turn_start",
              overtchatRecordedAt: expect.any(Number),
            }),
          }),
        }),
      ]);
    });
    await daemon.stop();
    await timelines.close();
    await journal.close();
  });

  it("publishes a session-directory snapshot and updates without a detail subscription", async () => {
    const { journal, timelines } = await openJournal();
    const emitted: HostConnectorEventPayload[] = [];
    let observer: ((event: AgentRuntimeEnvelope) => void) | undefined;
    mocks.observe.mockImplementation((value) => {
      observer = value;
      return () => {};
    });
    const daemon = new ConnectorDaemon(
      (event) => emitted.push(event),
      async () => [],
      journal,
      timelines,
    );
    await daemon.handle({
      type: "sync",
      connectionEpoch: "connection-1",
      activeSessionIds: ["session"],
      serverInfo: {
        protocolVersion: HOST_CONNECTOR_PROTOCOL_VERSION,
        capabilities: [],
      },
    });
    expect(emitted).toContainEqual({
      type: "session_directory",
      sessions: [{ sessionId: "session", runtimeStatus: "idle" }],
    });
    await daemon.handle({
      type: "request",
      requestId: "open",
      request: { type: "open_session", session },
    });

    const entry = (overrides: Record<string, unknown>) => ({
      type: "session_update",
      session: {
        sessionId: "session",
        runtimeStatus: "running",
        turnStartedAt: 42,
        attention: null,
        lastTurn: null,
        ...overrides,
      },
    });
    const event = (sequence: number) =>
      observer?.({
        epoch: "runtime-ephemeral",
        sequence,
        type: "runtime_event",
        data: { type: "message_update" },
      });
    expect(emitted).toContainEqual(entry({}));
    emitted.length = 0;
    const lastTurn = { outcome: "completed", startedAt: 42, endedAt: 90, preview: "Done." };
    mocks.directoryStatus.mockReturnValue({ runtimeStatus: "idle", turnStartedAt: null, lastTurn });
    event(1);
    await timelines.flush("session");
    await vi.waitFor(() =>
      expect(emitted).toContainEqual(entry({ runtimeStatus: "idle", turnStartedAt: null, lastTurn })),
    );
    // Envelopes that leave the summary unchanged do not republish it.
    event(2);
    event(3);
    const attention = { kind: "approval", id: "request", requestedAt: 95, title: "Allow Bash", detail: "npm ci" };
    mocks.directoryStatus.mockReturnValue({ turnStartedAt: 92, attention, lastTurn });
    event(4);
    event(5);
    await timelines.flush("session");
    await vi.waitFor(() =>
      expect(emitted).toContainEqual(entry({ turnStartedAt: 92, attention, lastTurn })),
    );
    expect(emitted.filter((event) => event.type === "session_update")).toHaveLength(2);
    expect(emitted).not.toContainEqual(
      expect.objectContaining({ type: "session_event" }),
    );
    await daemon.stop();
    await timelines.close();
    await journal.close();
  });

  it("coalesces consecutive growing turn projections into one durable update", async () => {
    const { journal, timelines } = await openJournal();
    const emitted: HostConnectorEventPayload[] = [];
    let observer: ((event: AgentRuntimeEnvelope) => void) | undefined;
    mocks.observe.mockImplementation((value) => {
      observer = value;
      return () => {};
    });
    const daemon = new ConnectorDaemon(
      (event) => emitted.push(event),
      async () => [],
      journal,
      timelines,
    );
    await daemon.handle({
      type: "sync",
      connectionEpoch: "connection-1",
      activeSessionIds: ["session"],
      serverInfo: {
        protocolVersion: HOST_CONNECTOR_PROTOCOL_VERSION,
        capabilities: ["session-sync-v1"],
      },
    });
    await daemon.handle({
      type: "request",
      requestId: "subscribe",
      request: { type: "subscribe_session", subscriptionId: "subscription", session },
    });
    emitted.length = 0;

    for (const content of ["a", "ab", "abc"]) {
      observer?.({
        epoch: "runtime-ephemeral",
        sequence: content.length,
        type: "runtime_event",
        data: {
          type: "overtchat_turn_update",
          turnId: "turn-1",
          messages: [{ role: "assistant", content }],
        },
      });
    }
    await timelines.flush("session");

    await vi.waitFor(() => {
      expect(emitted).toEqual([
        expect.objectContaining({
          type: "session_event",
          envelope: expect.objectContaining({
            sequence: 1,
            data: expect.objectContaining({
              type: "overtchat_turn_update",
              messages: [{ role: "assistant", content: "abc" }],
            }),
          }),
        }),
      ]);
    });
    await daemon.stop();
    await timelines.close();
    await journal.close();
  });

  it("freezes capture before service shutdown can publish a synthetic exit", async () => {
    const { journal, timelines } = await openJournal();
    const order: string[] = [];
    let observer: ((event: AgentRuntimeEnvelope) => void) | undefined;
    let observing = true;
    mocks.observe.mockImplementation((value) => {
      observer = value;
      observing = true;
      return () => {
        observing = false;
        order.push("capture-frozen");
      };
    });
    mocks.stopAll.mockImplementation(async () => {
      order.push("providers-stopped");
      if (observing) {
        observer?.({
          epoch: "runtime-ephemeral",
          sequence: 1,
          type: "snapshot",
          data: { ...mocks.snapshot(), status: "exited" },
        });
      }
    });
    const daemon = new ConnectorDaemon(vi.fn(), async () => [], journal, timelines);
    await daemon.handle({
      type: "request",
      requestId: "open",
      request: { type: "open_session", session },
    });

    await daemon.stop();

    expect(order).toEqual(["capture-frozen", "providers-stopped"]);
    await expect(timelines.sync("session")).resolves.toMatchObject({
      reset: true,
      snapshot: { status: "running" },
    });
    await timelines.close();
    await journal.close();
  });

  it("drains an accepted command before shutting down its stores and runtimes", async () => {
    const { journal, timelines } = await openJournal();
    let finishCommand: (() => void) | undefined;
    mocks.command.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishCommand = () => resolve({ queued: true, id: "message-1" });
        }),
    );
    const emitted: HostConnectorEventPayload[] = [];
    const daemon = new ConnectorDaemon(
      (event) => emitted.push(event),
      async () => [],
      journal,
      timelines,
    );
    const handling = daemon.handle(command("request-1"));
    await vi.waitFor(() => expect(mocks.command).toHaveBeenCalledOnce());

    let stopped = false;
    const stopping = daemon.stop().then(() => {
      stopped = true;
    });
    await Promise.resolve();
    expect(stopped).toBe(false);
    expect(mocks.stopAll).not.toHaveBeenCalled();

    finishCommand?.();
    await handling;
    await stopping;

    expect(emitted).toContainEqual(
      expect.objectContaining({
        type: "response",
        requestId: "request-1",
        success: true,
      }),
    );
    expect(journal.commandEntry("message-1")).toMatchObject({
      status: "completed",
      result: { success: true },
    });
    expect(mocks.stopAll).toHaveBeenCalledOnce();
    await timelines.close();
    await journal.close();
  });

  it.each(["queue", "reload_history"] as const)("bounds shutdown when an accepted %s never settles", async (type) => {
    const { journal, timelines } = await openJournal();
    const action = type === "reload_history" ? mocks.stopSession : mocks.command;
    const pending = deferred<void>();
    action.mockReturnValueOnce(pending.promise);
    const emitted: HostConnectorEventPayload[] = [];
    const daemon = new ConnectorDaemon(
      (event) => emitted.push(event),
      async () => [],
      journal,
      timelines,
      undefined,
      5,
    );
    const request = command("request-1");
    if (type === "reload_history" && request.type === "request" &&
      request.request.type === "session_command") {
      mocks.snapshot.mockReturnValue({
        ...mocks.snapshot(), status: "idle", state: { isStreaming: false }, queuedMessages: [],
      });
      request.request.command = { type };
    }
    const handling = daemon.handle(request);
    await vi.waitFor(() => expect(action).toHaveBeenCalledOnce());

    const stopped = daemon.stop().then(() => true);
    await expect(
      Promise.race([
        stopped,
        new Promise<false>((resolve) => setTimeout(() => resolve(false), 250)),
      ]),
    ).resolves.toBe(true);
    await handling;

    expect(journal.commandEntry("message-1")).toMatchObject({
      status: "pending",
    });
    expect(emitted).toContainEqual(
      expect.objectContaining({
        type: "response",
        requestId: "request-1",
        success: false,
        error: expect.stringContaining("will not replay it automatically"),
      }),
    );
    await timelines.close();
    await journal.close();
    pending.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
    // Late settlement cannot restart the agent or touch the closed stores.
    expect(mocks.getOrStart).toHaveBeenCalledOnce();
  });

  it("rejects a late runtime queue write after journal shutdown", async () => {
    const { file, journal, timelines } = await openJournal();
    await journal.recordSession(session);
    const daemon = new ConnectorDaemon(vi.fn(), async () => [], journal, timelines);
    const saveQueuedMessages = mocks.registryOptions?.saveQueuedMessages;
    expect(saveQueuedMessages).toBeTypeOf("function");

    await daemon.stop();
    await timelines.close();
    await journal.close();
    const persistedBeforeLateWrite = await readFile(file, "utf8");

    await expect(
      saveQueuedMessages?.("session", [
        { id: "late-message", message: "Run later", status: "pending" },
      ]),
    ).rejects.toThrow();

    expect(() => journal.sessionQueue("session")).toThrow("state journal is closed");
    const restored = await ConnectorStateJournal.open(file);
    expect(restored.sessionQueue("session")).toEqual([]);
    await restored.close();
    await expect(readFile(file, "utf8")).resolves.toBe(
      persistedBeforeLateWrite,
    );
  });

  it("does not let a late open continuation write after shutdown", async () => {
    const { file, journal, timelines } = await openJournal();
    const started = deferred<ReturnType<typeof runtime>>();
    mocks.getOrStart.mockReturnValueOnce(started.promise);
    mocks.stopAll.mockReturnValueOnce(new Promise(() => {}));
    const emitted: HostConnectorEventPayload[] = [];
    const daemon = new ConnectorDaemon(
      (event) => emitted.push(event),
      async () => [],
      journal,
      timelines,
      undefined,
      1,
    );
    const handling = daemon.handle({
      type: "request",
      requestId: "open",
      request: { type: "open_session", session },
    });
    await vi.waitFor(() => expect(mocks.getOrStart).toHaveBeenCalledOnce());

    await daemon.stop();
    await timelines.close();
    await journal.close();
    started.resolve(runtime());
    await handling;

    const persisted = new DatabaseSync(file, { readOnly: true });
    try { expect(persisted.prepare("SELECT session_id FROM sessions").all()).toEqual([]); }
    finally { persisted.close(); }
    expect(mocks.stopSession).toHaveBeenCalledWith("session");
    expect(emitted).toContainEqual(
      expect.objectContaining({
        type: "response",
        requestId: "open",
        success: false,
        error: "The Host Connector is shutting down.",
      }),
    );
  });

  it("does not let a late create continuation write after shutdown", async () => {
    const { file, journal, timelines } = await openJournal();
    const created = deferred<Awaited<ReturnType<typeof mocks.create>>>();
    mocks.create.mockReturnValueOnce(created.promise);
    const emitted: HostConnectorEventPayload[] = [];
    const daemon = new ConnectorDaemon(
      (event) => emitted.push(event),
      async () => [],
      journal,
      timelines,
      undefined,
      1,
    );
    const handling = daemon.handle({
      type: "request",
      requestId: "create",
      request: {
        type: "create_session",
        sessionId: "session",
        workspace,
        launchConfig: {},
      },
    });
    await vi.waitFor(() => expect(mocks.create).toHaveBeenCalledOnce());

    await daemon.stop();
    await timelines.close();
    await journal.close();
    created.resolve({
      runtime: runtime(),
      session: {
        providerSessionId: session.providerSessionId,
        providerSessionPath: session.providerSessionPath,
        name: null,
        firstMessage: null,
        messageCount: 0,
        createdAt: new Date(0),
        modifiedAt: new Date(0),
      },
    });
    await handling;

    const persisted = new DatabaseSync(file, { readOnly: true });
    try { expect(persisted.prepare("SELECT session_id FROM sessions").all()).toEqual([]); }
    finally { persisted.close(); }
    expect(mocks.stopSession).toHaveBeenCalledWith("session");
    expect(emitted).toContainEqual(
      expect.objectContaining({
        type: "response",
        requestId: "create",
        success: false,
        error: "The Host Connector is shutting down.",
      }),
    );
  });

  it("invalidates the shared provider catalog after a failed launch", async () => {
    const { journal, timelines } = await openJournal();
    mocks.create.mockRejectedValueOnce(new Error("launch failed"));
    const emitted: HostConnectorEventPayload[] = [];
    const daemon = new ConnectorDaemon(
      (event) => emitted.push(event),
      async () => [],
      journal,
      timelines,
    );
    const catalogs = Reflect.get(daemon, "providerCatalogs") as {
      invalidate: (descriptor: unknown) => void;
    };
    const invalidate = vi.spyOn(catalogs, "invalidate");

    await daemon.handle({
      type: "request",
      requestId: "create",
      request: {
        type: "create_session",
        sessionId: "session",
        workspace,
        launchConfig: {},
      },
    });

    expect(invalidate).toHaveBeenCalledWith(
      expect.objectContaining({ workspaceId: "workspace" }),
    );
    expect(emitted).toContainEqual(
      expect.objectContaining({
        type: "response",
        requestId: "create",
        success: false,
        error: "launch failed",
      }),
    );
    await daemon.stop();
    await timelines.close();
    await journal.close();
  });

  it("discards a subscription that resolves after bounded shutdown", async () => {
    const { journal, timelines } = await openJournal();
    const subscribed = deferred<
      Awaited<ReturnType<ConnectorTimelineStore["subscribe"]>>
    >();
    vi.spyOn(timelines, "subscribe").mockReturnValueOnce(subscribed.promise);
    const unsubscribe = vi.fn();
    const emitted: HostConnectorEventPayload[] = [];
    const daemon = new ConnectorDaemon(
      (event) => emitted.push(event),
      async () => [],
      journal,
      timelines,
      undefined,
      1,
    );
    const handling = daemon.handle({
      type: "request",
      requestId: "subscribe",
      request: {
        type: "subscribe_session",
        subscriptionId: "subscription",
        session,
      },
    });
    await vi.waitFor(() => expect(timelines.subscribe).toHaveBeenCalledOnce());

    await daemon.stop();
    await timelines.close();
    await journal.close();
    subscribed.resolve({
      sync: {
        reset: true,
        cursor: { epoch: "timeline", sequence: 0 },
        snapshot: mocks.snapshot(),
      },
      unsubscribe,
    });
    await handling;

    expect(unsubscribe).toHaveBeenCalledOnce();
    expect(mocks.acquireLease).not.toHaveBeenCalled();
    expect(
      (Reflect.get(daemon, "subscriptions") as Map<string, unknown>).size,
    ).toBe(0);
    expect(emitted).toContainEqual(
      expect.objectContaining({
        type: "response",
        requestId: "subscribe",
        success: false,
        error: "The Host Connector is shutting down.",
      }),
    );
  });

  it("releases live subscribers when timeline persistence becomes fatal", async () => {
    const { journal, timelines } = await openJournal();
    let observer: ((event: AgentRuntimeEnvelope) => void) | undefined;
    const releaseRuntime = vi.fn();
    mocks.observe.mockImplementation((value) => {
      observer = value;
      return () => {};
    });
    mocks.acquireLease.mockReturnValue(releaseRuntime);
    const fail = vi.fn();
    const daemon = new ConnectorDaemon(
      vi.fn(),
      async () => [],
      journal,
      timelines,
      fail,
    );
    await daemon.handle({
      type: "sync",
      connectionEpoch: "connection-1",
      activeSessionIds: ["session"],
      serverInfo: {
        protocolVersion: HOST_CONNECTOR_PROTOCOL_VERSION,
        capabilities: ["session-sync-v1"],
      },
    });
    await daemon.handle({
      type: "request",
      requestId: "subscribe",
      request: { type: "subscribe_session", subscriptionId: "subscription", session },
    });
    vi.spyOn(timelines, "commit").mockRejectedValueOnce(
      new Error("timeline fsync failed"),
    );

    observer?.({
      epoch: "runtime-ephemeral",
      sequence: 1,
      type: "runtime_event",
      data: { type: "turn_start" },
    });

    await vi.waitFor(() => expect(releaseRuntime).toHaveBeenCalledOnce());
    expect(fail).toHaveBeenCalledWith(
      expect.objectContaining({ message: "timeline fsync failed" }),
    );
    await daemon.handle({
      type: "request",
      requestId: "unsubscribe",
      request: { type: "unsubscribe_session", subscriptionId: "subscription" },
    });
    expect(releaseRuntime).toHaveBeenCalledOnce();
    await daemon.stop().catch(() => {});
    await timelines.close();
    await journal.close();
  });

  it("sends a state change as an event to a subscriber that asked for them and as a snapshot otherwise", async () => {
    const { journal, timelines } = await openJournal();
    let observer: ((event: AgentRuntimeEnvelope) => void) | undefined;
    mocks.observe.mockImplementation((value) => {
      observer = value;
      return () => {};
    });
    mocks.acquireLease.mockReturnValue(vi.fn());
    const events: HostConnectorEventPayload[] = [];
    const daemon = new ConnectorDaemon((event) => events.push(event), async () => [], journal, timelines);
    await daemon.handle({
      type: "sync",
      connectionEpoch: "connection-1",
      activeSessionIds: ["session"],
      serverInfo: {
        protocolVersion: HOST_CONNECTOR_PROTOCOL_VERSION,
        capabilities: ["session-sync-v1"],
      },
    });
    await daemon.handle({
      type: "request",
      requestId: "current",
      request: { type: "subscribe_session", subscriptionId: "current", session, stateEvents: true },
    });
    await daemon.handle({
      type: "request",
      requestId: "older",
      request: { type: "subscribe_session", subscriptionId: "older", session },
    });
    const settled = {
      ...mocks.snapshot(),
      status: "idle",
      activeTurn: null,
      state: { isStreaming: false },
    };

    observer?.({
      epoch: "runtime-ephemeral",
      sequence: 1,
      type: "snapshot",
      data: settled,
      rows: "unchanged",
    });

    const delivered = (subscriptionId: string) =>
      events.flatMap((event) =>
        event.type === "session_event" && event.subscriptionId === subscriptionId
          ? [event.envelope]
          : [],
      );
    await vi.waitFor(() => expect(delivered("older")).toHaveLength(1));
    expect(delivered("current")).toEqual([
      expect.objectContaining({
        sequence: 1,
        type: "runtime_event",
        data: {
          type: "overtchat_session_state",
          session: {
            status: "idle",
            activeTurn: null,
            queuedMessages: settled.queuedMessages,
          },
          state: { isStreaming: false },
        },
      }),
    ]);
    expect(delivered("older")).toEqual([
      expect.objectContaining({ sequence: 1, type: "snapshot", data: settled }),
    ]);
    await daemon.stop();
    await timelines.close();
    await journal.close();
  });

  it("does not retain a replaced subscription when resubscribe fails", async () => {
    const { journal, timelines } = await openJournal();
    const releaseRuntime = vi.fn();
    mocks.acquireLease.mockReturnValue(releaseRuntime);
    const daemon = new ConnectorDaemon(vi.fn(), async () => [], journal, timelines);
    await daemon.handle({
      type: "request",
      requestId: "subscribe-1",
      request: { type: "subscribe_session", subscriptionId: "subscription", session },
    });
    mocks.getOrStart.mockRejectedValueOnce(new Error("provider unavailable"));

    await daemon.handle({
      type: "request",
      requestId: "subscribe-2",
      request: { type: "subscribe_session", subscriptionId: "subscription", session },
    });
    await daemon.handle({
      type: "request",
      requestId: "unsubscribe",
      request: { type: "unsubscribe_session", subscriptionId: "subscription" },
    });

    expect(releaseRuntime).toHaveBeenCalledOnce();
    await daemon.stop();
    await timelines.close();
    await journal.close();
  });

  it("answers an open from the saved timeline without starting the provider", async () => {
    const { journal, timelines } = await openJournal();
    const events: HostConnectorEventPayload[] = [];
    const daemon = new ConnectorDaemon((event) => events.push(event), async () => [], journal, timelines);
    const open = (requestId: string, after?: { epoch: string; sequence: number }) =>
      daemon.handle({
        type: "request",
        requestId,
        request: { type: "open_session", session, ...(after ? { after } : {}) },
      });
    const response = (requestId: string) =>
      events.find(
        (event): event is Extract<HostConnectorEventPayload, { type: "response" }> =>
          event.type === "response" && event.requestId === requestId,
      );
    const states = () => Reflect.get(timelines, "states") as Map<string, unknown>;

    // Nothing is saved yet, so the first open has to start the provider.
    await open("first");
    expect(mocks.getOrStart).toHaveBeenCalledOnce();
    const started = await mocks.getOrStart.mock.results[0]!.value;
    await mocks.registryOptions?.runtimeExited?.("session", started);
    await vi.waitFor(() => expect(states().has("session")).toBe(false));

    await open("stored");
    expect(mocks.getOrStart).toHaveBeenCalledOnce();
    // The process that wrote the snapshot was mid-turn; none is running now.
    const stored = response("stored");
    expect(stored).toMatchObject({
      success: true,
      data: {
        sync: {
          reset: true,
          snapshot: { sessionId: "session", status: "idle", activeTurn: null },
        },
      },
    });
    expect(states().has("session")).toBe(false);

    // A session moved to another provider session has no saved timeline here.
    await daemon.handle({
      type: "request",
      requestId: "other",
      request: {
        type: "open_session",
        session: { ...session, providerSessionId: "other-provider-session" },
      },
    });
    expect(mocks.getOrStart).toHaveBeenCalledTimes(2);

    // While a provider holds the session, the open reports its live state.
    mocks.get.mockReturnValue(await mocks.getOrStart.mock.results[1]!.value);
    await open("live");
    expect(mocks.getOrStart).toHaveBeenCalledTimes(3);
    expect(response("live")).toMatchObject({ success: true });
    await daemon.stop();
    await timelines.close();
    await journal.close();
  });

  it("opens the provider again after a failed start, so the failure is reported", async () => {
    const { journal, timelines } = await openJournal();
    const events: HostConnectorEventPayload[] = [];
    const daemon = new ConnectorDaemon((event) => events.push(event), async () => [], journal, timelines);
    const open = (requestId: string) =>
      daemon.handle({
        type: "request",
        requestId,
        request: { type: "open_session", session },
      });
    const response = (requestId: string) =>
      events.find(
        (event) => event.type === "response" && event.requestId === requestId,
      );
    await open("first");
    const started = await mocks.getOrStart.mock.results[0]!.value;
    await mocks.registryOptions?.runtimeExited?.("session", started);
    await vi.waitFor(() => {
      const captures = Reflect.get(daemon, "captures") as Map<string, unknown>;
      expect(captures.has("session")).toBe(false);
    });

    // The transcript opens, then the stream that follows cannot start the provider.
    await open("stored");
    expect(response("stored")).toMatchObject({ success: true });
    mocks.getOrStart.mockRejectedValue(new Error("The host is unreachable."));
    await daemon.handle({
      type: "request",
      requestId: "subscribe",
      request: { type: "subscribe_session", subscriptionId: "subscription", session },
    });
    expect(response("subscribe")).toMatchObject({ success: false });

    // The next open tries the provider itself instead of answering from disk.
    await open("failing");
    expect(response("failing")).toMatchObject({
      success: false,
      error: "The host is unreachable.",
    });
    expect(mocks.getOrStart).toHaveBeenCalledTimes(3);

    mocks.getOrStart.mockResolvedValue(runtime());
    await open("recovered");
    expect(response("recovered")).toMatchObject({ success: true });
    expect(mocks.getOrStart).toHaveBeenCalledTimes(4);
    const recovered = await mocks.getOrStart.mock.results[3]!.value;
    await mocks.registryOptions?.runtimeExited?.("session", recovered);
    await vi.waitFor(() => {
      const captures = Reflect.get(daemon, "captures") as Map<string, unknown>;
      expect(captures.has("session")).toBe(false);
    });
    await open("stored-again");
    expect(response("stored-again")).toMatchObject({ success: true });
    expect(mocks.getOrStart).toHaveBeenCalledTimes(4);
    await daemon.stop();
    await timelines.close();
    await journal.close();
  });

  it("evicts an exited runtime timeline after its last subscriber leaves", async () => {
    const { journal, timelines } = await openJournal();
    const daemon = new ConnectorDaemon(vi.fn(), async () => [], journal, timelines);
    await daemon.handle({
      type: "request",
      requestId: "subscribe",
      request: { type: "subscribe_session", subscriptionId: "subscription", session },
    });
    const runtime = await mocks.getOrStart.mock.results[0]!.value;

    await mocks.registryOptions?.runtimeExited?.("session", runtime);
    await vi.waitFor(() => {
      const captures = Reflect.get(daemon, "captures") as Map<string, unknown>;
      expect(captures.has("session")).toBe(false);
    });
    expect(
      (Reflect.get(timelines, "states") as Map<string, unknown>).has("session"),
    ).toBe(true);

    await daemon.handle({
      type: "request",
      requestId: "unsubscribe",
      request: { type: "unsubscribe_session", subscriptionId: "subscription" },
    });

    await vi.waitFor(() => {
      expect(
        (Reflect.get(timelines, "states") as Map<string, unknown>).has("session"),
      ).toBe(false);
    });
    await daemon.stop();
    await timelines.close();
    await journal.close();
  });

  it("tracks each session's turn changes in its own workspace, and removes a deleted workspace's snapshots", async () => {
    const { journal, timelines } = await openJournal();
    await journal.recordSession(session);
    await journal.recordSession({
      ...session,
      sessionId: "session-2",
      providerSessionId: "provider-session-2",
      providerSessionPath: "/sessions/provider-session-2.jsonl",
    });
    await journal.recordSession({
      ...session,
      workspaceId: "other-workspace",
      cwd: "/other",
      sessionId: "session-3",
      providerSessionId: "provider-session-3",
      providerSessionPath: "/sessions/provider-session-3.jsonl",
    });
    mocks.deleteTurnSnapshots.mockResolvedValue(undefined);
    const emitted: HostConnectorEventPayload[] = [];
    const daemon = new ConnectorDaemon(
      (event) => emitted.push(event),
      async () => [],
      journal,
      timelines,
    );

    const tracker = { warm: vi.fn(), prepare: vi.fn(), finish: vi.fn() };
    mocks.createTurnChangeTracker.mockReturnValue(tracker);
    expect(
      mocks.registryOptions?.trackTurnChanges?.({
        target: { transport: "local" },
        cwd: "/workspace",
        sessionId: "session",
      }),
    ).toBe(tracker);
    expect(mocks.createTurnChangeTracker).toHaveBeenCalledWith(
      { transport: "local" },
      "/workspace",
      "session",
    );

    await daemon.handle({
      type: "request",
      requestId: "stop-workspace",
      request: { type: "stop_workspace", workspaceId: "workspace" },
    });

    expect(mocks.deleteTurnSnapshots).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ transport: "local" }),
      "/workspace",
      ["session", "session-2"],
    );
    expect(journal.sessionIds()).toEqual(["session-3"]);
    expect(emitted).toContainEqual(
      expect.objectContaining({
        type: "response",
        requestId: "stop-workspace",
        success: true,
      }),
    );
    await daemon.stop();
    await timelines.close();
    await journal.close();
  });

  it("keeps journal discovery intact if bulk timeline deletion fails", async () => {
    const { journal, timelines } = await openJournal();
    await journal.recordSession(session);
    vi.spyOn(timelines, "deleteSession").mockRejectedValueOnce(
      new Error("timeline disk failed"),
    );
    const emitted: HostConnectorEventPayload[] = [];
    const daemon = new ConnectorDaemon(
      (event) => emitted.push(event),
      async () => [],
      journal,
      timelines,
    );

    await daemon.handle({
      type: "request",
      requestId: "stop-workspace",
      request: { type: "stop_workspace", workspaceId: "workspace" },
    });

    expect(journal.sessionIds()).toEqual(["session"]);
    // Sessions that stay keep their snapshots.
    expect(mocks.deleteTurnSnapshots).not.toHaveBeenCalled();
    expect(emitted).toContainEqual(
      expect.objectContaining({
        type: "response",
        requestId: "stop-workspace",
        success: false,
        error: "timeline disk failed",
      }),
    );
    await timelines.close();
    await journal.close();
  });

  it("refuses to link machines on a connector that is itself linked", async () => {
    const { journal, timelines } = await openJournal();
    const events: HostConnectorEventPayload[] = [];
    const daemon = new ConnectorDaemon((event) => events.push(event), async () => [], journal, timelines);

    const requests: AgentDaemonRequest[] = [
      { type: "link_machine", sshAlias: "laptop", pairCode: "ocp_pair.secret", name: "laptop" },
      { type: "set_machine_links", sshAliases: ["laptop"] },
      { type: "unlink_machine", sshAlias: "laptop", uninstall: true },
    ];
    for (const request of requests) {
      await daemon.handle({ type: "request", requestId: request.type, request });
    }

    expect(events).toEqual(
      ["link_machine", "set_machine_links", "unlink_machine"].map((requestId) => ({
        type: "response",
        requestId,
        success: false,
        error: "This Host Connector cannot link other machines.",
      })),
    );
    await daemon.stop();
    await timelines.close();
    await journal.close();
  });

  it("hands link requests to its machine links and closes them on shutdown", async () => {
    const { journal, timelines } = await openJournal();
    const events: HostConnectorEventPayload[] = [];
    const machineLinks = {
      link: vi.fn().mockResolvedValue({ existing: { connectorId: "connector-laptop" } }),
      set: vi.fn(),
      unlink: vi.fn().mockRejectedValue(new Error("Could not reach laptop over SSH.")),
      stop: vi.fn().mockResolvedValue(undefined),
    };
    const daemon = new ConnectorDaemon(
      (event) => events.push(event),
      async () => [],
      journal,
      timelines,
      undefined,
      undefined,
      undefined,
      machineLinks as unknown as MachineLinks,
    );
    const link = { type: "link_machine", sshAlias: "laptop", pairCode: "ocp_pair.secret", name: "laptop" } as const;

    await daemon.handle({ type: "request", requestId: "link", request: link });
    await daemon.handle({
      type: "request",
      requestId: "links",
      request: { type: "set_machine_links", sshAliases: ["laptop", "desk"] },
    });
    await daemon.handle({
      type: "request",
      requestId: "unlink",
      request: { type: "unlink_machine", sshAlias: "laptop", uninstall: true },
    });

    expect(machineLinks.link).toHaveBeenCalledWith(link);
    expect(machineLinks.set).toHaveBeenCalledWith(["laptop", "desk"]);
    expect(machineLinks.unlink).toHaveBeenCalledWith("laptop", true, undefined);
    expect(events).toEqual([
      {
        type: "response",
        requestId: "link",
        success: true,
        data: { existing: { connectorId: "connector-laptop" } },
      },
      { type: "response", requestId: "links", success: true, data: {} },
      {
        type: "response",
        requestId: "unlink",
        success: false,
        error: "Could not reach laptop over SSH.",
      },
    ]);

    expect(machineLinks.stop).not.toHaveBeenCalled();
    await daemon.stop();
    expect(machineLinks.stop).toHaveBeenCalledOnce();
    await timelines.close();
    await journal.close();
  });

  it("says when a machine cannot have a connector at all", async () => {
    const { journal, timelines } = await openJournal();
    const events: HostConnectorEventPayload[] = [];
    const machineLinks = {
      link: vi.fn().mockRejectedValue(
        new HostConnectorRequestError("laptop runs Windows.", MACHINE_UNSUPPORTED),
      ),
      stop: vi.fn().mockResolvedValue(undefined),
    };
    const daemon = new ConnectorDaemon(
      (event) => events.push(event),
      async () => [],
      journal,
      timelines,
      undefined,
      undefined,
      undefined,
      machineLinks as unknown as MachineLinks,
    );

    await daemon.handle({
      type: "request",
      requestId: "link",
      request: { type: "link_machine", sshAlias: "laptop", pairCode: "ocp_pair.secret", name: "laptop" },
    });

    expect(events).toEqual([
      {
        type: "response",
        requestId: "link",
        success: false,
        error: "laptop runs Windows.",
        code: "machine_unsupported",
      },
    ]);
    await daemon.stop();
    await timelines.close();
    await journal.close();
  });

  it("answers an update request without restarting when it is not behind", async () => {
    const { journal, timelines } = await openJournal();
    const events: HostConnectorEventPayload[] = [];
    const daemon = new ConnectorDaemon((event) => events.push(event), async () => [], journal, timelines);

    await daemon.handle({
      type: "request",
      requestId: "update",
      request: { type: "update_connector", version: "0.0.1" },
    });

    expect(events).toEqual([
      { type: "response", requestId: "update", success: true, data: { status: "current" } },
    ]);
    await daemon.stop();
    await timelines.close();
    await journal.close();
  });

  it("does not hold its own stop up waiting for the upgrade that caused it", async () => {
    const { journal, timelines } = await openJournal();
    const events: HostConnectorEventPayload[] = [];
    // Long enough that waiting out the request would fail the test.
    const daemon = new ConnectorDaemon(
      (event) => events.push(event),
      async () => [],
      journal,
      timelines,
      () => {},
      60_000,
    );
    let stopping: AbortSignal | undefined;
    // The upgrade stops this connector and only ends once it has stopped.
    mocks.runSelfUpdate.mockImplementationOnce(
      (_version: string, _current: string, _environment: unknown, signal: AbortSignal) => {
        stopping = signal;
        return new Promise((_, reject) => {
          signal.addEventListener("abort", () =>
            reject(new Error("The Host Connector is restarting for its update.")),
          );
        });
      },
    );

    const update = daemon.handle({
      type: "request",
      requestId: "update",
      request: { type: "update_connector", version: "99.0.0" },
    });
    await vi.waitFor(() => expect(stopping).toBeDefined());
    expect(stopping!.aborted).toBe(false);

    await daemon.stop();
    await update;

    expect(stopping!.aborted).toBe(true);
    await timelines.close();
    await journal.close();
  });
});
