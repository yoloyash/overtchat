import { describe, expect, it, vi } from "vitest";
import type { AgentDaemonRequest, HostConnectorCommand } from "@overtchat/agent-bridge";
import {
  ConnectorCommandScheduler,
  connectorCommandLane,
  isConnectorCommandBarrier,
} from "./command-scheduler";

function request(
  id: string,
  type: "git_status" | "get_catalog" | "create_session" | "provider_snapshot",
): Extract<HostConnectorCommand, { type: "request" }> {
  const requests = {
    git_status: {
      type: "git_status" as const,
      target: { transport: "local" as const, shellMode: "login" as const },
      path: "/workspace",
    },
    provider_snapshot: {
      type: "provider_snapshot" as const,
      target: { connectorId: "connector", transport: "local" as const },
    },
    get_catalog: {
      type: "get_catalog" as const,
      workspace: {
        connectionId: "connection",
        workspaceId: "workspace",
        provider: "codex" as const,
        target: { transport: "local" as const, shellMode: "login" as const },
        executable: "codex",
        cwd: "/workspace",
      },
    },
    create_session: {
      type: "create_session" as const,
      sessionId: id,
      workspace: {
        connectionId: "connection",
        workspaceId: "workspace",
        provider: "codex" as const,
        target: { transport: "local" as const, shellMode: "login" as const },
        executable: "codex",
        cwd: "/workspace",
      },
      launchConfig: {},
    },
  };
  return { type: "request", requestId: id, request: requests[type] };
}

