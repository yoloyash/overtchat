import Database from "better-sqlite3";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const databasePath = path.join(
  os.tmpdir(),
  `overtchat-host-connectors-${process.pid}-${Date.now()}.db`,
);
process.env.DATABASE_URL = databasePath;

const raw = new Database(databasePath);
raw.pragma("foreign_keys = ON");
raw.exec(`
  CREATE TABLE user (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    email_verified INTEGER NOT NULL DEFAULT false,
    image TEXT,
    created_at INTEGER NOT NULL DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)),
    updated_at INTEGER NOT NULL DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)),
    role TEXT,
    banned INTEGER DEFAULT false,
    ban_reason TEXT,
    ban_expires INTEGER
  );
  CREATE TABLE host_connectors (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT,
    managed INTEGER NOT NULL DEFAULT false,
    name TEXT NOT NULL,
    token_hash TEXT NOT NULL,
    version TEXT,
    last_seen_at INTEGER,
    via_connector_id TEXT REFERENCES host_connectors(id) ON DELETE SET NULL,
    via_ssh_alias TEXT,
    created_at INTEGER NOT NULL DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)),
    updated_at INTEGER NOT NULL DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)),
    FOREIGN KEY (user_id) REFERENCES user(id) ON DELETE CASCADE
  );
  CREATE INDEX host_connectors_userId_idx
    ON host_connectors (user_id);
  CREATE TABLE host_connector_pairings (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL,
    secret_hash TEXT NOT NULL,
    connector_id TEXT REFERENCES host_connectors(id) ON DELETE CASCADE,
    adopt_connector_id TEXT REFERENCES host_connectors(id) ON DELETE CASCADE,
    adopt_ssh_alias TEXT,
    linked INTEGER NOT NULL DEFAULT false,
    expires_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)),
    FOREIGN KEY (user_id) REFERENCES user(id) ON DELETE CASCADE
  );
  CREATE INDEX host_connector_pairings_userId_idx
    ON host_connector_pairings (user_id);
  CREATE TABLE agent_hosts (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
    connector_id TEXT NOT NULL REFERENCES host_connectors(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    transport TEXT NOT NULL,
    ssh_alias TEXT,
    created_at INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE agent_connections (
    id TEXT PRIMARY KEY NOT NULL,
    host_id TEXT NOT NULL REFERENCES agent_hosts(id) ON DELETE CASCADE,
    provider TEXT NOT NULL,
    executable TEXT NOT NULL,
    shell_mode TEXT NOT NULL DEFAULT 'login',
    detected_version TEXT,
    last_validated_at INTEGER,
    created_at INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE agent_workspaces (
    id TEXT PRIMARY KEY NOT NULL,
    connection_id TEXT NOT NULL REFERENCES agent_connections(id) ON DELETE CASCADE,
    path TEXT NOT NULL,
    name TEXT NOT NULL,
    worktree_parent_path TEXT,
    created_at INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL DEFAULT 0
  );
  CREATE UNIQUE INDEX agent_connections_hostId_provider_idx
    ON agent_connections (host_id, provider);
  CREATE UNIQUE INDEX agent_workspaces_connectionId_path_idx
    ON agent_workspaces (connection_id, path);
  CREATE TABLE agent_sessions (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES agent_workspaces(id) ON DELETE CASCADE,
    provider_session_path TEXT NOT NULL,
    updated_at INTEGER NOT NULL DEFAULT 0
  );
  CREATE UNIQUE INDEX agent_sessions_workspaceId_providerSessionPath_idx
    ON agent_sessions (workspace_id, provider_session_path);
`);

let repository: typeof import("./hostConnectors");

beforeAll(async () => {
  repository = await import("./hostConnectors");
});

beforeEach(() => {
  raw.exec(`
    DELETE FROM agent_hosts;
    DELETE FROM host_connector_pairings;
    DELETE FROM host_connectors;
    DELETE FROM user;
    INSERT INTO user (id, name, email, role, created_at) VALUES
      ('alice', 'Alice', 'alice@example.com', 'admin', 1),
      ('bob', 'Bob', 'bob@example.com', 'user', 2);
  `);
});

