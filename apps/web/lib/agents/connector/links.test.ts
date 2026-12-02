import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  supports: vi.fn(),
  request: vi.fn(),
  listLinkedSshAliases: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/agents/connector/broker", () => ({
  hostConnectorBroker: { supports: mocks.supports, request: mocks.request },
}));
vi.mock("@/lib/db/hostConnectors", () => ({
  listLinkedSshAliases: mocks.listLinkedSshAliases,
}));

import { syncMachineLinks } from "./links";

describe("syncMachineLinks", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.supports.mockReturnValue(true);
    mocks.request.mockResolvedValue({});
    mocks.listLinkedSshAliases.mockReturnValue(["laptop", "desktop"]);
  });

  it("tells a connector every machine that reaches the server through it", async () => {
    await syncMachineLinks("hub");

    expect(mocks.listLinkedSshAliases).toHaveBeenCalledWith("hub");
    expect(mocks.request).toHaveBeenCalledWith("hub", {
      type: "set_machine_links",
      sshAliases: ["laptop", "desktop"],
    });
  });

  it("sends an empty list, so links to removed machines are dropped", async () => {
    mocks.listLinkedSshAliases.mockReturnValue([]);

    await syncMachineLinks("hub");

    expect(mocks.request).toHaveBeenCalledWith("hub", {
      type: "set_machine_links",
      sshAliases: [],
    });
  });

  it("asks nothing of a connector that keeps no links", async () => {
    mocks.supports.mockReturnValue(false);

    await syncMachineLinks("old");

    expect(mocks.supports).toHaveBeenCalledWith("old", "machine-links-v1");
    expect(mocks.request).not.toHaveBeenCalled();
  });

  it("leaves a connector that is away for its return", async () => {
    mocks.request.mockRejectedValue(new Error("offline"));

    await expect(syncMachineLinks("hub")).resolves.toBeUndefined();
  });
});
