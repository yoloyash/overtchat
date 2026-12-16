import Database from "better-sqlite3";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  createContextCheckpoint,
  restoreContextCheckpoint,
} from "../chat/context-checkpoint";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("server-only", () => ({}));

const databasePath = path.join(
  os.tmpdir(),
  `overtchat-chat-turns-${process.pid}-${Date.now()}.db`,
);
process.env.DATABASE_URL = databasePath;

const raw = new Database(databasePath);
raw.pragma("foreign_keys = ON");
raw.exec(`
  CREATE TABLE user (
    id TEXT PRIMARY KEY NOT NULL
  );
  CREATE TABLE voice_sessions (chat_id TEXT PRIMARY KEY, id TEXT NOT NULL, user_id TEXT NOT NULL, auth_session_id TEXT NOT NULL, expires_at INTEGER NOT NULL);
  CREATE TABLE chats (
    model_config_id TEXT,
    model_selection_mode TEXT NOT NULL DEFAULT 'manual',
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL,
    project_id TEXT,
    title TEXT,
    pinned INTEGER NOT NULL DEFAULT 0,
    scheduled_task_name TEXT,
    mcp_server_ids TEXT,
    last_reply_at INTEGER,
    last_seen_at INTEGER,
    kind TEXT DEFAULT 'text' NOT NULL,
    active_stream_id TEXT,
    created_at INTEGER NOT NULL DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)),
    updated_at INTEGER NOT NULL DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)),
    FOREIGN KEY (user_id) REFERENCES user(id) ON DELETE CASCADE
  );
  CREATE TABLE chat_generations (
    id TEXT PRIMARY KEY NOT NULL,
    chat_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    client_request_id TEXT NOT NULL,
    request_fingerprint TEXT NOT NULL,
    status TEXT DEFAULT 'running' NOT NULL,
    error TEXT,
    response_message_id TEXT,
    started_at INTEGER NOT NULL DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)),
    completed_at INTEGER,
    FOREIGN KEY (chat_id) REFERENCES chats(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES user(id) ON DELETE CASCADE
  );
  CREATE UNIQUE INDEX chat_generations_userId_clientRequestId_idx
    ON chat_generations (user_id, client_request_id);
  CREATE TABLE messages (
    id TEXT PRIMARY KEY NOT NULL,
    chat_id TEXT NOT NULL,
    role TEXT NOT NULL,
    parts TEXT NOT NULL,
    metadata TEXT,
    created_at INTEGER NOT NULL DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)),
    FOREIGN KEY (chat_id) REFERENCES chats(id) ON DELETE CASCADE
  );
  CREATE TABLE generation_usage (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL,
    chat_id TEXT,
    message_id TEXT,
    context TEXT NOT NULL DEFAULT 'chat',
    occurred_at INTEGER NOT NULL,
    provider_id TEXT NOT NULL,
    model TEXT NOT NULL,
    input_tokens INTEGER,
    uncached_input_tokens INTEGER,
    output_tokens INTEGER,
    cache_read_tokens INTEGER,
    cache_write_tokens INTEGER,
    total_tokens INTEGER,
    cost_source TEXT,
    input_cost_nano_usd INTEGER,
    output_cost_nano_usd INTEGER,
    cache_read_cost_nano_usd INTEGER,
    cache_write_cost_nano_usd INTEGER,
    total_cost_nano_usd INTEGER,
    finish_reason TEXT,
    FOREIGN KEY (user_id) REFERENCES user(id) ON DELETE CASCADE,
    FOREIGN KEY (chat_id) REFERENCES chats(id) ON DELETE SET NULL,
    FOREIGN KEY (message_id) REFERENCES messages(id) ON DELETE SET NULL
  );
  CREATE VIRTUAL TABLE messages_fts USING fts5(
    content,
    message_id UNINDEXED,
    chat_id UNINDEXED,
    user_id UNINDEXED
  );
  CREATE TRIGGER messages_fts_ad AFTER DELETE ON messages BEGIN
    DELETE FROM messages_fts WHERE message_id = old.id;
  END;
`);

let chatTurns: typeof import("./chatTurns");
let chatDb: typeof import("./chats");

beforeAll(async () => {
  chatTurns = await import("./chatTurns");
  chatDb = await import("./chats");
});

beforeEach(() => {
  raw.exec(`
    DELETE FROM voice_sessions;
    DELETE FROM generation_usage;
    DELETE FROM chat_generations;
    DELETE FROM messages;
    DELETE FROM messages_fts;
    DELETE FROM chats;
    DELETE FROM user;
    INSERT INTO user (id) VALUES ('user');
  `);
});