function deferred(): { promise: Promise<void>; resolve(): void } {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe("ConnectorCommandScheduler", () => {
  it("keeps session work out of the slots held by repository status", async () => {
    const gitBlocked = deferred();
    const order: string[] = [];
    const handle = vi.fn(async (command: HostConnectorCommand) => {
      if (command.type !== "request") return;
      order.push(command.requestId);
      if (command.request.type === "git_status") await gitBlocked.promise;
    });
    const scheduler = new ConnectorCommandScheduler(handle, {
      session: 1,
      workspace: 1,
      git: 1,
    });

    scheduler.enqueue(request("git-1", "git_status"));
    scheduler.enqueue(request("git-2", "git_status"));
    scheduler.enqueue(request("catalog", "get_catalog"));
    scheduler.enqueue(request("launch", "create_session"));
    await vi.waitFor(() =>
      expect(order).toEqual(["git-1", "catalog", "launch"]),
    );
    gitBlocked.resolve();
    await scheduler.drain();

    expect(order).toEqual(["git-1", "catalog", "launch", "git-2"]);
  });

  it("promotes interactive workspace reads over queued probes", async () => {
    const first = deferred();
    const order: string[] = [];
    const scheduler = new ConnectorCommandScheduler(
      async (command) => {
        if (command.type !== "request") return;
        order.push(command.requestId);
        if (command.requestId === "snapshot-1") await first.promise;
      },
      { workspace: 1 },
    );

    scheduler.enqueue(request("snapshot-1", "provider_snapshot"));
    scheduler.enqueue(request("snapshot-2", "provider_snapshot"));
    scheduler.enqueue(request("catalog", "get_catalog"));
    first.resolve();
    await scheduler.drain();

    expect(order).toEqual(["snapshot-1", "catalog", "snapshot-2"]);
  });

  it("keeps a transcript search out of the slots that drive a session", () => {
    const session = {
      connectionId: "connection",
      workspaceId: "workspace",
      sessionId: "session",
      provider: "codex" as const,
      target: { transport: "local" as const, shellMode: "login" as const },
      executable: "codex",
      cwd: "/workspace",
      providerSessionId: "provider-session",
      providerSessionPath: "/sessions/provider-session.jsonl",
      launchConfig: {},
    };
    const lane = (
      request: Extract<HostConnectorCommand, { type: "request" }>["request"],
    ) => connectorCommandLane({ type: "request", requestId: "id", request });
    expect(
      lane({ type: "session_search", session, before: "anchor", query: "retry" }),
    ).toBe("workspace");
    expect(lane({ type: "session_history", session, before: "anchor" })).toBe(
      "session",
    );
  });

  it("runs independent work concurrently up to the lane limit", async () => {
    const releases = [deferred(), deferred(), deferred()];
    let active = 0;
    let maximum = 0;
    const scheduler = new ConnectorCommandScheduler(
      async () => {
        const release = releases[active];
        active += 1;
        maximum = Math.max(maximum, active);
        await release?.promise;
        active -= 1;
      },
      { git: 2 },
    );

    scheduler.enqueue(request("git-1", "git_status"));
    scheduler.enqueue(request("git-2", "git_status"));
    scheduler.enqueue(request("git-3", "git_status"));
    await vi.waitFor(() => expect(maximum).toBe(2));
    for (const release of releases) release.resolve();
    await scheduler.drain();

    expect(maximum).toBe(2);
  });

  it("rejects invalid lane limits", () => {
    expect(
      () => new ConnectorCommandScheduler(async () => {}, { git: 0 }),
    ).toThrow("positive integer");
  });

  it("identifies synchronization and destructive commands as barriers", () => {
    expect(
      isConnectorCommandBarrier({
        type: "sync",
        connectionEpoch: "epoch",
        activeSessionIds: [],
      }),
    ).toBe(true);
    expect(
      isConnectorCommandBarrier({
        type: "request",
        requestId: "stop",
        request: { type: "stop_all" },
      }),
    ).toBe(true);
    expect(isConnectorCommandBarrier(request("launch", "create_session"))).toBe(
      false,
    );
  });

  it("runs an install on another machine beside the lanes, so a barrier does not wait for it", async () => {
    const install = deferred();
    const started: string[] = [];
    const scheduler = new ConnectorCommandScheduler(
      async (command) => {
        if (command.type !== "request") return;
        started.push(command.requestId);
        if (command.request.type === "install_connector") await install.promise;
      },
      { workspace: 1 },
    );

    scheduler.enqueue({
      type: "request",
      requestId: "install",
      request: {
        type: "install_connector",
        sshAlias: "laptop",
        version: "0.22.0",
        serverUrl: "https://chat.example.com",
        pairCode: "ocp_pair.secret",
        name: "laptop",
        allowInsecureHttp: false,
      },
    });
    scheduler.enqueue({
      type: "request",
      requestId: "hosts",
      request: { type: "list_ssh_hosts" },
    });

    // The install holds no lane slot, and a barrier's drain is not held by it:
    // the machine's own connector pairs, and stops work here, before it returns.
    await scheduler.drain();
    expect(started).toEqual(["install", "hosts"]);
    install.resolve();
  });

  it("keeps a machine's link, its removal and an update out of the lanes too", async () => {
    const held = deferred();
    const started: string[] = [];
    const scheduler = new ConnectorCommandScheduler(
      async (command) => {
        if (command.type !== "request") return;
        started.push(command.requestId);
        if (command.requestId !== "hosts") await held.promise;
      },
      { workspace: 1 },
    );
    const detached: Record<string, AgentDaemonRequest> = {
      link: { type: "link_machine", sshAlias: "laptop", pairCode: "ocp_pair.secret", name: "laptop" },
      links: { type: "set_machine_links", sshAliases: ["laptop"] },
      unlink: { type: "unlink_machine", sshAlias: "laptop", uninstall: true },
      update: { type: "update_connector", version: "0.24.0" },
    };

    for (const [requestId, request] of Object.entries(detached)) {
      scheduler.enqueue({ type: "request", requestId, request });
    }
    scheduler.enqueue({
      type: "request",
      requestId: "hosts",
      request: { type: "list_ssh_hosts" },
    });

    // None of them holds a lane slot, and a barrier's drain waits for none:
    // an install pairs, and an update restarts, before either returns.
    await scheduler.drain();
    expect(started).toEqual(["link", "links", "unlink", "update", "hosts"]);
    held.resolve();
  });

  it("drops pending work when closed and drains running work", async () => {
    const running = deferred();
    const order: string[] = [];
    const scheduler = new ConnectorCommandScheduler(
      async (command) => {
        if (command.type !== "request") return;
        order.push(command.requestId);
        await running.promise;
      },
      { git: 1 },
    );

    scheduler.enqueue(request("running", "git_status"));
    scheduler.enqueue(request("pending", "git_status"));
    scheduler.close();
    running.resolve();
    await scheduler.drain();

    expect(order).toEqual(["running"]);
  });
});
