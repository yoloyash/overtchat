import Database from "better-sqlite3";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const databasePath = path.join(
  os.tmpdir(),
  `overtchat-agent-connections-${process.pid}-${Date.now()}.db`,
);
process.env.DATABASE_URL = databasePath;

const raw = new Database(databasePath);
raw.pragma("foreign_keys = ON");
raw.exec(`
  CREATE TABLE user (
    id TEXT PRIMARY KEY NOT NULL,
    role TEXT DEFAULT 'admin',
    banned INTEGER DEFAULT 0
  );
  CREATE TABLE host_connectors (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL,
    name TEXT NOT NULL,
    token_hash TEXT NOT NULL,
    version TEXT,
    last_seen_at INTEGER,
    created_at INTEGER NOT NULL DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)),
    updated_at INTEGER NOT NULL DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)),
    FOREIGN KEY (user_id) REFERENCES user(id) ON DELETE CASCADE
  );
  CREATE TABLE agent_hosts (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL,
    connector_id TEXT NOT NULL,
    name TEXT NOT NULL,
    transport TEXT NOT NULL,
    ssh_alias TEXT,
    created_at INTEGER NOT NULL DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)),
    updated_at INTEGER NOT NULL DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)),
    FOREIGN KEY (user_id) REFERENCES user(id) ON DELETE CASCADE,
    FOREIGN KEY (connector_id) REFERENCES host_connectors(id) ON DELETE CASCADE
  );
  CREATE TABLE agent_connections (
    id TEXT PRIMARY KEY NOT NULL,
    host_id TEXT NOT NULL,
    provider TEXT NOT NULL,
    executable TEXT NOT NULL,
    shell_mode TEXT NOT NULL DEFAULT 'login',
    detected_version TEXT,
    last_validated_at INTEGER,
    created_at INTEGER NOT NULL DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)),
    updated_at INTEGER NOT NULL DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)),
    FOREIGN KEY (host_id) REFERENCES agent_hosts(id) ON DELETE CASCADE,
    UNIQUE (host_id, provider)
  );
  CREATE TABLE agent_workspaces (
    id TEXT PRIMARY KEY NOT NULL,
    connection_id TEXT NOT NULL,
    path TEXT NOT NULL,
    name TEXT NOT NULL,
    worktree_parent_path TEXT,
    created_at INTEGER NOT NULL DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)),
    updated_at INTEGER NOT NULL DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)),
    FOREIGN KEY (connection_id) REFERENCES agent_connections(id) ON DELETE CASCADE,
    UNIQUE (connection_id, path)
  );
  CREATE TABLE agent_sessions (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL,
    provider_session_id TEXT NOT NULL,
    provider_session_path TEXT NOT NULL,
    model TEXT,
    thinking_option_id TEXT,
    mode_id TEXT,
    name TEXT,
    first_message TEXT,
    message_count INTEGER NOT NULL DEFAULT 0,
    provider_created_at INTEGER,
    provider_modified_at INTEGER,
    last_turn TEXT,
    read_turn_ended_at INTEGER,
    pin_order INTEGER,
    archived_at INTEGER,
    last_synced_at INTEGER NOT NULL DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)),
    created_at INTEGER NOT NULL DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)),
    updated_at INTEGER NOT NULL DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)),
    FOREIGN KEY (workspace_id) REFERENCES agent_workspaces(id) ON DELETE CASCADE,
    UNIQUE (workspace_id, provider_session_path)
  );
`);

let repository: typeof import("./agentConnections");

beforeAll(async () => {
  repository = await import("./agentConnections");
});

beforeEach(() => {
  raw.exec(`
    DELETE FROM agent_sessions;
    DELETE FROM agent_workspaces;
    DELETE FROM agent_connections;
    DELETE FROM agent_hosts;
    DELETE FROM host_connectors;
    DELETE FROM user;
    INSERT INTO user (id) VALUES ('alice'), ('bob');
    INSERT INTO host_connectors (id, user_id, name, token_hash)
    VALUES ('alice-connector', 'alice', 'Alice host', 'test-hash');
  `);
});

afterAll(() => {
  raw.close();
  fs.rmSync(databasePath, { force: true });
});

