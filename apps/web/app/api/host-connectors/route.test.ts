import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  isOnline: vi.fn(),
  supports: vi.fn(),
  machineLink: vi.fn(),
  releaseWorkspaces: vi.fn(),
  syncMachineLinks: vi.fn(),
  daemonRequest: vi.fn(),
  createPairing: vi.fn(),
  deleteConnector: vi.fn(),
  getManagedConnector: vi.fn(),
  getOwnedConnector: vi.fn(),
  getAvailableConnector: vi.fn(),
  hasSshMachine: vi.fn(),
  listConnectors: vi.fn(),
  listOwnedConnectors: vi.fn(),
  listLinkedSshAliases: vi.fn(),
  getLinkedConnectorId: vi.fn(),
  moveSshMachine: vi.fn(),
  connectorExists: vi.fn(),
  installs: { current: null as unknown },
  updates: { current: null as unknown },
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/server", () => ({
  auth: { api: { getSession: mocks.getSession } },
}));
vi.mock("@/lib/agents/connector/broker", () => ({
  hostConnectorBroker: {
    isOnline: mocks.isOnline,
    supports: mocks.supports,
    machineLink: mocks.machineLink,
    releaseWorkspaces: mocks.releaseWorkspaces,
    request: mocks.daemonRequest,
  },
}));
vi.mock("@/lib/agents/connector/links", () => ({
  syncMachineLinks: mocks.syncMachineLinks,
}));
vi.mock("@/lib/agents/connector/updates", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/agents/connector/updates")>()),
  // Each test starts with no updates.
  get hostConnectorUpdates() {
    return mocks.updates.current;
  },
}));
vi.mock("@/lib/agents/connector/installs", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/agents/connector/installs")>()),
  // Each test starts with no installs.
  get hostConnectorInstalls() {
    return mocks.installs.current;
  },
}));
vi.mock("@/lib/db/hostConnectors", () => ({
  createHostConnectorPairing: mocks.createPairing,
  deleteHostConnector: mocks.deleteConnector,
  getManagedHostConnector: mocks.getManagedConnector,
  getOwnedHostConnector: mocks.getOwnedConnector,
  getAvailableHostConnector: mocks.getAvailableConnector,
  hasSshAgentMachine: mocks.hasSshMachine,
  listAvailableHostConnectors: mocks.listConnectors,
  listHostConnectors: mocks.listOwnedConnectors,
  listLinkedSshAliases: mocks.listLinkedSshAliases,
  getLinkedHostConnectorId: mocks.getLinkedConnectorId,
  moveSshMachineToConnector: mocks.moveSshMachine,
  hostConnectorExists: mocks.connectorExists,
}));

import { HOST_CONNECTOR_RELEASE_VERSION } from "@overtchat/agent-bridge";

import { HostConnectorInstalls } from "@/lib/agents/connector/installs";
import { HostConnectorUpdates } from "@/lib/agents/connector/updates";
import { DELETE, GET, POST } from "./route";

/** A connector that can do only what is listed. */
function connectorSupports(...capabilities: string[]) {
  mocks.supports.mockImplementation((_id: string, capability: string) =>
    capabilities.includes(capability),
  );
}

/** Lets the steps that follow a connector's answer run. */
async function settled() {
  for (let turn = 0; turn < 5; turn += 1) await Promise.resolve();
}

function request(method = "GET", query = "", body?: unknown): Request {
  return new Request(`http://server.test/api/host-connectors${query}`, {
    method,
    ...(body === undefined
      ? {}
      : {
          body: JSON.stringify(body),
          headers: { "content-type": "application/json" },
        }),
  });
}