afterAll(() => {
  raw.close();
  fs.rmSync(databasePath, { force: true });
});

function pair(name: string) {
  const pairing = repository.createHostConnectorPairing("alice");
  return repository.consumeHostConnectorPairing({
    pairCode: pairing.pairCode,
    name,
    version: "0.22.0",
  })!;
}

describe("Host Connector pairing", () => {
  it("consumes a pairing once and authenticates only the issued token", () => {
    const pairing = repository.createHostConnectorPairing("alice");

    expect(
      repository.consumeHostConnectorPairing({
        pairCode: `${pairing.pairCode}wrong`,
        name: "Alice host",
        version: "0.1.0",
      }),
    ).toBeNull();

    const paired = repository.consumeHostConnectorPairing({
      pairCode: pairing.pairCode,
      name: "Alice host",
      version: "0.1.0",
    });
    expect(paired).not.toBeNull();
    expect(repository.authenticateHostConnectorToken(paired!.token)).toMatchObject({
      id: paired!.connector.id,
      userId: "alice",
      name: "Alice host",
      version: "0.1.0",
    });
    expect(
      repository.consumeHostConnectorPairing({
        pairCode: pairing.pairCode,
        name: "Replay",
        version: null,
      }),
    ).toBeNull();
  });

  it("rotates the token while preserving the connector identity", () => {
    const firstPairing = repository.createHostConnectorPairing("alice");
    const first = repository.consumeHostConnectorPairing({
      pairCode: firstPairing.pairCode,
      name: "Old name",
      version: "0.1.0",
    })!;
    const secondPairing = repository.createHostConnectorPairing("alice", {
      type: "connector",
      connectorId: first.connector.id,
    });
    const second = repository.consumeHostConnectorPairing({
      pairCode: secondPairing.pairCode,
      name: "New name",
      version: "0.2.0",
    })!;

    expect(second.connector.id).toBe(first.connector.id);
    expect(repository.authenticateHostConnectorToken(first.token)).toBeNull();
    expect(repository.authenticateHostConnectorToken(second.token)).toMatchObject({
      id: first.connector.id,
      name: "New name",
    });
    expect(repository.getOwnedHostConnector(first.connector.id, "bob")).toBeNull();
    expect(repository.listHostConnectors("alice")).toHaveLength(1);
  });

  it("adds a connector for each machine an administrator pairs", () => {
    const server = pair("Server");
    const laptop = pair("Laptop");

    expect(laptop.connector.id).not.toBe(server.connector.id);
    expect(repository.authenticateHostConnectorToken(server.token))
      .toMatchObject({ id: server.connector.id });
    expect(
      repository.listHostConnectors("alice").map((connector) => connector.name),
    ).toEqual(["Server", "Laptop"]);
  });

  it("keeps codes for different machines valid and replaces one asked for twice", () => {
    const server = pair("Server");
    const another = repository.createHostConnectorPairing("alice");
    const again = repository.createHostConnectorPairing("alice", {
      type: "connector",
      connectorId: server.connector.id,
    });
    const replacement = repository.createHostConnectorPairing("alice");

    const consume = (pairCode: string) =>
      repository.consumeHostConnectorPairing({
        pairCode,
        name: "Machine",
        version: null,
      });
    expect(consume(another.pairCode)).toBeNull();
    expect(consume(again.pairCode)?.connector.id).toBe(server.connector.id);
    expect(consume(replacement.pairCode)?.connector.id).not.toBe(
      server.connector.id,
    );
  });

  it("does not pair a connector that was removed after its code was issued", () => {
    const server = pair("Server");
    const again = repository.createHostConnectorPairing("alice", {
      type: "connector",
      connectorId: server.connector.id,
    });
    expect(repository.deleteHostConnector(server.connector.id, "alice")).toBe(
      true,
    );

    expect(
      repository.consumeHostConnectorPairing({
        pairCode: again.pairCode,
        name: "Server",
        version: null,
      }),
    ).toBeNull();
    expect(repository.listHostConnectors("alice")).toEqual([]);
  });

  it("moves an SSH machine's records to the connector installed on it", () => {
    raw.prepare("UPDATE user SET role = 'admin' WHERE id = 'bob'").run();
    const server = pair("Server");
    raw.exec(`
      INSERT INTO agent_hosts (id, user_id, connector_id, name, transport, ssh_alias) VALUES
        ('laptop-claude', 'alice', '${server.connector.id}', 'laptop', 'ssh', 'laptop'),
        ('laptop-codex', 'alice', '${server.connector.id}', 'laptop', 'ssh', 'laptop'),
        ('desktop-claude', 'alice', '${server.connector.id}', 'desktop', 'ssh', 'desktop'),
        ('server-claude', 'alice', '${server.connector.id}', 'This server', 'local', NULL),
        ('bob-laptop', 'bob', '${server.connector.id}', 'laptop', 'ssh', 'laptop');
      INSERT INTO agent_connections (id, host_id, provider, executable) VALUES
        ('c-laptop-claude', 'laptop-claude', 'claude', 'claude'),
        ('c-laptop-codex', 'laptop-codex', 'codex', 'codex'),
        ('c-desktop-claude', 'desktop-claude', 'claude', 'claude');
      INSERT INTO agent_workspaces (id, connection_id, path, name) VALUES
        ('w-laptop-claude', 'c-laptop-claude', '/src/app', 'app'),
        ('w-laptop-codex', 'c-laptop-codex', '/src/app', 'app'),
        ('w-desktop-claude', 'c-desktop-claude', '/src/app', 'app');
      INSERT INTO agent_sessions (id, workspace_id, provider_session_path) VALUES
        ('s-laptop', 'w-laptop-claude', '/sessions/laptop.jsonl'),
        ('s-desktop', 'w-desktop-claude', '/sessions/desktop.jsonl');
    `);
    expect(repository.hasSshAgentMachine("alice", server.connector.id, "laptop"))
      .toBe(true);
    expect(repository.hasSshAgentMachine("alice", server.connector.id, "nas"))
      .toBe(false);

    const pairing = repository.createHostConnectorPairing("alice", {
      type: "machine",
      connectorId: server.connector.id,
      sshAlias: "laptop",
    });
    const paired = repository.consumeHostConnectorPairing({
      pairCode: pairing.pairCode,
      name: "laptop",
      version: "0.22.0",
    })!;

    expect(paired.connector.id).not.toBe(server.connector.id);
    expect(paired.adopted).toEqual({
      fromConnectorId: server.connector.id,
      sshAlias: "laptop",
      workspaceIds: expect.arrayContaining(["w-laptop-claude", "w-laptop-codex"]),
      sessionIds: ["s-laptop"],
    });
    expect(paired.adopted!.workspaceIds).toHaveLength(2);
    const hosts = raw
      .prepare(
        "SELECT id, connector_id AS connectorId, name, transport, ssh_alias AS sshAlias FROM agent_hosts ORDER BY id",
      )
      .all();
    expect(hosts).toEqual([
      // Another administrator's machine of the same name stays where it is.
      { id: "bob-laptop", connectorId: server.connector.id, name: "laptop", transport: "ssh", sshAlias: "laptop" },
      { id: "desktop-claude", connectorId: server.connector.id, name: "desktop", transport: "ssh", sshAlias: "desktop" },
      { id: "laptop-claude", connectorId: paired.connector.id, name: "laptop", transport: "local", sshAlias: null },
      { id: "laptop-codex", connectorId: paired.connector.id, name: "laptop", transport: "local", sshAlias: null },
      { id: "server-claude", connectorId: server.connector.id, name: "This server", transport: "local", sshAlias: null },
    ]);
    expect(repository.hasSshAgentMachine("alice", server.connector.id, "laptop"))
      .toBe(false);
    expect(repository.hostConnectorMachineName(paired.connector.id)).toBe(
      "laptop",
    );
    expect(repository.hostConnectorExists(paired.connector.id)).toBe(true);
    expect(repository.hostConnectorExists("nobody-has-this")).toBe(false);
    // A connector paired by hand is not one another connector keeps reachable.
    expect(repository.listLinkedSshAliases(server.connector.id)).toEqual([]);
    expect(
      repository.getLinkedHostConnectorId(server.connector.id, "laptop"),
    ).toBeNull();
  });

  it("records which connector keeps a machine installed through it reachable", () => {
    const server = pair("Server");
    const pairing = repository.createHostConnectorPairing("alice", {
      type: "machine",
      connectorId: server.connector.id,
      sshAlias: "laptop",
      linked: true,
    });
    const paired = repository.consumeHostConnectorPairing({
      pairCode: pairing.pairCode,
      name: "laptop",
      version: "0.23.0",
      linked: true,
    })!;

    expect(repository.listLinkedSshAliases(server.connector.id)).toEqual([
      "laptop",
    ]);
    expect(
      repository.getLinkedHostConnectorId(server.connector.id, "laptop"),
    ).toBe(paired.connector.id);
    expect(
      repository
        .listHostConnectors("alice")
        .find((connector) => connector.id === paired.connector.id),
    ).toMatchObject({
      viaConnectorId: server.connector.id,
      viaSshAlias: "laptop",
    });

    // The machine keeps its connector when the one that linked it is removed.
    expect(repository.deleteHostConnector(server.connector.id, "alice")).toBe(
      true,
    );
    expect(
      repository
        .listHostConnectors("alice")
        .map(({ id, viaConnectorId }) => ({ id, viaConnectorId })),
    ).toEqual([{ id: paired.connector.id, viaConnectorId: null }]);
  });

  it("pairs a connector that dials on its own when the install command is run by hand", () => {
    const server = pair("Server");
    // The install over SSH failed, and the administrator ran its command.
    const pairing = repository.createHostConnectorPairing("alice", {
      type: "machine",
      connectorId: server.connector.id,
      sshAlias: "laptop",
      linked: true,
    });
    const paired = repository.consumeHostConnectorPairing({
      pairCode: pairing.pairCode,
      name: "laptop",
      version: "0.23.0",
    })!;

    expect(repository.listLinkedSshAliases(server.connector.id)).toEqual([]);
    expect(
      repository
        .listHostConnectors("alice")
        .find((connector) => connector.id === paired.connector.id),
    ).toMatchObject({ viaConnectorId: null, viaSshAlias: null });
    // A pairing that was never for a linked install cannot claim a link.
    const plain = repository.createHostConnectorPairing("alice", {
      type: "machine",
      connectorId: server.connector.id,
      sshAlias: "desktop",
    });
    repository.consumeHostConnectorPairing({
      pairCode: plain.pairCode,
      name: "desktop",
      version: "0.23.0",
      linked: true,
    });
    expect(repository.listLinkedSshAliases(server.connector.id)).toEqual([]);
  });

  it("folds an SSH machine into the connector that machine already has", () => {
    const server = pair("Server");
    const laptop = pair("Laptop");
    raw.exec(`
      INSERT INTO agent_hosts (id, user_id, connector_id, name, transport, ssh_alias) VALUES
        ('ssh-claude', 'alice', '${server.connector.id}', 'laptop', 'ssh', 'laptop'),
        ('ssh-codex', 'alice', '${server.connector.id}', 'laptop', 'ssh', 'laptop'),
        ('own-claude', 'alice', '${laptop.connector.id}', 'Laptop', 'local', NULL);
      INSERT INTO agent_connections (id, host_id, provider, executable) VALUES
        ('c-ssh-claude', 'ssh-claude', 'claude', 'claude'),
        ('c-ssh-codex', 'ssh-codex', 'codex', 'codex'),
        ('c-own-claude', 'own-claude', 'claude', 'claude');
      INSERT INTO agent_workspaces (id, connection_id, path, name) VALUES
        ('w-ssh-app', 'c-ssh-claude', '/src/app', 'app'),
        ('w-ssh-site', 'c-ssh-claude', '/src/site', 'site'),
        ('w-ssh-codex', 'c-ssh-codex', '/src/app', 'app'),
        ('w-own-app', 'c-own-claude', '/src/app', 'app');
      INSERT INTO agent_sessions (id, workspace_id, provider_session_path) VALUES
        ('s-ssh-shared', 'w-ssh-app', '/sessions/shared.jsonl'),
        ('s-ssh-only', 'w-ssh-app', '/sessions/ssh-only.jsonl'),
        ('s-ssh-site', 'w-ssh-site', '/sessions/site.jsonl'),
        ('s-own-shared', 'w-own-app', '/sessions/shared.jsonl');
    `);

    const moved = repository.moveSshMachineToConnector({
      userId: "alice",
      fromConnectorId: server.connector.id,
      sshAlias: "laptop",
      toConnectorId: laptop.connector.id,
    })!;

    // Everything that ran over SSH is reported, so it can be stopped there.
    expect(moved.workspaceIds.sort()).toEqual([
      "w-ssh-app",
      "w-ssh-codex",
      "w-ssh-site",
    ]);
    expect(moved.sessionIds.sort()).toEqual([
      "s-ssh-only",
      "s-ssh-shared",
      "s-ssh-site",
    ]);
    expect(
      raw
        .prepare(
          "SELECT id, connector_id AS connectorId, name, transport FROM agent_hosts ORDER BY id",
        )
        .all(),
    ).toEqual([
      { id: "own-claude", connectorId: laptop.connector.id, name: "Laptop", transport: "local" },
      // An agent the machine's connector did not have yet moves whole.
      { id: "ssh-codex", connectorId: laptop.connector.id, name: "Laptop", transport: "local" },
    ]);
    expect(
      raw
        .prepare(
          "SELECT id, connection_id AS connectionId FROM agent_workspaces ORDER BY id",
        )
        .all(),
    ).toEqual([
      { id: "w-own-app", connectionId: "c-own-claude" },
      { id: "w-ssh-codex", connectionId: "c-ssh-codex" },
      { id: "w-ssh-site", connectionId: "c-own-claude" },
    ]);
    // One transcript listed by both stays one session.
    expect(
      raw
        .prepare(
          "SELECT id, workspace_id AS workspaceId FROM agent_sessions ORDER BY id",
        )
        .all(),
    ).toEqual([
      { id: "s-own-shared", workspaceId: "w-own-app" },
      { id: "s-ssh-only", workspaceId: "w-own-app" },
      { id: "s-ssh-site", workspaceId: "w-ssh-site" },
    ]);
  });

  it("does not move a machine to a connector of another administrator", () => {
    raw.prepare("UPDATE user SET role = 'admin' WHERE id = 'bob'").run();
    const server = pair("Server");
    const bobPairing = repository.createHostConnectorPairing("bob");
    const bobs = repository.consumeHostConnectorPairing({
      pairCode: bobPairing.pairCode,
      name: "Bob laptop",
      version: "0.23.0",
    })!;
    raw.exec(`
      INSERT INTO agent_hosts (id, user_id, connector_id, name, transport, ssh_alias) VALUES
        ('ssh-claude', 'alice', '${server.connector.id}', 'laptop', 'ssh', 'laptop');
    `);

    expect(
      repository.moveSshMachineToConnector({
        userId: "alice",
        fromConnectorId: server.connector.id,
        sshAlias: "laptop",
        toConnectorId: bobs.connector.id,
      }),
    ).toBeNull();
    expect(
      repository.moveSshMachineToConnector({
        userId: "alice",
        fromConnectorId: server.connector.id,
        sshAlias: "laptop",
        toConnectorId: server.connector.id,
      }),
    ).toBeNull();
    expect(repository.hasSshAgentMachine("alice", server.connector.id, "laptop"))
      .toBe(true);
  });

  it("keeps an unmanaged connector private to the administrator who paired it", () => {
    const pairing = repository.createHostConnectorPairing("alice");
    const paired = repository.consumeHostConnectorPairing({
      pairCode: pairing.pairCode,
      name: "Alice host",
      version: "0.2.0",
    })!;

    expect(
      repository.getAvailableHostConnector(paired.connector.id, "bob"),
    ).toBeNull();
    expect(repository.listAvailableHostConnectors("bob")).toEqual([]);
  });

  it("rejects expired pairings", () => {
    const pairing = repository.createHostConnectorPairing("alice");
    raw.prepare("UPDATE host_connector_pairings SET expires_at = 0").run();

    expect(
      repository.consumeHostConnectorPairing({
        pairCode: pairing.pairCode,
        name: "Expired",
        version: null,
      }),
    ).toBeNull();
  });
});

