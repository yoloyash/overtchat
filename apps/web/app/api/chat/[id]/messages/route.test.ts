import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  getChat: vi.fn(),
  getMessagesWithTimes: vi.fn(),
  getMessagesPage: vi.fn(),
  markChatSeen: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/server", () => ({
  auth: { api: { getSession: mocks.getSession } },
}));
vi.mock("@/lib/db/chats", () => ({
  getChat: mocks.getChat,
  getMessagesWithTimes: mocks.getMessagesWithTimes,
  getMessagesPage: mocks.getMessagesPage,
  markChatSeen: mocks.markChatSeen,
  chatIsUnread: (chat: { lastReplyAt?: Date | null; lastSeenAt?: Date | null }) =>
    !!chat.lastReplyAt && (!chat.lastSeenAt || chat.lastSeenAt < chat.lastReplyAt),
}));

import { GET } from "./route";

const context = { params: Promise.resolve({ id: "chat" }) };

describe("chat message history route", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.getSession.mockResolvedValue({ user: { id: "user" } });
    mocks.getChat.mockResolvedValue({
      id: "chat",
      projectId: "project",
      kind: "voice",
    });
    mocks.getMessagesWithTimes.mockResolvedValue({
      messages: [],
      messageTimes: {},
    });
    mocks.getMessagesPage.mockResolvedValue({
      messages: [{ id: "message", role: "user", parts: [] }],
      messageTimes: { message: 1_700_000_000_000 },
      nextCursor: "41",
    });
  });

  it("serves an authenticated cursor page", async () => {
    const request = new Request(
      "http://server.test/api/chat/chat/messages?cursor=42&limit=32",
    );

    const response = await GET(request, context);

    expect(response.status).toBe(200);
    expect(mocks.getMessagesPage).toHaveBeenCalledWith("chat", {
      cursor: "42",
      limit: 32,
    });
    await expect(response.json()).resolves.toEqual({
      messages: [{ id: "message", role: "user", parts: [] }],
      messageTimes: { message: 1_700_000_000_000 },
      nextCursor: "41",
      projectId: "project",
      kind: "voice",
    });
  });

  it("rejects malformed pagination without querying messages", async () => {
    const request = new Request(
      "http://server.test/api/chat/chat/messages?cursor=nope&limit=500",
    );

    const response = await GET(request, context);

    expect(response.status).toBe(400);
    expect(mocks.getMessagesPage).not.toHaveBeenCalled();
    expect(mocks.getMessagesWithTimes).not.toHaveBeenCalled();
  });

  it("retains the unpaginated response for existing mobile clients, with message times", async () => {
    mocks.getMessagesWithTimes.mockResolvedValue({
      messages: [{ id: "message", role: "user", parts: [] }],
      messageTimes: { message: 1_700_000_000_000 },
    });
    const request = new Request(
      "http://server.test/api/chat/chat/messages",
    );

    const response = await GET(request, context);

    expect(response.status).toBe(200);
    expect(mocks.getMessagesWithTimes).toHaveBeenCalledWith("chat");
    expect(mocks.getMessagesPage).not.toHaveBeenCalled();
    await expect(response.json()).resolves.toEqual({
      messages: [{ id: "message", role: "user", parts: [] }],
      messageTimes: { message: 1_700_000_000_000 },
      projectId: "project",
      kind: "voice",
    });
  });

  it("says which scheduled task started a chat, and nothing for other chats", async () => {
    mocks.getChat.mockResolvedValue({
      id: "chat",
      projectId: null,
      kind: "text",
      modelConfigId: null,
      scheduledTaskName: "Morning news",
    });
    const response = await GET(
      new Request("http://server.test/api/chat/chat/messages"),
      context,
    );
    await expect(response.json()).resolves.toMatchObject({
      scheduledTaskName: "Morning news",
    });
  });

  it("takes a read as a look from an app that reports none, and only when there is news", async () => {
    const read = (query: string) =>
      GET(new Request(`http://server.test/api/chat/chat/messages${query}`), context);
    const unread = {
      id: "chat",
      projectId: null,
      kind: "text",
      lastReplyAt: new Date(2_000),
      lastSeenAt: new Date(1_000),
    };

    // Nothing new: reading writes nothing.
    await read("?openui=1");
    expect(mocks.markChatSeen).not.toHaveBeenCalled();

    // An app that reports its own looks is only reading.
    mocks.getChat.mockResolvedValue(unread);
    await read("?openui=1&tracksSeen=1&limit=32");
    await read("?openui=1&tracksSeen=1");
    expect(mocks.markChatSeen).not.toHaveBeenCalled();

    // A request the route refuses was not a read.
    expect((await read("?limit=500")).status).toBe(400);
    expect(mocks.markChatSeen).not.toHaveBeenCalled();

    // Older phone apps read the whole chat; older desktop apps read a page.
    await read("?openui=1");
    await read("?openui=1&limit=32");
    expect(mocks.markChatSeen.mock.calls).toEqual([
      ["chat", "user"],
      ["chat", "user"],
    ]);
  });
});
