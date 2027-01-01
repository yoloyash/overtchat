import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  getOwnedAgentWorkspace: vi.fn(),
  daemonRequest: vi.fn(),
  isOnline: vi.fn(),
  supports: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/server", () => ({
  auth: { api: { getSession: mocks.getSession } },
}));
vi.mock("@/lib/db/agentConnections", () => ({
  getOwnedAgentWorkspace: mocks.getOwnedAgentWorkspace,
}));
vi.mock("@/lib/agents/connector/broker", () => ({
  hostConnectorBroker: {
    request: mocks.daemonRequest,
    isOnline: mocks.isOnline,
    supports: mocks.supports,
  },
}));

import { GET } from "./route";

const context = { params: Promise.resolve({ id: "workspace" }) };
const url = "http://server.test/api/agent-workspaces/workspace/changes";
const changes = {
  compare: "all",
  base: { ref: "origin/main", name: "main" },
  files: [
    {
      path: "src/new.ts",
      originalPath: "src/old.ts",
      change: "renamed",
      additions: 4,
      deletions: 1,
      binary: false,
    },
  ],
  total: { files: 1, additions: 4, deletions: 1 },
  truncated: false,
};

describe("agent workspace changes route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getSession.mockResolvedValue({
      user: { id: "owner", role: "admin" },
    });
    mocks.getOwnedAgentWorkspace.mockResolvedValue({
      host: {
        connectorId: "connector",
        transport: "ssh",
        sshAlias: "workstation",
        userId: "owner",
      },
      connection: { shellMode: "interactive" },
      workspace: { id: "workspace", path: "/srv/project" },
    });
    mocks.isOnline.mockReturnValue(true);
    mocks.supports.mockReturnValue(true);
    mocks.daemonRequest.mockResolvedValue(changes);
  });

  it("lists the files one comparison changed", async () => {
    const response = await GET(new Request(`${url}?compare=all`), context);

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual({ changes });
    expect(mocks.getOwnedAgentWorkspace).toHaveBeenCalledWith(
      "workspace",
      "owner",
    );
    expect(mocks.daemonRequest).toHaveBeenCalledWith("connector", {
      type: "list_workspace_changes",
      target: {
        transport: "ssh",
        alias: "workstation",
        shellMode: "interactive",
      },
      root: "/srv/project",
      compare: "all",
    });
  });

  it("rejects a missing or unknown comparison", async () => {
    expect((await GET(new Request(url), context)).status).toBe(400);
    expect(
      (await GET(new Request(`${url}?compare=sideways`), context)).status,
    ).toBe(400);
    expect(mocks.daemonRequest).not.toHaveBeenCalled();
  });

  it("rejects strangers and connectors that cannot compare", async () => {
    const request = () => new Request(`${url}?compare=committed`);

    mocks.supports.mockReturnValueOnce(false);
    const outdated = await GET(request(), context);
    expect(outdated.status).toBe(426);
    expect(mocks.supports).toHaveBeenCalledWith(
      "connector",
      "workspace-changes-v1",
    );

    mocks.getOwnedAgentWorkspace.mockResolvedValueOnce(null);
    expect((await GET(request(), context)).status).toBe(404);
    mocks.getSession.mockResolvedValueOnce({
      user: { id: "guest", role: "user" },
    });
    expect((await GET(request(), context)).status).toBe(403);
    mocks.getSession.mockResolvedValueOnce(null);
    expect((await GET(request(), context)).status).toBe(401);
    expect(mocks.daemonRequest).not.toHaveBeenCalled();
  });

  it("passes on what the machine answered when the listing fails", async () => {
    mocks.daemonRequest.mockRejectedValueOnce(new Error("not a git repository"));

    const response = await GET(new Request(`${url}?compare=all`), context);

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "not a git repository" });
  });
});
