import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  getOwnedAgentSession: vi.fn(),
  daemonRequest: vi.fn(),
  isOnline: vi.fn(),
  supports: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/server", () => ({
  auth: { api: { getSession: mocks.getSession } },
}));
vi.mock("@/lib/db/agentConnections", () => ({
  getOwnedAgentSession: mocks.getOwnedAgentSession,
}));
vi.mock("@/lib/agents/connector/broker", () => ({
  hostConnectorBroker: {
    request: mocks.daemonRequest,
    isOnline: mocks.isOnline,
    supports: mocks.supports,
  },
}));

import { GET } from "./route";

const owned = {
  host: {
    connectorId: "connector",
    transport: "local",
    sshAlias: null,
    userId: "owner",
  },
  connection: {
    id: "connection",
    provider: "pi",
    shellMode: "interactive",
    executable: "pi",
    detectedVersion: "0.55.0",
  },
  workspace: { id: "workspace", path: "/workspace" },
  agentSession: {
    id: "session",
    providerSessionId: "provider-session",
    providerSessionPath: "/sessions/provider-session.jsonl",
    firstMessage: null,
  },
};

const context = { params: Promise.resolve({ id: "session" }) };

const result = {
  sessionId: "session",
  cursor: { epoch: "epoch", sequence: 7 },
  anchor: "older",
  matches: [{ index: 4, count: 2 }],
  truncated: false,
};

function search(params: Record<string, string>): Promise<Response> {
  return GET(
    new Request(
      `http://server.test/api/agent-sessions/session/search?${new URLSearchParams(params)}`,
    ),
    context,
  );
}

describe("agent session search route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getSession.mockResolvedValue({ user: { id: "owner", role: "admin" } });
    mocks.getOwnedAgentSession.mockResolvedValue(owned);
    mocks.isOnline.mockReturnValue(true);
    mocks.supports.mockReturnValue(true);
    mocks.daemonRequest.mockResolvedValue(result);
  });

  it("relays a search of the owner's session to its connector", async () => {
    const response = await search({ q: "retry budget", before: "older" });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ search: result });
    expect(mocks.getOwnedAgentSession).toHaveBeenCalledWith("session", "owner");
    expect(mocks.supports).toHaveBeenCalledWith("connector", "session-search-v1");
    expect(mocks.daemonRequest).toHaveBeenCalledWith(
      "connector",
      expect.objectContaining({
        type: "session_search",
        before: "older",
        query: "retry budget",
        session: expect.objectContaining({
          sessionId: "session",
          providerSessionId: "provider-session",
        }),
      }),
    );
  });

  it("answers with no search for a connector that predates it", async () => {
    mocks.supports.mockReturnValue(false);
    const response = await search({ q: "retry", before: "older" });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ search: null });
    expect(mocks.daemonRequest).not.toHaveBeenCalled();
  });

  it("reports an offline connector instead of calling it outdated", async () => {
    mocks.isOnline.mockReturnValue(false);
    mocks.supports.mockReturnValue(false);
    mocks.daemonRequest.mockRejectedValue(new Error("The Host Connector is offline."));
    const response = await search({ q: "retry", before: "older" });
    expect(response.status).toBe(400);
    expect((await response.json()).error).toContain("offline");
  });

  it("rejects a result for another session or another window", async () => {
    mocks.daemonRequest.mockResolvedValueOnce({ ...result, sessionId: "other" });
    expect((await search({ q: "retry", before: "older" })).status).toBe(400);
    mocks.daemonRequest.mockResolvedValueOnce({ ...result, anchor: "newer" });
    expect((await search({ q: "retry", before: "older" })).status).toBe(400);
    mocks.daemonRequest.mockResolvedValueOnce({ ...result, matches: [{ index: 1 }] });
    expect((await search({ q: "retry", before: "older" })).status).toBe(400);
  });

  it("validates the query and cursor before reaching the connector", async () => {
    expect((await search({ q: "   ", before: "older" })).status).toBe(400);
    expect((await search({ q: "x".repeat(201), before: "older" })).status).toBe(400);
    expect((await search({ q: "retry" })).status).toBe(400);
    expect((await search({ q: "retry", before: "x".repeat(2049) })).status).toBe(400);
    expect(mocks.daemonRequest).not.toHaveBeenCalled();
  });

  it("requires the session's owner", async () => {
    mocks.getSession.mockResolvedValueOnce(null);
    expect((await search({ q: "retry", before: "older" })).status).toBe(401);
    mocks.getOwnedAgentSession.mockResolvedValueOnce(null);
    expect((await search({ q: "retry", before: "older" })).status).toBe(404);
    expect(mocks.daemonRequest).not.toHaveBeenCalled();
  });
});
