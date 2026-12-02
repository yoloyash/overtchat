import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  supports: vi.fn(),
  daemonRequest: vi.fn(),
  getOwnedConnector: vi.fn(),
  updates: { current: null as unknown },
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/server", () => ({
  auth: { api: { getSession: mocks.getSession } },
}));
vi.mock("@/lib/agents/connector/broker", () => ({
  hostConnectorBroker: {
    supports: mocks.supports,
    request: mocks.daemonRequest,
  },
}));
vi.mock("@/lib/agents/connector/updates", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/agents/connector/updates")>()),
  // Each test starts with no updates.
  get hostConnectorUpdates() {
    return mocks.updates.current;
  },
}));
vi.mock("@/lib/db/hostConnectors", () => ({
  getOwnedHostConnector: mocks.getOwnedConnector,
}));

import { HOST_CONNECTOR_RELEASE_VERSION } from "@overtchat/agent-bridge";

import { HostConnectorUpdates } from "@/lib/agents/connector/updates";
import { POST } from "./route";

function update(id = "laptop"): Promise<Response> {
  return POST(
    new Request(`http://server.test/api/host-connectors/update?id=${id}`, {
      method: "POST",
    }),
  );
}

describe("Host Connector update route", () => {
  let updates: HostConnectorUpdates;

  beforeEach(() => {
    vi.clearAllMocks();
    updates = new HostConnectorUpdates();
    mocks.updates.current = updates;
    mocks.getSession.mockResolvedValue({ user: { id: "admin", role: "admin" } });
    mocks.getOwnedConnector.mockReturnValue({ id: "laptop", managed: false });
    mocks.supports.mockReturnValue(true);
    mocks.daemonRequest.mockReturnValue(new Promise(() => {}));
  });

  it("is for administrators and their own connectors", async () => {
    mocks.getSession.mockResolvedValue(null);
    expect((await update()).status).toBe(401);
    mocks.getSession.mockResolvedValue({ user: { id: "member", role: "user" } });
    expect((await update()).status).toBe(403);
    mocks.getSession.mockResolvedValue({ user: { id: "admin", role: "admin" } });
    mocks.getOwnedConnector.mockReturnValue(null);
    expect((await update()).status).toBe(404);

    expect(mocks.getOwnedConnector).toHaveBeenCalledWith("laptop", "admin");
    expect(mocks.daemonRequest).not.toHaveBeenCalled();
  });

  it("asks the connector to upgrade itself to the release this server expects", async () => {
    const response = await update();

    expect(response.status).toBe(202);
    expect(mocks.supports).toHaveBeenCalledWith("laptop", "connector-update-v1");
    expect(mocks.daemonRequest).toHaveBeenCalledWith(
      "laptop",
      { type: "update_connector", version: HOST_CONNECTOR_RELEASE_VERSION },
      11 * 60_000,
    );
    expect(updates.get("laptop")).toEqual({ status: "running", error: null });

    // A second request does not start the upgrade again beside the first.
    const again = await update();
    expect(again.status).toBe(409);
    await expect(again.json()).resolves.toMatchObject({
      code: "already_updating",
    });
    expect(mocks.daemonRequest).toHaveBeenCalledTimes(1);
  });

  it("reports why an upgrade the connector could not perform failed", async () => {
    mocks.daemonRequest.mockResolvedValue({
      status: "failed",
      error: "The download failed.",
    });

    await update();
    await Promise.resolve();

    expect(updates.get("laptop")).toEqual({
      status: "failed",
      error: "The download failed.",
    });
    // A failed upgrade can be tried again.
    expect((await update()).status).toBe(202);
  });

  it("leaves connectors that are upgraded another way alone", async () => {
    const refused = async () => {
      const response = await update();
      expect(response.status).toBe(409);
      await expect(response.json()).resolves.toMatchObject({
        code: "connector_update_unavailable",
      });
    };

    // Installed by setup: upgraded with the server.
    mocks.getOwnedConnector.mockReturnValue({ id: "laptop", managed: true });
    await refused();
    // Linked: upgraded by the connector that keeps its link.
    mocks.getOwnedConnector.mockReturnValue({
      id: "laptop",
      managed: false,
      viaConnectorId: "hub",
    });
    await refused();
    // Too old, or not installed in a way it can replace.
    mocks.getOwnedConnector.mockReturnValue({ id: "laptop", managed: false });
    mocks.supports.mockReturnValue(false);
    await refused();

    expect(mocks.daemonRequest).not.toHaveBeenCalled();
  });
});