afterAll(() => {
  raw.close();
  fs.rmSync(databasePath, { force: true });
});

function seedChat() {
  raw
    .prepare(
      `INSERT INTO chats (id, user_id, project_id, title, active_stream_id)
     VALUES ('chat', 'user', NULL, NULL, NULL)`,
    )
    .run();
  const insertMessage = raw.prepare(
    `INSERT INTO messages (id, chat_id, role, parts, created_at)
     VALUES (?, 'chat', ?, ?, ?)`,
  );
  insertMessage.run(
    "before",
    "user",
    JSON.stringify([{ type: "text", text: "Before" }]),
    1_000,
  );
  insertMessage.run(
    "edit",
    "user",
    JSON.stringify([{ type: "text", text: "Original" }]),
    2_000,
  );
  insertMessage.run(
    "assistant",
    "assistant",
    JSON.stringify([{ type: "text", text: "Old answer" }]),
    2_000,
  );
}

function messageIds(): string[] {
  return raw
    .prepare("SELECT id FROM messages WHERE chat_id = 'chat' ORDER BY rowid")
    .all()
    .map((row) => (row as { id: string }).id);
}

describe("transactional chat turns", () => {
  it("fences old voice sessions and competing text writes inside the transaction", () => {
    seedChat();
    raw.prepare("INSERT INTO voice_sessions VALUES ('chat', 'voice-session', 'user', 'login', ?)").run(Date.now() + 60000);
    const input = { chatId: "chat", userId: "user", projectId: null, streamId: "stream",
      clientRequestId: "request", requestFingerprint: "fingerprint", staleStreamId: null,
      userMessage: { id: "spoken", parts: [{ type: "text" as const, text: "Hello" }], metadata: { responseStyle: "voice-v1" } },
    };
    expect(chatTurns.commitChatTurn(input)).toBe("stream-active");
    expect(chatTurns.commitChatTurn({ ...input, voiceSessionId: "old-session" })).toBe("stream-active");
    expect(messageIds()).not.toContain("spoken");
    expect(chatTurns.commitChatTurn({ ...input, voiceSessionId: "voice-session" })).toBe("committed");
    expect(JSON.parse((raw.prepare("SELECT metadata FROM messages WHERE id='spoken'").get() as { metadata: string }).metadata)).toEqual({ responseStyle: "voice-v1" });
    chatTurns.completeChatStream({ chatId: "chat", streamId: "stream", status: "aborted" });
    raw.prepare("DELETE FROM voice_sessions").run();
    const next = { ...input, clientRequestId: "next", streamId: "next", userMessage: { id: "typed", parts: [{ type: "text" as const, text: "Again" }] } };
    expect(chatTurns.commitChatTurn({ ...next, voiceSessionId: "voice-session" })).toBe("stream-active");
    expect(chatTurns.commitChatTurn(next)).toBe("committed");
  });

  it("claims continuation without deleting output and updates its row, search index, and usage", async () => {
    seedChat();
    const original = (await chatDb.getMessages("chat")).at(-1)!;
    const input = { chatId: "chat", userId: "user", projectId: null, streamId: "continuation",
      clientRequestId: "continue-request", requestFingerprint: "continue-fingerprint", staleStreamId: null,
      continueMessage: original,
    };
    expect(chatTurns.commitChatTurn(input)).toBe("committed");
    expect((await chatDb.getMessages("chat")).at(-1)).toEqual(original);
    expect(chatTurns.commitChatTurn(input)).toBe("duplicate");
    const parts = [{ type: "text" as const, text: "Old answer continued" }];
    expect(chatTurns.completeChatStream({ chatId: "chat", streamId: "continuation",
      assistantMessage: { id: original.id, parts }, usage: {
        occurredAt: new Date(), providerId: "vllm", model: "fixture", inputTokens: 10, outputTokens: 2,
      },
    })).toBe(true);
    expect(messageIds()).toEqual(["before", "edit", "assistant"]);
    const saved = (await chatDb.getMessages("chat")).at(-1)!;
    expect(saved.parts).toEqual(parts);
    expect(raw.prepare("SELECT created_at FROM messages WHERE id = 'assistant'").get()).toEqual({ created_at: 2000 });
    expect(raw.prepare("SELECT content FROM messages_fts WHERE message_id = 'assistant'").all())
      .toEqual([{ content: "Old answer continued" }]);
    expect(raw.prepare("SELECT COUNT(*) AS count FROM generation_usage").get()).toEqual({ count: 1 });
    expect(chatTurns.completeChatStream({ chatId: "chat", streamId: "continuation",
      assistantMessage: { id: original.id, parts },
    })).toBe(false);
    expect(chatTurns.commitChatTurn({ ...input, clientRequestId: "stale", streamId: "stale" })).toBe("history-conflict");
    expect(chatTurns.commitChatTurn({ ...input, continueMessage: saved, streamId: "failed", clientRequestId: "failed" })).toBe("committed");
    expect(chatTurns.failChatStream({ chatId: "chat", streamId: "failed", error: "provider error" })).toBe(true);
    expect((await chatDb.getMessages("chat")).at(-1)).toEqual(saved);
  });
  it("titles a chat it creates when given a title, and leaves an existing title alone", async () => {
    const input = {
      chatId: "chat", userId: "user", projectId: null,
      streamId: "stream", clientRequestId: "request", requestFingerprint: "fingerprint",
      staleStreamId: null, title: "Morning news",
    };
    expect(chatTurns.commitChatTurn(input)).toBe("committed");
    expect((await chatDb.getChat("chat", "user"))?.title).toBe("Morning news");
    expect((await chatDb.getChat("chat", "user"))?.scheduledTaskName).toBeNull();
    expect(chatTurns.commitChatTurn({ ...input, streamId: "next", clientRequestId: "next", staleStreamId: "stream", title: "Other" })).toBe("committed");
    expect((await chatDb.getChat("chat", "user"))?.title).toBe("Morning news");
  });

  it("marks a chat a scheduled run creates with the task's name, for good", async () => {
    const turn = {
      chatId: "chat", userId: "user", projectId: null,
      streamId: "stream", clientRequestId: "request", requestFingerprint: "fingerprint",
      staleStreamId: null,
    };
    expect(chatTurns.commitChatTurn({ ...turn, title: "Morning news", scheduledTaskName: "Morning news" })).toBe("committed");
    expect((await chatDb.getChat("chat", "user"))?.scheduledTaskName).toBe("Morning news");
    // The owner's reply in the same chat is an ordinary turn and changes nothing.
    expect(chatTurns.commitChatTurn({ ...turn, streamId: "next", clientRequestId: "next", staleStreamId: "stream" })).toBe("committed");
    expect((await chatDb.getChat("chat", "user"))?.scheduledTaskName).toBe("Morning news");
  });

  it("keeps the MCP servers chosen for a chat until a turn chooses again", async () => {
    const turn = {
      chatId: "chat", userId: "user", projectId: null,
      streamId: "stream", clientRequestId: "request", requestFingerprint: "fingerprint",
      staleStreamId: null,
    };
    const chosen = async () => (await chatDb.getChat("chat", "user"))?.mcpServerIds;
    expect(chatTurns.commitChatTurn(turn)).toBe("committed");
    expect(await chosen()).toBeNull();
    expect(chatTurns.commitChatTurn({ ...turn, streamId: "second", clientRequestId: "second", staleStreamId: "stream", mcpServerIds: ["home"] })).toBe("committed");
    expect(await chosen()).toEqual(["home"]);
    // A client without the picker says nothing, and the chat keeps its servers.
    expect(chatTurns.commitChatTurn({ ...turn, streamId: "third", clientRequestId: "third", staleStreamId: "second" })).toBe("committed");
    expect(await chosen()).toEqual(["home"]);
    // Turning every server off is a choice too.
    expect(chatTurns.commitChatTurn({ ...turn, streamId: "fourth", clientRequestId: "fourth", staleStreamId: "third", mcpServerIds: [] })).toBe("committed");
    expect(await chosen()).toEqual([]);
  });

  it("records the model only when the turn is committed and leaves it unchanged on rejected turns", async () => {
    const input = {
      chatId: "chat", userId: "user", projectId: null,
      streamId: "stream", clientRequestId: "request", requestFingerprint: "fingerprint",
      staleStreamId: null, modelConfigId: "first-model",
    };
    expect(chatTurns.commitChatTurn(input)).toBe("committed");
    expect((await chatDb.getChat("chat", "user"))?.modelConfigId).toBe("first-model");
    expect(chatTurns.commitChatTurn({ ...input, userId: "other", clientRequestId: "other" })).toBe("not-found");
    expect(chatTurns.commitChatTurn({ ...input, clientRequestId: "next", modelConfigId: "other-model" })).toBe("stream-active");
    expect((await chatDb.getChat("chat", "user"))?.modelConfigId).toBe("first-model");
    expect(chatTurns.commitChatTurn({ ...input, streamId: "next", clientRequestId: "next", staleStreamId: "stream", modelConfigId: "other-model" })).toBe("committed");
    expect((await chatDb.getChat("chat", "user"))?.modelConfigId).toBe("other-model");
  });

  it("persists checkpoints with the owned response and invalidates them when editing covered history", async () => {
    seedChat();
    const original = await chatDb.getMessages("chat");
    const checkpoint = createContextCheckpoint(
      original,
      "edit",
      "Remember Before",
    );
    expect(
      chatTurns.commitChatTurn({
        chatId: "chat",
        userId: "user",
        projectId: null,
        streamId: "compact-stream",
        clientRequestId: "compact-request",
        requestFingerprint: "compact-fingerprint",
        staleStreamId: null,
        userMessage: {
          id: "new-question",
          parts: [{ type: "text", text: "Continue" }],
        },
      }),
    ).toBe("committed");
    expect(
      chatTurns.completeChatStream({
        chatId: "chat",
        streamId: "wrong-stream",
        assistantMessage: {
          id: "wrong-answer",
          parts: [],
          metadata: { contextCheckpoint: checkpoint },
        },
      }),
    ).toBe(false);
    expect(
      chatTurns.completeChatStream({
        chatId: "chat",
        streamId: "compact-stream",
        assistantMessage: {
          id: "compact-answer",
          parts: [{ type: "text", text: "Answer" }],
          metadata: { contextCheckpoint: checkpoint },
        },
      }),
    ).toBe(true);
    const saved = await chatDb.getMessages("chat");
    expect(saved.slice(0, original.length)).toEqual(original);
    expect(restoreContextCheckpoint(saved).checkpoint).toEqual(checkpoint);
    expect(
      chatTurns.commitChatTurn({
        chatId: "chat",
        userId: "user",
        projectId: null,
        streamId: "edit-stream",
        clientRequestId: "edit-request",
        requestFingerprint: "edit-fingerprint",
        staleStreamId: null,
        truncateFromMessageId: "before",
        userMessage: {
          id: "before",
          parts: [{ type: "text", text: "Changed" }],
        },
      }),
    ).toBe("committed");
    expect(
      restoreContextCheckpoint(await chatDb.getMessages("chat")).checkpoint,
    ).toBeUndefined();
    expect(messageIds()).toEqual(["before"]);
  });

  it("lists only generations that still own a running chat stream", async () => {
    seedChat();
    expect(
      chatTurns.commitChatTurn({
        chatId: "chat",
        userId: "user",
        projectId: null,
        streamId: "stream-one",
        clientRequestId: "request-one",
        requestFingerprint: "fingerprint-one",
        staleStreamId: null,
        userMessage: {
          id: "user-message",
          parts: [{ type: "text", text: "Hello" }],
        },
      }),
    ).toBe("committed");

    await expect(chatDb.listActiveChatIds("user")).resolves.toEqual(["chat"]);

    expect(
      chatTurns.completeChatStream({
        chatId: "chat",
        streamId: "stream-one",
        status: "error",
        error: "Generation failed",
      }),
    ).toBe(true);
    await expect(chatDb.listActiveChatIds("user")).resolves.toEqual([]);
  });

  it("returns the original generation for an exact duplicate submission", () => {
    expect(
      chatTurns.commitChatTurn({
        chatId: "chat",
        userId: "user",
        projectId: null,
        streamId: "stream-one",
        clientRequestId: "request-one",
        requestFingerprint: "fingerprint-one",
        staleStreamId: null,
        userMessage: {
          id: "user-message",
          parts: [{ type: "text", text: "Hello" }],
        },
      }),
    ).toBe("committed");

    expect(
      chatTurns.commitChatTurn({
        chatId: "chat",
        userId: "user",
        projectId: null,
        streamId: "stream-two",
        clientRequestId: "request-one",
        requestFingerprint: "fingerprint-one",
        staleStreamId: null,
        userMessage: {
          id: "user-message-two",
          parts: [{ type: "text", text: "Duplicate" }],
        },
      }),
    ).toBe("duplicate");

    expect(messageIds()).toEqual(["user-message"]);
    expect(
      raw
        .prepare("SELECT id FROM chat_generations ORDER BY started_at")
        .all(),
    ).toEqual([{ id: "stream-one" }]);
    expect(
      raw
        .prepare("SELECT active_stream_id AS id FROM chats WHERE id = 'chat'")
        .get(),
    ).toEqual({ id: "stream-one" });
  });

  it("rejects reuse of a receipt for a different intent", () => {
    expect(
      chatTurns.commitChatTurn({
        chatId: "chat",
        userId: "user",
        projectId: null,
        streamId: "stream-one",
        clientRequestId: "request-one",
        requestFingerprint: "fingerprint-one",
        staleStreamId: null,
      }),
    ).toBe("committed");

    expect(
      chatTurns.commitChatTurn({
        chatId: "chat",
        userId: "user",
        projectId: null,
        streamId: "stream-two",
        clientRequestId: "request-one",
        requestFingerprint: "different-intent",
        staleStreamId: null,
      }),
    ).toBe("idempotency-conflict");
  });

  it("rolls back branch deletion when replacement insertion fails", () => {
    seedChat();

    expect(() =>
      chatTurns.commitChatTurn({
        chatId: "chat",
        userId: "user",
        projectId: null,
        streamId: "stream",
        clientRequestId: "request-stream",
        requestFingerprint: "fingerprint-stream",
        staleStreamId: null,
        truncateFromMessageId: "edit",
        userMessage: {
          id: "before",
          parts: [{ type: "text", text: "Duplicate id" }],
        },
      }),
    ).toThrow();

    expect(messageIds()).toEqual(["before", "edit", "assistant"]);
    expect(
      raw
        .prepare("SELECT active_stream_id AS id FROM chats WHERE id = 'chat'")
        .get(),
    ).toEqual({ id: null });
  });

  it("atomically replaces an edited branch and claims the stream", () => {
    seedChat();

    expect(
      chatTurns.commitChatTurn({
        chatId: "chat",
        userId: "user",
        projectId: null,
        streamId: "stream",
        clientRequestId: "request-stream",
        requestFingerprint: "fingerprint-stream",
        staleStreamId: null,
        truncateFromMessageId: "edit",
        userMessage: {
          id: "edit",
          parts: [{ type: "text", text: "Edited" }],
        },
      }),
    ).toBe("committed");

    expect(messageIds()).toEqual(["before", "edit"]);
    expect(
      raw
        .prepare("SELECT active_stream_id AS id FROM chats WHERE id = 'chat'")
        .get(),
    ).toEqual({ id: "stream" });
    expect(
      raw.prepare("SELECT parts FROM messages WHERE id = 'edit'").get(),
    ).toEqual({ parts: JSON.stringify([{ type: "text", text: "Edited" }]) });
  });

  it("prevents a concurrent claim and completes the owning stream", () => {
    expect(
      chatTurns.commitChatTurn({
        chatId: "chat",
        userId: "user",
        projectId: null,
        streamId: "stream-one",
        clientRequestId: "request-stream-one",
        requestFingerprint: "fingerprint-stream-one",
        staleStreamId: null,
        userMessage: {
          id: "user-message",
          parts: [{ type: "text", text: "Hello" }],
        },
      }),
    ).toBe("committed");

    expect(
      chatTurns.commitChatTurn({
        chatId: "chat",
        userId: "user",
        projectId: null,
        streamId: "stream-two",
        clientRequestId: "request-stream-two",
        requestFingerprint: "fingerprint-stream-two",
        staleStreamId: null,
        userMessage: {
          id: "second-user-message",
          parts: [{ type: "text", text: "Again" }],
        },
      }),
    ).toBe("stream-active");

    expect(
      chatTurns.completeChatStream({
        chatId: "chat",
        streamId: "stream-one",
        assistantMessage: {
          id: "assistant-message",
          parts: [{ type: "text", text: "Hi" }],
          metadata: {
            stats: {
              contextTokens: 4_096,
              responseTokens: 128,
            },
          },
        },
        usage: {
          occurredAt: new Date("2026-07-30T12:00:00.000Z"),
          providerId: "anthropic",
          model: "claude-sonnet-4-5",
          inputTokens: 4_096,
          uncachedInputTokens: 1_024,
          outputTokens: 128,
          cacheReadTokens: 3_072,
          cacheWriteTokens: 0,
          totalTokens: 4_224,
          costSource: "models.dev",
          inputCostNanoUsd: 3_072_000,
          outputCostNanoUsd: 1_920_000,
          cacheReadCostNanoUsd: 921_600,
          cacheWriteCostNanoUsd: 0,
          totalCostNanoUsd: 5_913_600,
          finishReason: "stop",
        },
      }),
    ).toBe(true);
    expect(
      raw
        .prepare("SELECT active_stream_id AS id FROM chats WHERE id = 'chat'")
        .get(),
    ).toEqual({ id: null });
    expect(messageIds()).toEqual(["user-message", "assistant-message"]);
    expect(
      raw
        .prepare(
          `SELECT status, response_message_id AS responseMessageId,
                  completed_at AS completedAt
           FROM chat_generations WHERE id = 'stream-one'`,
        )
        .get(),
    ).toEqual({
      status: "complete",
      responseMessageId: "assistant-message",
      completedAt: expect.any(Number),
    });
    expect(
      raw.prepare("SELECT message_id FROM messages_fts ORDER BY rowid").all(),
    ).toEqual([
      { message_id: "user-message" },
      { message_id: "assistant-message" },
    ]);
    expect(
      raw.prepare("SELECT metadata FROM messages WHERE id = ?").get(
        "assistant-message",
      ),
    ).toEqual({
      metadata: JSON.stringify({
        stats: {
          contextTokens: 4_096,
          responseTokens: 128,
        },
      }),
    });
    expect(
      raw
        .prepare(
          `SELECT
             id,
             user_id AS userId,
             chat_id AS chatId,
             message_id AS messageId,
             occurred_at AS occurredAt,
             provider_id AS providerId,
             model,
             input_tokens AS inputTokens,
             uncached_input_tokens AS uncachedInputTokens,
             output_tokens AS outputTokens,
             cache_read_tokens AS cacheReadTokens,
             cache_write_tokens AS cacheWriteTokens,
             total_tokens AS totalTokens,
             cost_source AS costSource,
             input_cost_nano_usd AS inputCostNanoUsd,
             output_cost_nano_usd AS outputCostNanoUsd,
             cache_read_cost_nano_usd AS cacheReadCostNanoUsd,
             cache_write_cost_nano_usd AS cacheWriteCostNanoUsd,
             total_cost_nano_usd AS totalCostNanoUsd,
             finish_reason AS finishReason
           FROM generation_usage`,
        )
        .get(),
    ).toEqual({
      id: "stream-one",
      userId: "user",
      chatId: "chat",
      messageId: "assistant-message",
      occurredAt: new Date("2026-07-30T12:00:00.000Z").getTime(),
      providerId: "anthropic",
      model: "claude-sonnet-4-5",
      inputTokens: 4_096,
      uncachedInputTokens: 1_024,
      outputTokens: 128,
      cacheReadTokens: 3_072,
      cacheWriteTokens: 0,
      totalTokens: 4_224,
      costSource: "models.dev",
      inputCostNanoUsd: 3_072_000,
      outputCostNanoUsd: 1_920_000,
      cacheReadCostNanoUsd: 921_600,
      cacheWriteCostNanoUsd: 0,
      totalCostNanoUsd: 5_913_600,
      finishReason: "stop",
    });
  });

  it("records image charges against the image model when the chat model fails", () => {
    expect(
      chatTurns.commitChatTurn({
        chatId: "chat",
        userId: "user",
        projectId: null,
        streamId: "image-stream",
        clientRequestId: "request-image-stream",
        requestFingerprint: "fingerprint-image-stream",
        staleStreamId: null,
        userMessage: {
          id: "user-message",
          parts: [{ type: "text", text: "Draw two kites" }],
        },
      }),
    ).toBe("committed");
    const image = {
      occurredAt: new Date("2026-10-27T12:00:00.000Z"),
      providerId: "google" as const,
      model: "gemini-3.1-flash-image",
    };
    expect(
      chatTurns.completeChatStream({
        chatId: "chat",
        streamId: "image-stream",
        status: "error",
        error: "Provider stream failed.",
        assistantMessage: {
          id: "assistant-message",
          parts: [{ type: "text", text: "Kites" }],
        },
        imageUsage: [
          {
            ...image,
            toolCallId: "first",
            inputTokens: 10,
            outputTokens: 1_290,
            totalTokens: 1_300,
            costSource: "models.dev",
            inputCostNanoUsd: 5_000,
            outputCostNanoUsd: 77_400_000,
            cacheReadCostNanoUsd: 0,
            cacheWriteCostNanoUsd: 0,
            totalCostNanoUsd: 77_405_000,
          },
          { ...image, toolCallId: "second" },
        ],
      }),
    ).toBe(true);
    expect(
      raw
        .prepare(
          `SELECT id, context, message_id AS messageId, provider_id AS providerId,
                  model, output_tokens AS outputTokens,
                  total_cost_nano_usd AS totalCostNanoUsd
           FROM generation_usage ORDER BY id`,
        )
        .all(),
    ).toEqual([
      {
        id: "image-stream:first",
        context: "image",
        messageId: "assistant-message",
        providerId: "google",
        model: "gemini-3.1-flash-image",
        outputTokens: 1_290,
        totalCostNanoUsd: 77_405_000,
      },
      {
        id: "image-stream:second",
        context: "image",
        messageId: "assistant-message",
        providerId: "google",
        model: "gemini-3.1-flash-image",
        outputTokens: null,
        totalCostNanoUsd: null,
      },
    ]);
  });

  it("keeps assistant persistence when usage insertion fails", () => {
    expect(
      chatTurns.commitChatTurn({
        chatId: "chat",
        userId: "user",
        projectId: null,
        streamId: "stream",
        clientRequestId: "request-stream",
        requestFingerprint: "fingerprint-stream",
        staleStreamId: null,
        userMessage: {
          id: "user-message",
          parts: [{ type: "text", text: "Hello" }],
        },
      }),
    ).toBe("committed");
    raw
      .prepare(
        `INSERT INTO generation_usage (
          id, user_id, chat_id, occurred_at, provider_id, model
        ) VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run("stream", "user", "chat", 1_000, "custom", "old-model");

    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(
      chatTurns.completeChatStream({
        chatId: "chat",
        streamId: "stream",
        assistantMessage: {
          id: "assistant-message",
          parts: [{ type: "text", text: "Hi" }],
        },
        usage: {
          occurredAt: new Date(2_000),
          providerId: "custom",
          model: "new-model",
          totalTokens: 10,
        },
      }),
    ).toBe(true);

    expect(messageIds()).toEqual(["user-message", "assistant-message"]);
    expect(
      raw
        .prepare("SELECT active_stream_id AS id FROM chats WHERE id = 'chat'")
        .get(),
    ).toEqual({ id: null });
    expect(
      raw.prepare("SELECT message_id FROM messages_fts ORDER BY rowid").all(),
    ).toEqual([
      { message_id: "user-message" },
      { message_id: "assistant-message" },
    ]);
    expect(
      raw
        .prepare(
          "SELECT model, message_id AS messageId FROM generation_usage WHERE id = ?",
        )
        .get("stream"),
    ).toEqual({ model: "old-model", messageId: null });
    expect(consoleSpy).toHaveBeenCalledWith(
      "[generation-usage]",
      expect.any(Error),
    );
    consoleSpy.mockRestore();
  });

  it("keeps usage when its message branch and chat are deleted", async () => {
    seedChat();
    raw
      .prepare(
        `INSERT INTO generation_usage (
          id, user_id, chat_id, message_id, occurred_at, provider_id, model,
          total_tokens
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        "old-stream",
        "user",
        "chat",
        "assistant",
        1_000,
        "custom",
        "model",
        50,
      );

    expect(
      chatTurns.commitChatTurn({
        chatId: "chat",
        userId: "user",
        projectId: null,
        streamId: "new-stream",
        clientRequestId: "request-new-stream",
        requestFingerprint: "fingerprint-new-stream",
        staleStreamId: null,
        truncateFromMessageId: "edit",
        userMessage: {
          id: "edit",
          parts: [{ type: "text", text: "Edited" }],
        },
      }),
    ).toBe("committed");
    expect(
      raw
        .prepare(
          "SELECT chat_id AS chatId, message_id AS messageId FROM generation_usage",
        )
        .get(),
    ).toEqual({ chatId: "chat", messageId: null });

    await chatDb.deleteChat("chat", "user");
    expect(
      raw
        .prepare(
          "SELECT chat_id AS chatId, message_id AS messageId FROM generation_usage",
        )
        .get(),
    ).toEqual({ chatId: null, messageId: null });
  });

  it("removes usage when the owning account is deleted", () => {
    seedChat();
    raw
      .prepare(
        `INSERT INTO generation_usage (
          id, user_id, chat_id, occurred_at, provider_id, model
        ) VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run("stream", "user", "chat", 1_000, "custom", "model");

    raw.prepare("DELETE FROM user WHERE id = ?").run("user");

    expect(
      raw.prepare("SELECT COUNT(*) AS count FROM generation_usage").get(),
    ).toEqual({ count: 0 });
  });

  it("reads persisted metadata through both message loaders", async () => {
    seedChat();
    raw
      .prepare("UPDATE messages SET metadata = ? WHERE id = ?")
      .run(
        JSON.stringify({ stats: { contextTokens: 2_048 } }),
        "assistant",
      );

    await expect(
      chatTurns.getChatMessage("chat", "assistant"),
    ).resolves.toEqual({
      id: "assistant",
      role: "assistant",
      parts: [{ type: "text", text: "Old answer" }],
      metadata: { stats: { contextTokens: 2_048 } },
    });
    await expect(chatDb.getMessages("chat")).resolves.toEqual([
      {
        id: "before",
        role: "user",
        parts: [{ type: "text", text: "Before" }],
      },
      {
        id: "edit",
        role: "user",
        parts: [{ type: "text", text: "Original" }],
      },
      {
        id: "assistant",
        role: "assistant",
        parts: [{ type: "text", text: "Old answer" }],
        metadata: { stats: { contextTokens: 2_048 } },
      },
    ]);
  });

  it("keyset-paginates messages from the newest page in transcript order", async () => {
    seedChat();

    const newest = await chatDb.getMessagesPage("chat", { limit: 2 });
    expect(newest.messages.map(({ id }) => id)).toEqual([
      "edit",
      "assistant",
    ]);
    expect(newest.messages[1].parts).toEqual([
      { type: "text", text: "Old answer" },
    ]);
    expect(newest.messageTimes).toEqual({ edit: 2_000, assistant: 2_000 });
    expect(newest.nextCursor).toMatch(/^\d+$/);

    const oldest = await chatDb.getMessagesPage("chat", {
      limit: 2,
      cursor: newest.nextCursor!,
    });
    expect(oldest.messages.map(({ id }) => id)).toEqual(["before"]);
    expect(oldest.messageTimes).toEqual({ before: 1_000 });
    expect(oldest.nextCursor).toBeNull();
  });

  it("rejects malformed message cursors", async () => {
    seedChat();

    await expect(
      chatDb.getMessagesPage("chat", { cursor: "not-a-rowid" }),
    ).rejects.toThrow("Invalid message cursor");
  });
});

describe("unread replies", () => {
  function startTurn(streamId: string) {
    expect(
      chatTurns.commitChatTurn({
        chatId: "chat",
        userId: "user",
        projectId: null,
        streamId,
        clientRequestId: `request-${streamId}`,
        requestFingerprint: `fingerprint-${streamId}`,
        staleStreamId: null,
        userMessage: {
          id: `user-${streamId}`,
          parts: [{ type: "text", text: "Hello" }],
        },
      }),
    ).toBe("committed");
  }
  const reply = (streamId: string) => ({
    id: `assistant-${streamId}`,
    parts: [{ type: "text" as const, text: "Hi" }],
  });
  const unread = async () =>
    chatDb.chatIsUnread((await chatDb.getChat("chat", "user"))!);

  it("marks a chat unread when a reply ends, until its owner sees it", async () => {
    seedChat();
    // A chat from before the marker has nothing new in it.
    expect(await unread()).toBe(false);

    startTurn("one");
    expect(await unread()).toBe(false);
    chatTurns.completeChatStream({
      chatId: "chat",
      streamId: "one",
      assistantMessage: reply("one"),
    });
    expect(await unread()).toBe(true);

    const before = (await chatDb.getChat("chat", "user"))!.updatedAt;
    expect(chatDb.markChatSeen("chat", "other-user")).toBe(false);
    expect(await unread()).toBe(true);
    expect(chatDb.markChatSeen("chat", "user", new Date(Date.now() + 1_000))).toBe(true);
    expect(await unread()).toBe(false);
    // Reading a chat leaves it where it was in the list.
    expect((await chatDb.getChat("chat", "user"))!.updatedAt).toEqual(before);
  });

  it("counts a failed reply as news and a reply stopped by hand as seen", async () => {
    seedChat();
    startTurn("stopped");
    chatTurns.completeChatStream({
      chatId: "chat",
      streamId: "stopped",
      assistantMessage: reply("stopped"),
      status: "aborted",
    });
    expect(await unread()).toBe(false);

    startTurn("failed");
    chatTurns.failChatStream({
      chatId: "chat",
      streamId: "failed",
      error: "Provider stream failed.",
    });
    expect(await unread()).toBe(true);
  });
});
