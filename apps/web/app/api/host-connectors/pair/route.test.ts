import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  consumePairing: vi.fn(),
  releaseWorkspaces: vi.fn(),
  settleInstall: vi.fn(),
  syncMachineLinks: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/agents/connector/broker", () => ({
  hostConnectorBroker: { releaseWorkspaces: mocks.releaseWorkspaces },
}));
vi.mock("@/lib/agents/connector/installs", () => ({
  hostConnectorInstalls: { settle: mocks.settleInstall },
}));
vi.mock("@/lib/agents/connector/links", () => ({
  syncMachineLinks: mocks.syncMachineLinks,
}));
vi.mock("@/lib/db/hostConnectors", () => ({
  consumeHostConnectorPairing: mocks.consumePairing,
}));

import { POST } from "./route";

function request(body: unknown): Request {
  return new Request("http://server.test/api/host-connectors/pair", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

describe("Host Connector pairing route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.releaseWorkspaces.mockResolvedValue(undefined);
    mocks.syncMachineLinks.mockResolvedValue(undefined);
  });

  it("issues the connector its token", async () => {
    mocks.consumePairing.mockReturnValue({
      connector: { id: "laptop" },
      token: "oct_laptop.secret",
      adopted: null,
    });

    const response = await POST(
      request({ pairCode: "ocp_pair.secret", name: " Laptop ", version: "0.22.0" }),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      connectorId: "laptop",
      token: "oct_laptop.secret",
    });
    expect(mocks.consumePairing).toHaveBeenCalledWith({
      pairCode: "ocp_pair.secret",
      name: "Laptop",
      version: "0.22.0",
      linked: false,
    });
    expect(mocks.releaseWorkspaces).not.toHaveBeenCalled();
    // A connector that dials on its own has no link to keep.
    expect(mocks.syncMachineLinks).not.toHaveBeenCalled();
    expect(mocks.settleInstall).not.toHaveBeenCalled();
  });

  it("has a linked connector's link kept from the moment it pairs", async () => {
    mocks.consumePairing.mockReturnValue({
      connector: {
        id: "laptop",
        userId: "alice",
        viaConnectorId: "server",
        viaSshAlias: "laptop",
      },
      token: "oct_laptop.secret",
      adopted: null,
    });

    const response = await POST(
      request({ pairCode: "ocp_pair.secret", name: "laptop", linked: true }),
    );

    expect(response.status).toBe(200);
    // Not left to the request that started the install, which is lost when
    // the installing connector reconnects before it answers.
    expect(mocks.syncMachineLinks).toHaveBeenCalledWith("server");
    expect(mocks.settleInstall).toHaveBeenCalledWith(
      "alice",
      { connectorId: "server", sshAlias: "laptop" },
      "laptop",
    );
  });

  it("passes on that the connector reaches the server through another one", async () => {
    mocks.consumePairing.mockReturnValue({
      connector: { id: "laptop" },
      token: "oct_laptop.secret",
      adopted: null,
    });

    await POST(
      request({ pairCode: "ocp_pair.secret", name: "laptop", linked: true }),
    );

    expect(mocks.consumePairing).toHaveBeenCalledWith(
      expect.objectContaining({ linked: true }),
    );
    const malformed = await POST(
      request({ pairCode: "ocp_pair.secret", name: "laptop", linked: "yes" }),
    );
    expect(malformed.status).toBe(400);
  });

  it("stops what the old connector runs over SSH for a machine that moved", async () => {
    const adopted = {
      fromConnectorId: "server",
      sshAlias: "laptop",
      workspaceIds: ["workspace"],
      sessionIds: ["session"],
    };
    mocks.consumePairing.mockReturnValue({
      connector: { id: "laptop" },
      token: "oct_laptop.secret",
      adopted,
    });

    const response = await POST(
      request({ pairCode: "ocp_pair.secret", name: "laptop" }),
    );

    expect(response.status).toBe(200);
    expect(mocks.releaseWorkspaces).toHaveBeenCalledWith("server", adopted);
  });

  it("rejects an unknown code and a malformed request", async () => {
    mocks.consumePairing.mockReturnValue(null);

    const unknown = await POST(request({ pairCode: "ocp_x.y", name: "Laptop" }));
    const malformed = await POST(request({ pairCode: "ocp_x.y", name: " " }));

    expect(unknown.status).toBe(401);
    expect(malformed.status).toBe(400);
    expect(mocks.releaseWorkspaces).not.toHaveBeenCalled();
  });
});