describe("Host Connectors route", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.installs.current = new HostConnectorInstalls();
    mocks.updates.current = new HostConnectorUpdates();
    mocks.machineLink.mockReturnValue(null);
    mocks.releaseWorkspaces.mockResolvedValue(undefined);
    mocks.syncMachineLinks.mockResolvedValue(undefined);
    mocks.listLinkedSshAliases.mockReturnValue([]);
    mocks.getLinkedConnectorId.mockReturnValue(null);
    mocks.moveSshMachine.mockReturnValue(null);
    mocks.connectorExists.mockReturnValue(true);
    vi.stubEnv("HOST_CONNECTOR_URL", "http://127.0.0.1:9000");
    mocks.getSession.mockResolvedValue({
      user: { id: "admin", role: "admin" },
    });
    mocks.listConnectors.mockReturnValue([]);
    mocks.listOwnedConnectors.mockReturnValue([]);
    mocks.getAvailableConnector.mockReturnValue(null);
    mocks.hasSshMachine.mockReturnValue(false);
    mocks.getManagedConnector.mockReturnValue(null);
    mocks.isOnline.mockReturnValue(false);
    mocks.supports.mockReturnValue(false);
    mocks.createPairing.mockReturnValue({
      pairCode: "ocp_pair.secret",
      expiresAt: new Date(10_000),
    });
    mocks.getOwnedConnector.mockReturnValue({ id: "connector" });
    mocks.deleteConnector.mockReturnValue(true);
    mocks.daemonRequest.mockResolvedValue({ stopped: true });
  });

  it("keeps connector administration restricted to administrators", async () => {
    mocks.getSession.mockResolvedValue({
      user: { id: "member", role: "user" },
    });

    expect((await GET(request())).status).toBe(403);
    expect((await POST(request("POST"))).status).toBe(403);
    expect(
      (await DELETE(request("DELETE", "?id=connector"))).status,
    ).toBe(403);
    expect(mocks.listConnectors).not.toHaveBeenCalled();
    expect(mocks.createPairing).not.toHaveBeenCalled();
    expect(mocks.daemonRequest).not.toHaveBeenCalled();
  });

  it("returns a one-command local pairing flow", async () => {
    const response = await POST(request("POST"));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      pairCode: "ocp_pair.secret",
      expiresAt: 10_000,
      command: `curl --proto '=https' --tlsv1.2 -fsSL https://overtchat.com/install/connector/${HOST_CONNECTOR_RELEASE_VERSION} | sh -s -- --server 'http://127.0.0.1:9000' --pair-code 'ocp_pair.secret'`,
    });
    expect(mocks.createPairing).toHaveBeenCalledWith("admin", { type: "new" });
  });

  it("pairs the one connector again for a client that sends no target", async () => {
    mocks.listOwnedConnectors.mockReturnValue([{ id: "only", managed: false }]);

    const response = await POST(request("POST"));

    expect(response.status).toBe(200);
    expect(mocks.createPairing).toHaveBeenCalledWith("admin", {
      type: "connector",
      connectorId: "only",
    });
  });

  it("pairs another machine beside the connector setup manages", async () => {
    const managed = { id: "managed", managed: true };
    mocks.listConnectors.mockReturnValue([managed]);
    mocks.getManagedConnector.mockReturnValue(managed);
    vi.stubEnv("BETTER_AUTH_URL", "https://chat.example.com");

    const response = await POST(request("POST", "", { target: "new" }));

    expect(response.status).toBe(200);
    // The server's own connector dials loopback; another computer cannot.
    await expect(response.json()).resolves.toMatchObject({
      command: expect.stringContaining("--server 'https://chat.example.com' "),
    });
    expect(mocks.createPairing).toHaveBeenCalledWith("admin", { type: "new" });
  });

  it("falls back to another address the server is opened at", async () => {
    mocks.listConnectors.mockReturnValue([{ id: "managed", managed: true }]);
    vi.stubEnv("BETTER_AUTH_URL", "http://localhost:4718");
    vi.stubEnv(
      "EXTRA_TRUSTED_ORIGINS",
      "http://192.168.0.5:4718, https://chat.tailnet.example",
    );

    const response = await POST(request("POST", "", { target: "new" }));

    await expect(response.json()).resolves.toMatchObject({
      command: expect.stringContaining("--server 'https://chat.tailnet.example' "),
    });
  });

  it("says so when no address reaches another computer", async () => {
    mocks.listConnectors.mockReturnValue([{ id: "managed", managed: true }]);
    vi.stubEnv("BETTER_AUTH_URL", "http://localhost:4718");
    vi.stubEnv("EXTRA_TRUSTED_ORIGINS", "http://192.168.0.5:4718");

    const response = await POST(request("POST", "", { target: "new" }));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      code: "connector_url_local_only",
    });
    expect(mocks.createPairing).not.toHaveBeenCalled();
  });

  it("pairs a chosen connector again and refuses the managed one", async () => {
    mocks.listConnectors.mockReturnValue([{ id: "laptop", managed: false }]);
    mocks.getOwnedConnector.mockReturnValue({ id: "laptop", managed: false });

    const response = await POST(
      request("POST", "", { target: "connector", connectorId: "laptop" }),
    );

    expect(response.status).toBe(200);
    expect(mocks.getOwnedConnector).toHaveBeenCalledWith("laptop", "admin");
    expect(mocks.createPairing).toHaveBeenCalledWith("admin", {
      type: "connector",
      connectorId: "laptop",
    });

    mocks.createPairing.mockClear();
    mocks.getOwnedConnector.mockReturnValue({ id: "managed", managed: true });
    const managed = await POST(
      request("POST", "", { target: "connector", connectorId: "managed" }),
    );
    expect(managed.status).toBe(409);
    mocks.getOwnedConnector.mockReturnValue(null);
    const missing = await POST(
      request("POST", "", { target: "connector", connectorId: "gone" }),
    );
    expect(missing.status).toBe(404);
    expect(mocks.createPairing).not.toHaveBeenCalled();
  });

  it("pairs a connector again on a server only its own computer can open", async () => {
    // Linked machines count as connectors, yet need no outside address, so a
    // server without one can still have several.
    mocks.listConnectors.mockReturnValue([
      { id: "managed", managed: true },
      { id: "local", managed: false },
      { id: "laptop", managed: false },
    ]);
    mocks.getOwnedConnector.mockReturnValue({ id: "local", managed: false });
    vi.stubEnv("BETTER_AUTH_URL", "http://localhost:4718");

    const response = await POST(
      request("POST", "", { target: "connector", connectorId: "local" }),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      command: expect.stringContaining("--server 'http://127.0.0.1:9000' "),
    });
  });

  it("pairs a connector for a machine reached over SSH, under its name", async () => {
    mocks.listConnectors.mockReturnValue([{ id: "managed", managed: true }]);
    mocks.getAvailableConnector.mockReturnValue({ id: "managed", managed: true });
    mocks.hasSshMachine.mockReturnValue(true);
    vi.stubEnv("HOST_CONNECTOR_URL", "https://chat.example.com");

    const response = await POST(
      request("POST", "", {
        target: "machine",
        connectorId: "managed",
        sshAlias: "yash's mac",
      }),
    );

    expect(response.status).toBe(200);
    expect(mocks.hasSshMachine).toHaveBeenCalledWith(
      "admin",
      "managed",
      "yash's mac",
    );
    await expect(response.json()).resolves.toMatchObject({
      command: expect.stringContaining(
        "--pair-code 'ocp_pair.secret' --name 'yash'\\''s mac'",
      ),
    });
    expect(mocks.createPairing).toHaveBeenCalledWith("admin", {
      type: "machine",
      connectorId: "managed",
      sshAlias: "yash's mac",
    });
  });

  it("has the connector that reaches a machine install one there", async () => {
    mocks.listConnectors.mockReturnValue([{ id: "managed", managed: true }]);
    mocks.getAvailableConnector.mockReturnValue({ id: "managed", managed: true });
    mocks.hasSshMachine.mockReturnValue(true);
    connectorSupports("connector-install-v1");
    vi.stubEnv("HOST_CONNECTOR_URL", "https://chat.example.com");
    let failInstall!: (cause: Error) => void;
    mocks.daemonRequest.mockReturnValue(
      new Promise((_, reject) => {
        failInstall = reject;
      }),
    );

    const response = await POST(
      request("POST", "", {
        target: "machine",
        connectorId: "managed",
        sshAlias: "laptop",
        install: true,
      }),
    );

    expect(mocks.supports).toHaveBeenCalledWith(
      "managed",
      "connector-install-v1",
    );
    expect(mocks.daemonRequest).toHaveBeenCalledWith(
      "managed",
      {
        type: "install_connector",
        sshAlias: "laptop",
        version: HOST_CONNECTOR_RELEASE_VERSION,
        serverUrl: "https://chat.example.com",
        pairCode: "ocp_pair.secret",
        name: "laptop",
        allowInsecureHttp: false,
      },
      11 * 60_000,
    );
    // The command stays available for the administrator to run instead.
    await expect(response.json()).resolves.toMatchObject({
      installing: true,
      command: expect.stringContaining("--name 'laptop'"),
    });
    const running = {
      connectorId: "managed",
      sshAlias: "laptop",
      status: "running",
      error: null,
    };
    await expect((await GET(request())).json()).resolves.toMatchObject({
      installs: [running],
    });

    failInstall(new Error("Could not reach laptop over SSH."));
    await Promise.resolve();

    await expect((await GET(request())).json()).resolves.toMatchObject({
      installs: [
        {
          ...running,
          status: "failed",
          error: "Could not reach laptop over SSH.",
        },
      ],
    });
  });

  it("leaves the install to the administrator when the connector cannot do it", async () => {
    mocks.listConnectors.mockReturnValue([{ id: "managed", managed: true }]);
    mocks.getAvailableConnector.mockReturnValue({ id: "managed", managed: true });
    mocks.hasSshMachine.mockReturnValue(true);
    vi.stubEnv("HOST_CONNECTOR_URL", "https://chat.example.com");

    const response = await POST(
      request("POST", "", {
        target: "machine",
        connectorId: "managed",
        sshAlias: "desktop",
        install: true,
      }),
    );

    const body = (await response.json()) as Record<string, unknown>;
    expect(body.command).toEqual(expect.stringContaining("--name 'desktop'"));
    expect(body).not.toHaveProperty("installing");
    expect(mocks.daemonRequest).not.toHaveBeenCalled();
  });

  it("does not pair for a machine the administrator does not have", async () => {
    mocks.getAvailableConnector.mockReturnValue({ id: "managed", managed: true });

    const unknownMachine = await POST(
      request("POST", "", {
        target: "machine",
        connectorId: "managed",
        sshAlias: "nas",
      }),
    );
    mocks.getAvailableConnector.mockReturnValue(null);
    mocks.hasSshMachine.mockReturnValue(true);
    const unknownConnector = await POST(
      request("POST", "", {
        target: "machine",
        connectorId: "other",
        sshAlias: "nas",
      }),
    );
    const malformed = await POST(request("POST", "", { target: "everything" }));

    expect(unknownMachine.status).toBe(404);
    expect(unknownConnector.status).toBe(404);
    expect(malformed.status).toBe(400);
    expect(mocks.createPairing).not.toHaveBeenCalled();
  });

  it("refuses to pair over cleartext HTTP to another machine with a 400, not a crash", async () => {
    vi.stubEnv("HOST_CONNECTOR_URL", "http://192.168.0.5:4718");

    const response = await POST(request("POST"));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      code: "insecure_connector_url",
      error: expect.stringContaining("HOST_CONNECTOR_ALLOW_INSECURE_HTTP"),
    });
    expect(mocks.createPairing).not.toHaveBeenCalled();
  });

  it("pairs over cleartext HTTP when the operator opts in and tells the connector", async () => {
    vi.stubEnv("HOST_CONNECTOR_URL", "http://192.168.0.5:4718/");
    vi.stubEnv("HOST_CONNECTOR_ALLOW_INSECURE_HTTP", "true");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    const response = await POST(request("POST"));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      command: `curl --proto '=https' --tlsv1.2 -fsSL https://overtchat.com/install/connector/${HOST_CONNECTOR_RELEASE_VERSION} | sh -s -- --server 'http://192.168.0.5:4718' --pair-code 'ocp_pair.secret' --allow-insecure-http`,
    });
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("cleartext HTTP"),
    );
    warn.mockRestore();
  });

  it("keeps loopback and HTTPS install commands unchanged when the opt-in is set", async () => {
    vi.stubEnv("HOST_CONNECTOR_ALLOW_INSECURE_HTTP", "1");

    const local = await (await POST(request("POST"))).json();
    vi.stubEnv("HOST_CONNECTOR_URL", "https://chat.example.com");
    const remote = await (await POST(request("POST"))).json();

    expect(local.command).not.toContain("--allow-insecure-http");
    expect(remote.command).toContain("--server 'https://chat.example.com'");
    expect(remote.command).not.toContain("--allow-insecure-http");
  });

  it("reports an unusable connector URL instead of a 500", async () => {
    vi.stubEnv("HOST_CONNECTOR_URL", "chat.example.com");

    const response = await POST(request("POST"));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      code: "invalid_connector_url",
    });
    expect(mocks.createPairing).not.toHaveBeenCalled();
  });

  it("lists connectors available to the current administrator", async () => {
    mocks.listConnectors.mockReturnValue([
      {
        id: "managed",
        name: "Managed host",
        managed: true,
        version: "0.9.0",
        lastSeenAt: new Date(12_000),
      },
    ]);

    const response = await GET(request());

    expect(response.status).toBe(200);
    expect(mocks.listConnectors).toHaveBeenCalledWith("admin");
    await expect(response.json()).resolves.toMatchObject({
      connectors: [{ id: "managed", managed: true }],
    });
  });

  it("keeps managed connectors under overtchat setup", async () => {
    const managed = {
      id: "managed",
      name: "Managed host",
      managed: true,
      version: "0.4.0",
      lastSeenAt: null,
    };
    mocks.listConnectors.mockReturnValue([managed]);
    mocks.getManagedConnector.mockReturnValue(managed);
    mocks.getOwnedConnector.mockReturnValue(managed);

    const pairResponse = await POST(request("POST"));
    const deleteResponse = await DELETE(
      request("DELETE", "?id=managed"),
    );

    expect(pairResponse.status).toBe(409);
    expect(deleteResponse.status).toBe(409);
    expect(mocks.createPairing).not.toHaveBeenCalled();
    expect(mocks.daemonRequest).not.toHaveBeenCalled();
    expect(mocks.deleteConnector).not.toHaveBeenCalled();
  });

  it("offers an in-place upgrade command for an older connector", async () => {
    mocks.listConnectors.mockReturnValue([
      {
        id: "connector",
        name: "Home server",
        managed: false,
        version: "0.2.0",
        lastSeenAt: new Date(12_000),
      },
    ]);
    mocks.isOnline.mockReturnValue(true);

    const response = await GET(request());

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      connectors: [
        {
          id: "connector",
          name: "Home server",
          managed: false,
          version: "0.2.0",
          lastSeenAt: 12_000,
          online: true,
          upgrade: {
            version: HOST_CONNECTOR_RELEASE_VERSION,
            command: `curl --proto '=https' --tlsv1.2 -fsSL https://overtchat.com/install/connector/${HOST_CONNECTOR_RELEASE_VERSION} | sh -s -- --upgrade`,
          },
          via: null,
          // This connector cannot upgrade itself, so the command is the way.
          update: null,
        },
      ],
      installs: [],
    });
  });

  it("offers an update to an older connector that can upgrade itself", async () => {
    const older = {
      id: "connector",
      name: "Laptop",
      managed: false,
      version: "0.2.0",
      lastSeenAt: null,
    };
    mocks.listConnectors.mockReturnValue([older]);
    connectorSupports("connector-update-v1");

    // Nothing can be asked of a connector that is away.
    await expect((await GET(request())).json()).resolves.toMatchObject({
      connectors: [{ update: null }],
    });

    mocks.isOnline.mockReturnValue(true);
    await expect((await GET(request())).json()).resolves.toMatchObject({
      connectors: [{ update: { status: "available", error: null } }],
    });

    // The one setup installed is updated with the server, not from here.
    mocks.listConnectors.mockReturnValue([{ ...older, managed: true }]);
    await expect((await GET(request())).json()).resolves.toMatchObject({
      connectors: [{ update: null, upgrade: null }],
    });
  });

  it("shows a linked machine with its link and leaves its upgrade to the link", async () => {
    mocks.listConnectors.mockReturnValue([
      {
        id: "laptop",
        name: "laptop",
        managed: false,
        version: "0.2.0",
        lastSeenAt: null,
        viaConnectorId: "managed",
        viaSshAlias: "laptop",
      },
    ]);
    mocks.isOnline.mockReturnValue(true);
    connectorSupports("connector-update-v1");
    mocks.machineLink.mockReturnValue({ state: "down", error: "No route." });

    const body = await (await GET(request())).json();

    expect(mocks.machineLink).toHaveBeenCalledWith("managed", "laptop");
    expect(body.connectors).toEqual([
      expect.objectContaining({
        via: {
          connectorId: "managed",
          sshAlias: "laptop",
          link: { state: "down", error: "No route." },
        },
        upgrade: null,
        update: null,
      }),
    ]);
  });

  it("installs a linked connector on a machine nothing runs on yet", async () => {
    mocks.listConnectors.mockReturnValue([{ id: "managed", managed: true }]);
    mocks.getAvailableConnector.mockReturnValue({ id: "managed", managed: true });
    connectorSupports("machine-links-v1", "connector-install-v1");
    // No address of this server suits another computer; a link needs none.
    vi.stubEnv("BETTER_AUTH_URL", "http://localhost:4718");
    let finish!: (result: unknown) => void;
    mocks.daemonRequest.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    mocks.getLinkedConnectorId.mockReturnValue("laptop-connector");

    const response = await POST(
      request("POST", "", {
        target: "machine",
        connectorId: "managed",
        sshAlias: "laptop",
        install: true,
      }),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      pairCode: "ocp_pair.secret",
      expiresAt: 10_000,
      // Nothing to run by hand.
      command: "",
      installing: true,
    });
    expect(mocks.createPairing).toHaveBeenCalledWith("admin", {
      type: "machine",
      connectorId: "managed",
      sshAlias: "laptop",
      linked: true,
    });
    expect(mocks.daemonRequest).toHaveBeenCalledWith(
      "managed",
      {
        type: "link_machine",
        sshAlias: "laptop",
        pairCode: "ocp_pair.secret",
        name: "laptop",
      },
      11 * 60_000,
    );
    const install = { connectorId: "managed", sshAlias: "laptop" };
    await expect((await GET(request())).json()).resolves.toMatchObject({
      installs: [{ ...install, status: "running" }],
    });

    finish({ installed: true });
    await settled();

    // The connector is told to keep the new machine reachable.
    expect(mocks.syncMachineLinks).toHaveBeenCalledWith("managed");
    expect(mocks.getLinkedConnectorId).toHaveBeenCalledWith("managed", "laptop");
    expect(mocks.moveSshMachine).not.toHaveBeenCalled();
    await expect((await GET(request())).json()).resolves.toMatchObject({
      installs: [
        { ...install, status: "installed", machineConnectorId: "laptop-connector" },
      ],
    });
  });

  it("joins a machine to the connector it already has instead of installing", async () => {
    mocks.getAvailableConnector.mockReturnValue({ id: "managed", managed: true });
    mocks.hasSshMachine.mockReturnValue(true);
    connectorSupports("machine-links-v1");
    vi.stubEnv("HOST_CONNECTOR_URL", "https://chat.example.com");
    mocks.daemonRequest.mockResolvedValue({ existing: { connectorId: "own" } });
    mocks.getOwnedConnector.mockReturnValue({ id: "own", viaConnectorId: null });
    mocks.isOnline.mockReturnValue(true);
    const moved = {
      fromConnectorId: "managed",
      sshAlias: "laptop",
      workspaceIds: ["workspace"],
      sessionIds: ["session"],
    };
    mocks.moveSshMachine.mockReturnValue(moved);

    await POST(
      request("POST", "", {
        target: "machine",
        connectorId: "managed",
        sshAlias: "laptop",
        install: true,
      }),
    );
    await settled();

    expect(mocks.moveSshMachine).toHaveBeenCalledWith({
      userId: "admin",
      fromConnectorId: "managed",
      sshAlias: "laptop",
      toConnectorId: "own",
    });
    // What ran there over SSH is stopped on the connector that ran it.
    expect(mocks.releaseWorkspaces).toHaveBeenCalledWith("managed", moved);
    // A machine this connector links already has its link opened again.
    expect(mocks.syncMachineLinks).toHaveBeenCalledWith("managed");
    await expect((await GET(request())).json()).resolves.toMatchObject({
      installs: [{ status: "installed", machineConnectorId: "own" }],
    });
  });

  it("leaves a machine on SSH when its connector belongs elsewhere", async () => {
    mocks.getAvailableConnector.mockReturnValue({ id: "managed", managed: true });
    mocks.hasSshMachine.mockReturnValue(true);
    connectorSupports("machine-links-v1");
    vi.stubEnv("HOST_CONNECTOR_URL", "https://chat.example.com");
    const install = () =>
      POST(
        request("POST", "", {
          target: "machine",
          connectorId: "managed",
          sshAlias: "laptop",
          install: true,
        }),
      );

    // Paired with another server, or with another administrator here.
    mocks.daemonRequest.mockResolvedValue({ existing: { connectorId: "other" } });
    mocks.getOwnedConnector.mockReturnValue(null);
    await install();
    await settled();
    await expect((await GET(request())).json()).resolves.toMatchObject({
      installs: [
        {
          status: "failed",
          error: expect.stringContaining("paired with another OvertChat server"),
        },
      ],
    });
    expect(mocks.releaseWorkspaces).not.toHaveBeenCalled();

    // The alias leads back to the machine the connector itself runs on.
    mocks.daemonRequest.mockResolvedValue({ existing: { connectorId: "managed" } });
    mocks.moveSshMachine.mockClear();
    await install();
    await settled();
    await expect((await GET(request())).json()).resolves.toMatchObject({
      installs: [
        {
          status: "failed",
          error: expect.stringContaining("is the machine this Host Connector runs on"),
        },
      ],
    });
    expect(mocks.moveSshMachine).not.toHaveBeenCalled();
  });

  it("leaves a machine on SSH while the connector it has is not running", async () => {
    mocks.getAvailableConnector.mockReturnValue({ id: "managed", managed: true });
    mocks.hasSshMachine.mockReturnValue(true);
    connectorSupports("machine-links-v1");
    vi.stubEnv("HOST_CONNECTOR_URL", "https://chat.example.com");
    mocks.daemonRequest.mockResolvedValue({ existing: { connectorId: "own" } });
    mocks.getOwnedConnector.mockReturnValue({ id: "own", viaConnectorId: null });
    mocks.isOnline.mockReturnValue(false);
    const install = () =>
      POST(
        request("POST", "", {
          target: "machine",
          connectorId: "managed",
          sshAlias: "laptop",
          install: true,
        }),
      );

    await install();
    await settled();

    // Its folders would follow it to where nothing can run them.
    expect(mocks.moveSshMachine).not.toHaveBeenCalled();
    expect(mocks.releaseWorkspaces).not.toHaveBeenCalled();
    await expect((await GET(request())).json()).resolves.toMatchObject({
      installs: [
        {
          status: "failed",
          error:
            "The Host Connector already on laptop is not running. Start it on that machine, or remove it there. laptop keeps working over SSH.",
        },
      ],
    });

    // One this connector links is away only until its link is back.
    mocks.getOwnedConnector.mockReturnValue({ id: "own", viaConnectorId: "managed" });
    mocks.moveSshMachine.mockReturnValue({
      fromConnectorId: "managed",
      sshAlias: "laptop",
      workspaceIds: [],
      sessionIds: [],
    });
    await install();
    await settled();
    expect(mocks.moveSshMachine).toHaveBeenCalled();
    await expect((await GET(request())).json()).resolves.toMatchObject({
      installs: [{ status: "installed", machineConnectorId: "own" }],
    });
  });

  it("replaces a linked connector left behind by a machine that was removed", async () => {
    mocks.getAvailableConnector.mockReturnValue({ id: "managed", managed: true });
    connectorSupports("machine-links-v1");
    vi.stubEnv("HOST_CONNECTOR_URL", "https://chat.example.com");
    // Removed while the machine was away: nothing took its connector off.
    mocks.connectorExists.mockReturnValue(false);
    mocks.daemonRequest
      .mockResolvedValueOnce({ existing: { connectorId: "gone", linked: true } })
      .mockResolvedValueOnce({ installed: true });
    mocks.getLinkedConnectorId.mockReturnValue("laptop-connector");

    await POST(
      request("POST", "", {
        target: "machine",
        connectorId: "managed",
        sshAlias: "laptop",
        install: true,
      }),
    );
    await settled();

    const link = {
      type: "link_machine",
      sshAlias: "laptop",
      pairCode: "ocp_pair.secret",
      name: "laptop",
    };
    expect(mocks.daemonRequest.mock.calls).toEqual([
      ["managed", link, 11 * 60_000],
      ["managed", { ...link, replace: "gone" }, 11 * 60_000],
    ]);
    expect(mocks.connectorExists).toHaveBeenCalledWith("gone");
    expect(mocks.moveSshMachine).not.toHaveBeenCalled();
    await expect((await GET(request())).json()).resolves.toMatchObject({
      installs: [{ status: "installed", machineConnectorId: "laptop-connector" }],
    });
  });

  it("replaces no connector that an account still has, or that is not a link", async () => {
    mocks.getAvailableConnector.mockReturnValue({ id: "managed", managed: true });
    connectorSupports("machine-links-v1");
    vi.stubEnv("HOST_CONNECTOR_URL", "https://chat.example.com");
    mocks.getOwnedConnector.mockReturnValue(null);
    const install = () =>
      POST(
        request("POST", "", {
          target: "machine",
          connectorId: "managed",
          sshAlias: "laptop",
          install: true,
        }),
      );

    // Another administrator's link to the same machine.
    mocks.connectorExists.mockReturnValue(true);
    mocks.daemonRequest.mockResolvedValue({
      existing: { connectorId: "theirs", linked: true },
    });
    await install();
    await settled();
    expect(mocks.daemonRequest).toHaveBeenCalledTimes(1);

    // Paired by hand, perhaps with another server.
    mocks.daemonRequest.mockClear();
    mocks.connectorExists.mockReturnValue(false);
    mocks.daemonRequest.mockResolvedValue({ existing: { connectorId: "other" } });
    await install();
    await settled();
    expect(mocks.daemonRequest).toHaveBeenCalledTimes(1);
    await expect((await GET(request())).json()).resolves.toMatchObject({
      installs: [
        {
          status: "failed",
          error: expect.stringContaining("paired with another OvertChat server"),
        },
      ],
    });
  });

  it("adds no machine through a connector that cannot link, or under an unsafe name", async () => {
    mocks.getAvailableConnector.mockReturnValue({ id: "managed", managed: true });
    const add = (sshAlias: string) =>
      POST(
        request("POST", "", {
          target: "machine",
          connectorId: "managed",
          sshAlias,
          install: true,
        }),
      );

    connectorSupports("connector-install-v1");
    expect((await add("laptop")).status).toBe(404);
    connectorSupports("machine-links-v1");
    expect((await add("-oProxyCommand=evil")).status).toBe(404);
    expect((await add("lap top")).status).toBe(404);

    expect(mocks.createPairing).not.toHaveBeenCalled();
    expect(mocks.daemonRequest).not.toHaveBeenCalled();
  });

  it("does not offer a reinstall or downgrade for a current or newer connector", async () => {
    mocks.listConnectors.mockReturnValue([
      {
        id: "current",
        name: "Current",
        managed: false,
        version: HOST_CONNECTOR_RELEASE_VERSION,
        lastSeenAt: null,
      },
      {
        id: "newer",
        name: "Newer",
        managed: false,
        version: "99.0.0",
        lastSeenAt: null,
      },
    ]);

    const response = await GET(request());
    const data = (await response.json()) as {
      connectors: Array<{ upgrade: unknown }>;
    };

    expect(data.connectors.map((connector) => connector.upgrade)).toEqual([
      null,
      null,
    ]);
  });

  it("stops active runtimes before deleting an owned connector", async () => {
    const response = await DELETE(
      request("DELETE", "?id=connector"),
    );

    expect(response.status).toBe(204);
    expect(mocks.getOwnedConnector).toHaveBeenCalledWith(
      "connector",
      "admin",
    );
    expect(mocks.daemonRequest).toHaveBeenCalledWith("connector", {
      type: "stop_all",
    });
    expect(mocks.deleteConnector).toHaveBeenCalledWith(
      "connector",
      "admin",
    );
    expect(mocks.daemonRequest.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.deleteConnector.mock.invocationCallOrder[0],
    );
  });

  it("keeps a connector while machines reach the server through it", async () => {
    mocks.listLinkedSshAliases.mockReturnValue(["laptop", "desktop"]);

    const response = await DELETE(request("DELETE", "?id=connector"));

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({
      code: "connector_links_machines",
      error: expect.stringContaining("laptop, desktop"),
    });
    expect(mocks.daemonRequest).not.toHaveBeenCalled();
    expect(mocks.deleteConnector).not.toHaveBeenCalled();
  });

  it("takes a linked connector off its machine when it is removed", async () => {
    mocks.getOwnedConnector.mockReturnValue({
      id: "laptop",
      viaConnectorId: "managed",
      viaSshAlias: "laptop",
    });

    const response = await DELETE(request("DELETE", "?id=laptop"));

    expect(response.status).toBe(204);
    expect(mocks.daemonRequest.mock.calls).toEqual([
      ["laptop", { type: "stop_all" }],
      [
        "managed",
        // Named, so nothing else found on that machine is taken off it.
        {
          type: "unlink_machine",
          sshAlias: "laptop",
          uninstall: true,
          connectorId: "laptop",
        },
        90_000,
      ],
    ]);
    expect(mocks.daemonRequest.mock.invocationCallOrder[1]).toBeLessThan(
      mocks.deleteConnector.mock.invocationCallOrder[0],
    );
    // The connector that linked it stops keeping the link.
    expect(mocks.syncMachineLinks).toHaveBeenCalledWith("managed");
  });

  it("still removes a linked connector when the one that linked it is away", async () => {
    mocks.getOwnedConnector.mockReturnValue({
      id: "laptop",
      viaConnectorId: "managed",
      viaSshAlias: "laptop",
    });
    mocks.daemonRequest.mockRejectedValue(new Error("offline"));

    const response = await DELETE(request("DELETE", "?id=laptop"));

    expect(response.status).toBe(204);
    expect(mocks.deleteConnector).toHaveBeenCalledWith("laptop", "admin");
  });

  it("does not interrupt runtimes for an unknown connector", async () => {
    mocks.getOwnedConnector.mockReturnValue(null);

    const response = await DELETE(
      request("DELETE", "?id=missing"),
    );

    expect(response.status).toBe(404);
    expect(mocks.daemonRequest).not.toHaveBeenCalled();
    expect(mocks.deleteConnector).not.toHaveBeenCalled();
  });
});
