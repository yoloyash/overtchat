import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  forkChat: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/server", () => ({
  auth: { api: { getSession: mocks.getSession } },
}));
vi.mock("@/lib/db/chatFork", () => ({
  forkChat: mocks.forkChat,
}));

import { POST } from "./route";

function context(id = "chat") {
  return { params: Promise.resolve({ id }) };
}

function request(body: unknown) {
  return new Request("http://server.test/api/chat/chat/fork", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

describe("chat fork API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getSession.mockResolvedValue({ user: { id: "owner" } });
    mocks.forkChat.mockReturnValue({ id: "fork" });
  });

  it("requires authentication", async () => {
    mocks.getSession.mockResolvedValue(null);

    const response = await POST(request({ messageId: "reply" }), context());

    expect(response.status).toBe(401);
    expect(mocks.forkChat).not.toHaveBeenCalled();
  });

  it("rejects a request that names no message", async () => {
    for (const body of [{}, { messageId: "" }, { messageId: 3 }, "not json"]) {
      const response = await POST(request(body), context());
      expect(response.status).toBe(400);
    }
    expect(mocks.forkChat).not.toHaveBeenCalled();
  });

  it("forks the signed-in user's chat and returns the new one", async () => {
    const response = await POST(request({ messageId: "reply" }), context("source"));

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ id: "fork" });
    expect(mocks.forkChat).toHaveBeenCalledWith({
      chatId: "source",
      userId: "owner",
      messageId: "reply",
    });
  });

  it("answers by what stopped the fork", async () => {
    for (const [result, status] of [
      ["not-found", 404],
      ["message-not-found", 409],
      ["not-a-reply", 400],
    ] as const) {
      mocks.forkChat.mockReturnValue(result);
      const response = await POST(request({ messageId: "reply" }), context());
      expect(response.status).toBe(status);
    }
  });
});