function createAliceConnection() {
  return repository.createAgentConnection({
    userId: "alice",
    host: {
      name: "Workstation",
      transport: "local",
      connectorId: "alice-connector",
    },
    connection: {
      provider: "pi",
      executable: "pi",
      shellMode: "interactive",
      detectedVersion: "0.82.1",
    },
  });
}

describe("agent connection persistence", () => {
  it("keeps configured directories personal when two admins use the same connector", async () => {
    repository.saveAgentWorkspaceInstallation({
      userId: "alice",
      host: {
        name: "This server",
        transport: "local",
        connectorId: "alice-connector",
      },
      connection: {
        provider: "pi",
        executable: "pi",
        shellMode: "interactive",
        detectedVersion: "0.82.1",
      },
      workspace: { path: "/work/shared", name: "shared" },
      sessions: [],
    });

    await expect(repository.listAgentConnections("bob")).resolves.toEqual([]);

    repository.saveAgentWorkspaceInstallation({
      userId: "bob",
      host: {
        name: "This server",
        transport: "local",
        connectorId: "alice-connector",
      },
      connection: {
        provider: "pi",
        executable: "pi",
        shellMode: "interactive",
        detectedVersion: "0.82.1",
      },
      workspace: { path: "/work/shared", name: "shared" },
      sessions: [],
    });

    const [aliceConnections, bobConnections] = await Promise.all([
      repository.listAgentConnections("alice"),
      repository.listAgentConnections("bob"),
    ]);
    expect(aliceConnections).toEqual([
      expect.objectContaining({
        workspaces: [expect.objectContaining({ path: "/work/shared" })],
      }),
    ]);
    expect(bobConnections).toEqual([
      expect.objectContaining({
        workspaces: [expect.objectContaining({ path: "/work/shared" })],
      }),
    ]);
    expect(bobConnections[0]!.id).not.toBe(aliceConnections[0]!.id);
    expect(bobConnections[0]!.workspaces[0]!.id).not.toBe(
      aliceConnections[0]!.workspaces[0]!.id,
    );
  });

  it("reuses an existing configured connection for the same target and provider", () => {
    const first = createAliceConnection();
    const updated = repository.createAgentConnection({
      userId: "alice",
      host: {
        name: "This server",
        transport: "local",
        connectorId: "alice-connector",
      },
      connection: {
        provider: "pi",
        executable: "/new/pi",
        shellMode: "login",
        detectedVersion: "0.83.0",
      },
    });
    const codex = repository.createAgentConnection({
      userId: "alice",
      host: {
        name: "This server",
        transport: "local",
        connectorId: "alice-connector",
      },
      connection: {
        provider: "codex",
        executable: "codex",
        shellMode: "interactive",
        detectedVersion: "1.0.0",
      },
    });

    expect(updated.host.id).toBe(first.host.id);
    expect(updated.connection.id).toBe(first.connection.id);
    expect(updated.connection.executable).toBe("/new/pi");
    expect(codex.host.id).not.toBe(first.host.id);
    expect(raw.prepare("SELECT count(*) AS count FROM agent_hosts").get()).toEqual({
      count: 2,
    });
    expect(
      raw.prepare("SELECT count(*) AS count FROM agent_connections").get(),
    ).toEqual({ count: 2 });
  });

  it("deleting one provider preserves sibling providers on the same target", async () => {
    const pi = createAliceConnection();
    const codex = repository.createAgentConnection({
      userId: "alice",
      host: {
        name: "Workstation",
        transport: "local",
        connectorId: "alice-connector",
      },
      connection: {
        provider: "codex",
        executable: "codex",
        shellMode: "interactive",
        detectedVersion: "1.0.0",
      },
    });

    await expect(
      repository.deleteAgentConnection(pi.connection.id, "alice"),
    ).resolves.toBe(true);
    await expect(
      repository.getOwnedAgentConnection(codex.connection.id, "alice"),
    ).resolves.toMatchObject({
      host: { id: codex.host.id },
      connection: { provider: "codex" },
    });
  });

  it("atomically saves a provider, workspace, and imported sessions", async () => {
    const saved = repository.saveAgentWorkspaceInstallation({
      userId: "alice",
      host: {
        name: "Workstation",
        transport: "local",
        connectorId: "alice-connector",
      },
      connection: {
        provider: "opencode",
        executable: "opencode",
        shellMode: "interactive",
        detectedVersion: "1.18.23",
      },
      workspace: { path: "/work/overtchat", name: "overtchat" },
      sessions: [
        {
          providerSessionId: "native",
          providerSessionPath: "/opencode/native",
          name: "OpenCode work",
          firstMessage: "Implement it",
          messageCount: 2,
          createdAt: new Date(1_000),
          modifiedAt: new Date(2_000),
        },
      ],
    });

    expect(saved.connection.provider).toBe("opencode");
    expect(saved.workspace.path).toBe("/work/overtchat");
    expect(saved.sessions).toHaveLength(1);
    await expect(repository.listAgentConnections("alice")).resolves.toEqual([
      expect.objectContaining({
        provider: "opencode",
        workspaces: [
          expect.objectContaining({
            path: "/work/overtchat",
            sessions: [expect.objectContaining({ providerSessionId: "native" })],
          }),
        ],
      }),
    ]);
  });

  it("records worktree origins, inherited by agents added to the folder later", async () => {
    const install = (
      provider: "pi" | "codex",
      host: { transport: "local" } | { transport: "ssh"; sshAlias: string },
      worktreeParentPath?: string,
    ) =>
      repository.saveAgentWorkspaceInstallation({
        userId: "alice",
        host: {
          name: host.transport === "local" ? "This server" : host.sshAlias,
          connectorId: "alice-connector",
          ...host,
        },
        connection: {
          provider,
          executable: provider,
          shellMode: "interactive",
          detectedVersion: "1.0.0",
        },
        workspace: { path: "/wt/topic", name: "topic", worktreeParentPath },
        sessions: [],
      });
    install("pi", { transport: "local" }, "/work/project");
    install("codex", { transport: "local" });
    // The same path on another host is a different folder.
    install("codex", { transport: "ssh", sshAlias: "devbox" });

    const connections = await repository.listAgentConnections("alice");
    const parents = Object.fromEntries(
      connections.map((connection) => [
        `${connection.host.transport}:${connection.provider}`,
        connection.workspaces[0]?.worktreeParentPath,
      ]),
    );
    expect(parents).toEqual({
      "local:pi": "/work/project",
      "local:codex": "/work/project",
      "ssh:codex": null,
    });
    const local = connections.find(
      (connection) =>
        connection.host.transport === "local" && connection.provider === "pi",
    )!;
    const owned = await repository.getOwnedAgentWorkspace(
      local.workspaces[0]!.id,
      "alice",
    );
    const rows = await repository.listOwnedAgentWorkspaceFolderRows(owned!, "alice");
    expect(rows.map((row) => row.connection.provider).sort()).toEqual([
      "codex",
      "pi",
    ]);
  });

  it("returns the nested connection, workspace, and session hierarchy", async () => {
    const owned = createAliceConnection();
    const workspace = await repository.createAgentWorkspace(
      owned.connection.id,
      "alice",
      { path: "/work/overtchat", name: "overtchat" },
    );
    expect(workspace).not.toBeNull();

    repository.syncAgentWorkspaceSessions(workspace!.id, [
      {
        providerSessionId: "newer",
        providerSessionPath: "/pi/newer.jsonl",
        name: "Fix settings",
        firstMessage: "Fix the settings screen",
        messageCount: 4,
        createdAt: new Date(1_000),
        modifiedAt: new Date(3_000),
      },
      {
        providerSessionId: "older",
        providerSessionPath: "/pi/older.jsonl",
        name: null,
        firstMessage: "Review this repository",
        messageCount: 2,
        createdAt: new Date(500),
        modifiedAt: new Date(2_000),
      },
    ]);

    await expect(repository.listAgentConnections("alice")).resolves.toEqual([
      expect.objectContaining({
        id: owned.connection.id,
        provider: "pi",
        detectedVersion: "0.82.1",
        host: expect.objectContaining({
          name: "Workstation",
          transport: "local",
        }),
        workspaces: [
          expect.objectContaining({
            path: "/work/overtchat",
            sessions: [
              expect.objectContaining({
                providerSessionId: "newer",
                name: "Fix settings",
              }),
              expect.objectContaining({
                providerSessionId: "older",
                name: "Review this repository",
              }),
            ],
          }),
        ],
      }),
    ]);
  });

  it("updates cached metadata without replacing an established title", async () => {
    const owned = createAliceConnection();
    const workspace = await repository.createAgentWorkspace(
      owned.connection.id,
      "alice",
      { path: "/work/overtchat", name: "overtchat" },
    );
    repository.syncAgentWorkspaceSessions(workspace!.id, [
      {
        providerSessionId: "keep",
        providerSessionPath: "/remote/keep.jsonl",
        name: "Old name",
        firstMessage: "First",
        messageCount: 1,
        createdAt: null,
        modifiedAt: new Date(1_000),
        launchConfig: {
          model: "openai/old-model",
          thinkingOptionId: "low",
          modeId: "full",
        },
      },
      {
        providerSessionId: "remove",
        providerSessionPath: "/remote/remove.jsonl",
        name: null,
        firstMessage: null,
        messageCount: 0,
        createdAt: null,
        modifiedAt: null,
      },
    ]);

    const rows = repository.syncAgentWorkspaceSessions(workspace!.id, [
      {
        providerSessionId: "keep",
        providerSessionPath: "/remote/keep.jsonl",
        name: "New name",
        firstMessage: "First",
        messageCount: 3,
        createdAt: null,
        modifiedAt: new Date(2_000),
        launchConfig: {
          model: "openai/new-model",
          thinkingOptionId: "high",
        },
      },
    ]);

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      providerSessionId: "keep",
      providerSessionPath: "/remote/keep.jsonl",
      name: "Old name",
      messageCount: 3,
      model: "openai/new-model",
      thinkingOptionId: "high",
      modeId: "full",
    });
  });

  it("keeps the archive across refreshes and restores the original session unpinned", async () => {
    const connection = createAliceConnection();
    const workspace = await repository.createAgentWorkspace(connection.connection.id, "alice", { path: "/work/app", name: "app" });
    const listed = { providerSessionId: "native", providerSessionPath: "native", name: "Original", firstMessage: null, messageCount: 0, createdAt: null, modifiedAt: null };
    const row = await repository.upsertAgentSession(workspace!.id, listed);
    const owned = (await repository.getOwnedAgentSession(row.id, "alice"))!;
    const sessions = async (includeArchived = false) => (await repository.listAgentConnections("alice", includeArchived))[0]!.workspaces[0]!.sessions;
    repository.setAgentSessionPin("alice", row.id, { pinned: true });
    repository.setAgentSessionArchived(owned, true);
    repository.syncAgentWorkspaceSessions(workspace!.id, []);
    repository.syncAgentWorkspaceSessions(workspace!.id, [listed]);
    await expect(sessions()).resolves.toEqual([]);
    await expect(sessions(true)).resolves.toMatchObject([{ id: row.id, archivedAt: expect.any(Number), pinOrder: null }]);
    repository.setAgentSessionArchived(owned, false);
    await expect(sessions()).resolves.toMatchObject([{ id: row.id, archivedAt: null, pinOrder: null }]);
  });

  it("keeps a recorded first prompt when the provider's list has none", async () => {
    const owned = createAliceConnection();
    const workspace = await repository.createAgentWorkspace(
      owned.connection.id,
      "alice",
      { path: "/work/overtchat", name: "overtchat" },
    );
    const listed = {
      providerSessionId: "ses-1",
      providerSessionPath: "ses-1",
      name: "Repair the build",
      firstMessage: null,
      messageCount: 0,
      createdAt: null,
      modifiedAt: new Date(1_000),
    };
    const [row] = repository.syncAgentWorkspaceSessions(workspace!.id, [listed]);
    expect(row).toMatchObject({ firstMessage: null });

    // The open session reports the first prompt from its transcript.
    await repository.updateAgentSessionMetadata(row!.id, {
      firstMessage: "Why does the build fail?",
    });
    expect(
      repository.syncAgentWorkspaceSessions(workspace!.id, [
        { ...listed, modifiedAt: new Date(2_000) },
      ]),
    ).toMatchObject([
      { id: row!.id, firstMessage: "Why does the build fail?" },
    ]);

    // A list that does report one stays authoritative.
    expect(
      repository.syncAgentWorkspaceSessions(workspace!.id, [
        { ...listed, firstMessage: "Why does the build fail on CI?" },
      ]),
    ).toMatchObject([
      { id: row!.id, firstMessage: "Why does the build fail on CI?" },
    ]);
  });

  it("replaces a session's provider identity without changing its OvertChat id", async () => {
    const owned = createAliceConnection();
    const workspace = await repository.createAgentWorkspace(
      owned.connection.id,
      "alice",
      { path: "/work/overtchat", name: "overtchat" },
    );
    const original = await repository.upsertAgentSession(workspace!.id, {
      providerSessionId: "source-thread",
      providerSessionPath: "/codex/source-thread.jsonl",
      name: "Original thread",
      firstMessage: "Original prompt",
      messageCount: 4,
      createdAt: new Date(1_000),
      modifiedAt: new Date(2_000),
    });

    await repository.replaceAgentSessionProviderSession(original.id, {
      providerSessionId: "edited-thread",
      providerSessionPath: "/codex/edited-thread.jsonl",
      name: null,
      firstMessage: null,
      messageCount: 0,
      createdAt: new Date(3_000),
      modifiedAt: new Date(4_000),
    });

    await expect(
      repository.getOwnedAgentSession(original.id, "alice"),
    ).resolves.toMatchObject({
      agentSession: {
        id: original.id,
        providerSessionId: "edited-thread",
        providerSessionPath: "/codex/edited-thread.jsonl",
        name: "Original thread",
        firstMessage: null,
        messageCount: 0,
      },
    });
  });

  it("moves a session to the file its provider continued in, for its own connector only", async () => {
    const owned = createAliceConnection();
    const workspace = await repository.createAgentWorkspace(
      owned.connection.id,
      "alice",
      { path: "/work/overtchat", name: "overtchat" },
    );
    const listed = (id: string) => ({
      providerSessionId: id,
      providerSessionPath: `/omp/${id}.jsonl`,
      name: "Fix the build",
      firstMessage: "Fix the build",
      messageCount: 2,
      createdAt: new Date(1_000),
      modifiedAt: new Date(2_000),
    });
    const original = await repository.upsertAgentSession(workspace!.id, listed("first"));
    // The session list reached the continuation before the connector did.
    await repository.upsertAgentSession(workspace!.id, listed("continued"));
    const continued = {
      providerSessionId: "continued",
      providerSessionPath: "/omp/continued.jsonl",
    };

    repository.moveAgentSessionProviderSession("someone-else", original.id, continued);
    await expect(
      repository.getOwnedAgentSession(original.id, "alice"),
    ).resolves.toMatchObject({ agentSession: { providerSessionId: "first" } });

    repository.moveAgentSessionProviderSession("alice-connector", original.id, continued);
    // The next list no longer holds the file the conversation left.
    expect(
      repository.syncAgentWorkspaceSessions(workspace!.id, [listed("continued")]),
    ).toMatchObject([{ id: original.id, ...continued, name: "Fix the build" }]);
  });

  it("fills a missing title once and preserves explicit renames", async () => {
    const owned = createAliceConnection();
    const workspace = await repository.createAgentWorkspace(
      owned.connection.id,
      "alice",
      { path: "/work/overtchat", name: "overtchat" },
    );
    const session = await repository.upsertAgentSession(workspace!.id, {
      providerSessionId: "session",
      providerSessionPath: "/remote/session.jsonl",
      name: null,
      firstMessage: null,
      messageCount: 0,
      createdAt: null,
      modifiedAt: null,
    });

    await repository.updateAgentSessionMetadata(session.id, {
      firstMessage:
        "\n  Diagnose   inconsistent\tchat titles\nKeep this focused",
    });
    await expect(
      repository.getOwnedAgentSession(session.id, "alice"),
    ).resolves.toMatchObject({
      agentSession: {
        name: "Diagnose inconsistent chat titles",
        firstMessage:
          "\n  Diagnose   inconsistent\tchat titles\nKeep this focused",
      },
    });

    await repository.updateAgentSessionMetadata(session.id, {
      name: "Late provider name",
    });
    await repository.renameAgentSession(session.id, "  My title  ");
    await repository.updateAgentSessionMetadata(session.id, {
      name: "Another provider name",
    });

    await expect(
      repository.getOwnedAgentSession(session.id, "alice"),
    ).resolves.toMatchObject({
      agentSession: { name: "My title" },
    });
  });

  it("enforces ownership through every level and cascades only local rows", async () => {
    const owned = createAliceConnection();
    const workspace = await repository.createAgentWorkspace(
      owned.connection.id,
      "alice",
      { path: "/work/overtchat", name: "overtchat" },
    );
    const agentSession = await repository.upsertAgentSession(workspace!.id, {
      providerSessionId: "session",
      providerSessionPath: "/remote/session.jsonl",
      name: null,
      firstMessage: null,
      messageCount: 0,
      createdAt: null,
      modifiedAt: null,
    });

    await expect(
      repository.getOwnedAgentConnection(owned.connection.id, "bob"),
    ).resolves.toBeNull();
    await expect(
      repository.getOwnedAgentWorkspace(workspace!.id, "bob"),
    ).resolves.toBeNull();
    await expect(
      repository.getOwnedAgentSession(agentSession.id, "bob"),
    ).resolves.toBeNull();
    await expect(
      repository.deleteAgentWorkspace(workspace!.id, "bob"),
    ).resolves.toBe(false);

    await expect(
      repository.deleteAgentConnection(owned.connection.id, "alice"),
    ).resolves.toBe(true);
    expect(
      raw.prepare("SELECT count(*) AS count FROM agent_sessions").get(),
    ).toEqual({ count: 0 });
    expect(
      raw.prepare("SELECT count(*) AS count FROM agent_workspaces").get(),
    ).toEqual({ count: 0 });
  });

  it("removes only the selected workspace when another was added after listing", async () => {
    const owned = createAliceConnection();
    const selected = await repository.createAgentWorkspace(
      owned.connection.id,
      "alice",
      { path: "/work/selected", name: "selected" },
    );
    const listed = await repository.listAgentConnections("alice");
    expect(listed[0].workspaces).toHaveLength(1);
    const added = await repository.createAgentWorkspace(
      owned.connection.id,
      "alice",
      { path: "/work/new", name: "new" },
    );
    const session = await repository.upsertAgentSession(added!.id, {
      providerSessionId: "new-session",
      providerSessionPath: "/remote/new.jsonl",
      name: "New chat",
      firstMessage: null,
      messageCount: 0,
      createdAt: null,
      modifiedAt: null,
    });

    await expect(
      repository.deleteAgentWorkspace(selected!.id, "alice"),
    ).resolves.toBe(true);
    await expect(
      repository.getOwnedAgentWorkspace(added!.id, "alice"),
    ).resolves.not.toBeNull();
    await expect(
      repository.getOwnedAgentSession(session.id, "alice"),
    ).resolves.not.toBeNull();
    await expect(
      repository.getOwnedAgentConnection(owned.connection.id, "alice"),
    ).resolves.not.toBeNull();
  });

  it("cleans up the last workspace's empty connection and host without removing the connector", async () => {
    const owned = createAliceConnection();
    const workspace = await repository.createAgentWorkspace(
      owned.connection.id,
      "alice",
      { path: "/work/only", name: "only" },
    );
    await repository.upsertAgentSession(workspace!.id, {
      providerSessionId: "session",
      providerSessionPath: "/remote/session.jsonl",
      name: null,
      firstMessage: null,
      messageCount: 0,
      createdAt: null,
      modifiedAt: null,
    });
    await expect(
      repository.deleteAgentWorkspace(workspace!.id, "bob"),
    ).resolves.toBe(false);
    await expect(
      repository.deleteAgentWorkspace(workspace!.id, "alice"),
    ).resolves.toBe(true);
    await expect(
      repository.deleteAgentWorkspace(workspace!.id, "alice"),
    ).resolves.toBe(false);
    for (const table of [
      "agent_sessions",
      "agent_workspaces",
      "agent_connections",
      "agent_hosts",
    ]) {
      expect(
        raw.prepare(`SELECT count(*) AS count FROM ${table}`).get(),
      ).toEqual({ count: 0 });
    }
    expect(
      raw.prepare("SELECT count(*) AS count FROM host_connectors").get(),
    ).toEqual({ count: 1 });
  });

  it("keeps a shared host when another provider connection still uses it", async () => {
    const owned = createAliceConnection();
    raw
      .prepare(
        "INSERT INTO agent_connections (id, host_id, provider, executable) VALUES (?, ?, 'codex', 'codex')",
      )
      .run("other-provider", owned.host.id);
    const selected = await repository.createAgentWorkspace(
      owned.connection.id,
      "alice",
      { path: "/work/selected", name: "selected" },
    );
    const other = await repository.createAgentWorkspace(
      "other-provider",
      "alice",
      { path: "/work/other", name: "other" },
    );
    await expect(
      repository.deleteAgentWorkspace(selected!.id, "alice"),
    ).resolves.toBe(true);
    await expect(
      repository.getOwnedAgentConnection("other-provider", "alice"),
    ).resolves.not.toBeNull();
    await expect(
      repository.getOwnedAgentWorkspace(other!.id, "alice"),
    ).resolves.not.toBeNull();
  });

  it("keeps the newest turn and a read watermark on the connector's clock", async () => {
    const owned = createAliceConnection();
    const workspace = await repository.createAgentWorkspace(
      owned.connection.id,
      "alice",
      { path: "/work/overtchat", name: "overtchat" },
    );
    const agentSession = await repository.upsertAgentSession(workspace!.id, {
      providerSessionId: "session",
      providerSessionPath: "/remote/session.jsonl",
      name: null,
      firstMessage: null,
      messageCount: 0,
      createdAt: null,
      modifiedAt: null,
    });
    const listed = async () =>
      (await repository.listAgentConnections("alice"))[0]!.workspaces[0]!
        .sessions[0]!;

    expect(repository.markAgentSessionUnread(agentSession.id)).toBe(false);
    repository.markAgentSessionRead(agentSession.id);
    await expect(listed()).resolves.toMatchObject({
      lastTurn: null,
      readTurnEndedAt: null,
    });

    const first = { outcome: "completed", startedAt: 100, endedAt: 200, preview: "Done." } as const;
    const second = { outcome: "failed", startedAt: 300, endedAt: 400, error: "Boom" } as const;
    repository.recordAgentSessionLastTurn(agentSession.id, first);
    repository.recordAgentSessionLastTurn(agentSession.id, second);
    // A replayed older result does not replace a newer one.
    repository.recordAgentSessionLastTurn(agentSession.id, first);
    await expect(listed()).resolves.toMatchObject({
      lastTurn: second,
      readTurnEndedAt: null,
    });

    repository.markAgentSessionRead(agentSession.id);
    await expect(listed()).resolves.toMatchObject({ readTurnEndedAt: 400 });
    expect(repository.markAgentSessionUnread(agentSession.id)).toBe(true);
    await expect(listed()).resolves.toMatchObject({ readTurnEndedAt: 399 });
    repository.markAgentSessionRead(agentSession.id);
    repository.recordAgentSessionLastTurn(agentSession.id, {
      ...first,
      startedAt: 500,
      endedAt: 600,
    });
    await expect(listed()).resolves.toMatchObject({
      lastTurn: { endedAt: 600 },
      readTurnEndedAt: 400,
    });
  });

  it("keeps each owner's pinned sessions in the order they arranged", async () => {
    const owned = createAliceConnection();
    const workspace = await repository.createAgentWorkspace(
      owned.connection.id,
      "alice",
      { path: "/work/overtchat", name: "overtchat" },
    );
    const session = (name: string) =>
      repository.upsertAgentSession(workspace!.id, {
        providerSessionId: name,
        providerSessionPath: `/remote/${name}.jsonl`,
        name,
        firstMessage: null,
        messageCount: 0,
        createdAt: null,
        modifiedAt: null,
      });
    const [a, b, c] = [await session("a"), await session("b"), await session("c")];
    const pinned = async () =>
      (await repository.listAgentConnections("alice"))[0]!.workspaces[0]!.sessions
        .filter((item) => item.pinOrder != null)
        .sort((left, right) => left.pinOrder! - right.pinOrder!)
        .map((item) => [item.name, item.pinOrder]);

    await expect(pinned()).resolves.toEqual([]);
    // The newest pin goes first; pinning again leaves a session where it is.
    repository.setAgentSessionPin("alice", a.id, { pinned: true });
    repository.setAgentSessionPin("alice", b.id, { pinned: true });
    repository.setAgentSessionPin("alice", c.id, { pinned: true });
    repository.setAgentSessionPin("alice", a.id, { pinned: true });
    await expect(pinned()).resolves.toEqual([["c", 0], ["b", 1], ["a", 2]]);

    repository.setAgentSessionPin("alice", a.id, { pinned: true, before: c.id });
    await expect(pinned()).resolves.toEqual([["a", 0], ["c", 1], ["b", 2]]);
    repository.setAgentSessionPin("alice", a.id, { pinned: true, before: null });
    await expect(pinned()).resolves.toEqual([["c", 0], ["b", 1], ["a", 2]]);

    repository.setAgentSessionPin("alice", b.id, { pinned: false });
    await expect(pinned()).resolves.toEqual([["c", 0], ["a", 1]]);
    // A place that was unpinned meanwhile leaves the session at the end.
    repository.setAgentSessionPin("alice", c.id, { pinned: true, before: b.id });
    await expect(pinned()).resolves.toEqual([["a", 0], ["c", 1]]);

    // A listing that still has the session keeps its pin.
    await session("a");
    await expect(pinned()).resolves.toEqual([["a", 0], ["c", 1]]);

    // Another owner's pins are numbered on their own.
    raw.exec(`
      INSERT INTO host_connectors (id, user_id, name, token_hash)
      VALUES ('bob-connector', 'bob', 'Bob host', 'test-hash-bob');
    `);
    const bobs = repository.createAgentConnection({
      userId: "bob",
      host: { name: "Laptop", transport: "local", connectorId: "bob-connector" },
      connection: {
        provider: "pi",
        executable: "pi",
        shellMode: "interactive",
        detectedVersion: "0.82.1",
      },
    });
    const bobWorkspace = await repository.createAgentWorkspace(
      bobs.connection.id,
      "bob",
      { path: "/work/overtchat", name: "overtchat" },
    );
    const bobSession = await repository.upsertAgentSession(bobWorkspace!.id, {
      providerSessionId: "bob",
      providerSessionPath: "/remote/bob.jsonl",
      name: "bob",
      firstMessage: null,
      messageCount: 0,
      createdAt: null,
      modifiedAt: null,
    });
    repository.setAgentSessionPin("bob", bobSession.id, { pinned: true });
    await expect(pinned()).resolves.toEqual([["a", 0], ["c", 1]]);
    expect(
      (await repository.listAgentConnections("bob"))[0]!.workspaces[0]!.sessions[0],
    ).toMatchObject({ pinOrder: 0 });
  });

  it("reconciles only sessions still authorized for a connector", async () => {
    const owned = createAliceConnection();
    const workspace = await repository.createAgentWorkspace(
      owned.connection.id,
      "alice",
      { path: "/work/overtchat", name: "overtchat" },
    );
    const agentSession = await repository.upsertAgentSession(workspace!.id, {
      providerSessionId: "session",
      providerSessionPath: "/remote/session.jsonl",
      name: null,
      firstMessage: null,
      messageCount: 0,
      createdAt: null,
      modifiedAt: null,
    });

    await expect(
      repository.listActiveAgentSessionIds("alice-connector"),
    ).resolves.toEqual([agentSession.id]);

    raw.prepare("UPDATE user SET role = 'user' WHERE id = 'alice'").run();
    await expect(
      repository.listActiveAgentSessionIds("alice-connector"),
    ).resolves.toEqual([]);

    raw.prepare(
      "UPDATE user SET role = 'admin', banned = 1 WHERE id = 'alice'",
    ).run();
    await expect(
      repository.listActiveAgentSessionIds("alice-connector"),
    ).resolves.toEqual([]);
  });
});