describe("managed Host Connector", () => {
  it("can be provisioned before signup and claimed by the first admin", () => {
    raw.exec("DELETE FROM user");
    const provisioned = repository.provisionManagedHostConnector({
      name: "Setup host",
      version: "0.4.0",
    });

    expect(provisioned.connector).toMatchObject({
      userId: null,
      managed: true,
      name: "Setup host",
    });
    raw.prepare(
      "INSERT INTO user (id, name, email, role, created_at) VALUES (?, ?, ?, ?, ?)",
    ).run("owner", "Owner", "owner@example.com", "admin", 1);
    repository.claimManagedHostConnector("owner");

    expect(repository.getManagedHostConnector()).toMatchObject({
      id: provisioned.connector.id,
      userId: "owner",
      managed: true,
    });
    expect(repository.authenticateHostConnectorToken(provisioned.token))
      .toMatchObject({ id: provisioned.connector.id });
  });

  it("adopts an existing admin connector and rotates its credentials", () => {
    const pairing = repository.createHostConnectorPairing("alice");
    const legacy = repository.consumeHostConnectorPairing({
      pairCode: pairing.pairCode,
      name: "Legacy host",
      version: "0.3.4",
    })!;
    const managed = repository.provisionManagedHostConnector({
      name: "Managed host",
      version: "0.4.0",
    });

    expect(managed.connector).toMatchObject({
      id: legacy.connector.id,
      userId: "alice",
      managed: true,
      name: "Managed host",
      version: "0.4.0",
    });
    expect(repository.authenticateHostConnectorToken(legacy.token)).toBeNull();
    expect(repository.authenticateHostConnectorToken(managed.token))
      .toMatchObject({ id: legacy.connector.id });
    expect(repository.listHostConnectors("alice")).toHaveLength(1);
  });

  it("is added beside several paired connectors instead of replacing one", () => {
    const first = pair("Laptop");
    const second = pair("Desktop");
    const managed = repository.provisionManagedHostConnector({
      name: "Managed host",
      version: "0.4.0",
    });

    expect([first.connector.id, second.connector.id]).not.toContain(
      managed.connector.id,
    );
    expect(repository.authenticateHostConnectorToken(first.token))
      .toMatchObject({ id: first.connector.id });
    expect(
      repository.listAvailableHostConnectors("alice").map((connector) => connector.name),
    ).toEqual(["Managed host", "Laptop", "Desktop"]);
    expect(repository.hostConnectorMachineName(managed.connector.id)).toBe(
      "This server",
    );
  });

  it("cannot be paired again with a code", () => {
    const managed = repository.provisionManagedHostConnector({
      name: "Managed host",
      version: "0.4.0",
    });
    const pairing = repository.createHostConnectorPairing("alice", {
      type: "connector",
      connectorId: managed.connector.id,
    });

    expect(
      repository.consumeHostConnectorPairing({
        pairCode: pairing.pairCode,
        name: "Impostor",
        version: null,
      }),
    ).toBeNull();
    expect(repository.authenticateHostConnectorToken(managed.token))
      .toMatchObject({ id: managed.connector.id, name: "Managed host" });
  });

  it("is available to another administrator without transferring ownership", () => {
    raw.prepare("UPDATE user SET role = 'admin' WHERE id = 'bob'").run();
    const managed = repository.provisionManagedHostConnector({
      name: "Managed host",
      version: "0.4.0",
    }).connector;

    expect(repository.getOwnedHostConnector(managed.id, "bob")).toBeNull();
    expect(repository.getAvailableHostConnector(managed.id, "bob")).toMatchObject({
      id: managed.id,
      userId: "alice",
      managed: true,
    });
    expect(repository.listAvailableHostConnectors("bob")).toEqual([
      expect.objectContaining({ id: managed.id, userId: "alice", managed: true }),
    ]);
  });
});
