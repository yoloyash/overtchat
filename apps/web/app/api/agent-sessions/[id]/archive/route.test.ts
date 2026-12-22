import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  sessionDirectoryEntry: vi.fn(),
  getOwnedAgentSession: vi.fn(),
  setAgentSessionArchived: vi.fn(),
}));

vi.mock("@/lib/agents/connector/broker", () => ({ hostConnectorBroker: { sessionDirectoryEntry: mocks.sessionDirectoryEntry } }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/server", () => ({
  auth: { api: { getSession: mocks.getSession } },
}));
vi.mock("@/lib/db/agentConnections", () => ({
  getOwnedAgentSession: mocks.getOwnedAgentSession,
  setAgentSessionArchived: mocks.setAgentSessionArchived,
}));

import { PUT } from "./route";

function put(body: unknown) {
  return PUT(
    new Request("http://localhost/api/agent-sessions/session/archive", {
      method: "PUT",
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: "session" }) },
  );
}

describe("agent session archive", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.sessionDirectoryEntry.mockReturnValue({ runtimeStatus: "idle" });
    mocks.getSession.mockResolvedValue({
      user: { id: "owner", role: "admin" },
    });
    mocks.getOwnedAgentSession.mockResolvedValue({ agentSession: { id: "session" } });
  });

  it("archives and restores an owned session", async () => {
    for (const archived of [true, false]) {
      expect((await put({ archived })).status).toBe(204);
      expect(mocks.getOwnedAgentSession).toHaveBeenCalledWith("session", "owner");
      expect(mocks.setAgentSessionArchived).toHaveBeenLastCalledWith({ agentSession: { id: "session" } }, archived);
    }
  });

  it.each([{ runtimeStatus: "running" }, { attention: { kind: "approval" } }, { attention: { kind: "question" } }])("keeps a busy session visible: %o", async (state) => {
    mocks.sessionDirectoryEntry.mockReturnValue(state);
    expect((await put({ archived: true })).status).toBe(409);
    expect(mocks.setAgentSessionArchived).not.toHaveBeenCalled();
  });

  it("rejects malformed or unauthorized requests", async () => {
    expect((await put({ archived: "true" })).status).toBe(400);
    mocks.getOwnedAgentSession.mockResolvedValue(null);
    expect((await put({ archived: true })).status).toBe(404);
    mocks.getSession.mockResolvedValue({ user: { id: "member", role: "user" } });
    expect((await put({ archived: true })).status).toBe(403);
    mocks.getSession.mockResolvedValue(null);
    expect((await put({ archived: true })).status).toBe(401);
    expect(mocks.setAgentSessionArchived).not.toHaveBeenCalled();
  });
});
