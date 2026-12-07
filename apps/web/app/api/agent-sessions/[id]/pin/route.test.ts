import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  getOwnedAgentSession: vi.fn(),
  setAgentSessionPin: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/server", () => ({
  auth: { api: { getSession: mocks.getSession } },
}));
vi.mock("@/lib/db/agentConnections", () => ({
  getOwnedAgentSession: mocks.getOwnedAgentSession,
  setAgentSessionPin: mocks.setAgentSessionPin,
}));

import { PUT } from "./route";

function put(body: unknown) {
  return PUT(
    new Request("http://localhost/api/agent-sessions/session/pin", {
      method: "PUT",
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: "session" }) },
  );
}

describe("agent session pin", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getSession.mockResolvedValue({
      user: { id: "owner", role: "admin" },
    });
    mocks.getOwnedAgentSession.mockResolvedValue({ agentSession: { id: "session" } });
  });

  it("pins, moves and unpins the owner's session", async () => {
    expect((await put({ pinned: true })).status).toBe(204);
    expect(mocks.getOwnedAgentSession).toHaveBeenCalledWith("session", "owner");
    expect(mocks.setAgentSessionPin).toHaveBeenLastCalledWith("owner", "session", {
      pinned: true,
    });

    expect((await put({ pinned: true, before: "other" })).status).toBe(204);
    expect(mocks.setAgentSessionPin).toHaveBeenLastCalledWith("owner", "session", {
      pinned: true,
      before: "other",
    });

    expect((await put({ pinned: true, before: null })).status).toBe(204);
    expect(mocks.setAgentSessionPin).toHaveBeenLastCalledWith("owner", "session", {
      pinned: true,
      before: null,
    });

    expect((await put({ pinned: false })).status).toBe(204);
    expect(mocks.setAgentSessionPin).toHaveBeenLastCalledWith("owner", "session", {
      pinned: false,
    });
  });

  it("requires an archived session to be restored before it can be pinned", async () => {
    mocks.getOwnedAgentSession.mockResolvedValue({ agentSession: { archivedAt: new Date() } });
    expect((await put({ pinned: true })).status).toBe(409);
    expect(mocks.setAgentSessionPin).not.toHaveBeenCalled();
  });

  it("rejects invalid bodies, other users' sessions and non-admins", async () => {
    expect((await put({ pinned: "yes" })).status).toBe(400);
    expect((await put({ pinned: false, before: "other" })).status).toBe(400);
    expect((await put({ pinned: true, before: "" })).status).toBe(400);
    expect((await put({ pinned: true, order: 2 })).status).toBe(400);

    mocks.getOwnedAgentSession.mockResolvedValue(null);
    expect((await put({ pinned: true })).status).toBe(404);

    mocks.getSession.mockResolvedValue({ user: { id: "member", role: "user" } });
    expect((await put({ pinned: true })).status).toBe(403);

    mocks.getSession.mockResolvedValue(null);
    expect((await put({ pinned: true })).status).toBe(401);
    expect(mocks.setAgentSessionPin).not.toHaveBeenCalled();
  });
});
