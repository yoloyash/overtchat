import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  getChat: vi.fn(),
  getChatGeneration: vi.fn(),
  failChatStream: vi.fn(),
  cancelHas: vi.fn(),
  replyStreamResponse: vi.fn(),
}));

vi.mock("@/lib/auth/server", () => ({
  auth: { api: { getSession: mocks.getSession } },
}));
vi.mock("@/lib/db/chats", () => ({ getChat: mocks.getChat }));
vi.mock("@/lib/db/chatTurns", () => ({
  getChatGeneration: mocks.getChatGeneration,
  failChatStream: mocks.failChatStream,
}));
vi.mock("@/lib/streams/cancel-registry", () => ({ has: mocks.cancelHas }));
vi.mock("@/lib/streams/http", () => ({
  replyStreamResponse: mocks.replyStreamResponse,
}));

import { GET } from "./route";

const request = (query = "") =>
  new Request(`http://server.test/api/chat/chat/stream${query}`, {
    headers: { Origin: "exp://mobile" },
  });
const context = { params: Promise.resolve({ id: "chat" }) };
const chat = (activeStreamId: string | null) => ({
  id: "chat",
  userId: "user",
  activeStreamId,
});
const generation = (overrides: Record<string, unknown> = {}) => ({
  id: "reply",
  chatId: "chat",
  userId: "user",
  status: "running",
  ...overrides,
});

describe("reading a reply in progress", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.getSession.mockResolvedValue({ user: { id: "user" } });
    mocks.getChat.mockResolvedValue(chat("reply"));
    mocks.getChatGeneration.mockResolvedValue(generation());
    mocks.cancelHas.mockReturnValue(true);
    mocks.replyStreamResponse.mockImplementation(
      () => new Response("events", { status: 200 }),
    );
  });

  it("requires a session", async () => {
    mocks.getSession.mockResolvedValue(null);

    expect((await GET(request("?stream=reply"), context)).status).toBe(401);
    expect(mocks.replyStreamResponse).not.toHaveBeenCalled();
  });

  it("hides a chat that is not the user's", async () => {
    mocks.getChat.mockResolvedValue(null);

    expect((await GET(request("?stream=reply"), context)).status).toBe(404);
    expect(mocks.getChat).toHaveBeenCalledWith("chat", "user");
    expect(mocks.replyStreamResponse).not.toHaveBeenCalled();
  });

  describe("a named reply", () => {
    it("reads from the start by default", async () => {
      const response = await GET(request("?stream=reply"), context);

      expect(response.status).toBe(200);
      expect(mocks.getChatGeneration).toHaveBeenCalledWith("reply", "user");
      expect(mocks.replyStreamResponse).toHaveBeenCalledExactlyOnceWith(
        "reply",
        0,
      );
    });

    it("reads after the event the client received last", async () => {
      await GET(request("?stream=reply&after=42"), context);

      expect(mocks.replyStreamResponse).toHaveBeenCalledExactlyOnceWith(
        "reply",
        42,
      );
    });

    it.each(["-1", "1.5", "abc", "1e400"])(
      "refuses the event number %s",
      async (after) => {
        const response = await GET(
          request(`?stream=reply&after=${after}`),
          context,
        );

        expect(response.status).toBe(400);
        expect(mocks.replyStreamResponse).not.toHaveBeenCalled();
      },
    );

    it("hides a reply that is not the user's", async () => {
      mocks.getChatGeneration.mockResolvedValue(null);

      expect((await GET(request("?stream=reply"), context)).status).toBe(404);
      expect(mocks.replyStreamResponse).not.toHaveBeenCalled();
    });

    it("hides a reply that belongs to another chat", async () => {
      mocks.getChatGeneration.mockResolvedValue(
        generation({ chatId: "another-chat" }),
      );

      expect((await GET(request("?stream=reply"), context)).status).toBe(404);
      expect(mocks.replyStreamResponse).not.toHaveBeenCalled();
    });

    it("says there is nothing to read once the reply's events are gone", async () => {
      mocks.getChat.mockResolvedValue(chat(null));
      mocks.getChatGeneration.mockResolvedValue(
        generation({ status: "complete" }),
      );
      mocks.cancelHas.mockReturnValue(false);
      mocks.replyStreamResponse.mockReturnValue(null);

      const response = await GET(request("?stream=reply&after=7"), context);

      expect(response.status).toBe(204);
      expect(mocks.failChatStream).not.toHaveBeenCalled();
    });

    it("leaves a newer reply alone when an older one is asked for", async () => {
      mocks.getChat.mockResolvedValue(chat("newer-reply"));
      mocks.getChatGeneration.mockResolvedValue(
        generation({ status: "complete" }),
      );
      mocks.cancelHas.mockReturnValue(false);
      mocks.replyStreamResponse.mockReturnValue(null);

      const response = await GET(request("?stream=reply"), context);

      expect(response.status).toBe(204);
      expect(mocks.failChatStream).not.toHaveBeenCalled();
    });

    it("waits for a reply that is still being set up", async () => {
      mocks.replyStreamResponse.mockReturnValue(null);

      const response = await GET(request("?stream=reply"), context);

      expect(response.status).toBe(204);
      expect(mocks.cancelHas).toHaveBeenCalledWith("reply");
      expect(mocks.failChatStream).not.toHaveBeenCalled();
    });

    it("records a reply whose process is gone as failed", async () => {
      mocks.cancelHas.mockReturnValue(false);
      mocks.replyStreamResponse.mockReturnValue(null);

      const response = await GET(request("?stream=reply"), context);

      expect(response.status).toBe(204);
      expect(mocks.failChatStream).toHaveBeenCalledExactlyOnceWith({
        chatId: "chat",
        streamId: "reply",
        error: "Generation stream was no longer available.",
      });
    });
  });

  describe("the chat's running reply, for clients from before numbered events", () => {
    it("reads it from the start", async () => {
      const response = await GET(request(), context);

      expect(response.status).toBe(200);
      expect(mocks.getChatGeneration).not.toHaveBeenCalled();
      expect(mocks.replyStreamResponse).toHaveBeenCalledExactlyOnceWith(
        "reply",
        0,
      );
    });

    it("ignores an event number without a reply to go with it", async () => {
      await GET(request("?after=9"), context);

      expect(mocks.replyStreamResponse).toHaveBeenCalledExactlyOnceWith(
        "reply",
        0,
      );
    });

    it("says there is nothing to read when no reply is running", async () => {
      mocks.getChat.mockResolvedValue(chat(null));

      const response = await GET(request(), context);

      expect(response.status).toBe(204);
      expect(mocks.replyStreamResponse).not.toHaveBeenCalled();
      expect(mocks.failChatStream).not.toHaveBeenCalled();
    });

    it("records a reply whose process is gone as failed", async () => {
      mocks.cancelHas.mockReturnValue(false);
      mocks.replyStreamResponse.mockReturnValue(null);

      const response = await GET(request(), context);

      expect(response.status).toBe(204);
      expect(mocks.failChatStream).toHaveBeenCalledExactlyOnceWith({
        chatId: "chat",
        streamId: "reply",
        error: "Generation stream was no longer available.",
      });
    });
  });
});
