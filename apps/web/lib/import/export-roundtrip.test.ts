import Database from "better-sqlite3";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const databasePath = path.join(
  os.tmpdir(),
  `overtchat-export-import-${process.pid}-${Date.now()}.db`,
);
process.env.DATABASE_URL = databasePath;

const raw = new Database(databasePath);
raw.exec(`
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
    updated_at INTEGER NOT NULL DEFAULT (cast(unixepoch('subsecond') * 1000 as integer))
  );
  CREATE TABLE messages (
    id TEXT PRIMARY KEY NOT NULL,
    chat_id TEXT NOT NULL,
    role TEXT NOT NULL,
    parts TEXT NOT NULL,
    metadata TEXT,
    created_at INTEGER NOT NULL DEFAULT (cast(unixepoch('subsecond') * 1000 as integer))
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
    total_tokens INTEGER,
    cost_source TEXT,
    total_cost_nano_usd INTEGER
  );
  CREATE TABLE user_personalization (
    user_id TEXT PRIMARY KEY NOT NULL,
    enabled INTEGER DEFAULT true NOT NULL,
    preferred_name TEXT,
    occupation TEXT,
    about TEXT,
    created_at INTEGER NOT NULL DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)),
    updated_at INTEGER NOT NULL DEFAULT (cast(unixepoch('subsecond') * 1000 as integer))
  );
  CREATE TABLE memories (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL,
    key TEXT NOT NULL,
    value TEXT NOT NULL,
    created_at INTEGER NOT NULL DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)),
    updated_at INTEGER NOT NULL DEFAULT (cast(unixepoch('subsecond') * 1000 as integer))
  );
  CREATE UNIQUE INDEX memories_userId_key_idx ON memories (user_id, key);
  CREATE VIRTUAL TABLE messages_fts USING fts5(
    content,
    message_id UNINDEXED,
    chat_id UNINDEXED,
    user_id UNINDEXED
  );
`);

let exportChat: typeof import("../export").exportChat;
let exportAllChats: typeof import("../export").exportAllChats;
let importChats: typeof import(".").importChats;
let importOurs: typeof import("./ours").importOurs;
let sniffFormat: typeof import("./sniff").sniffFormat;

beforeAll(async () => {
  ({ exportChat, exportAllChats } = await import("../export"));
  ({ importChats } = await import("."));
  ({ importOurs } = await import("./ours"));
  ({ sniffFormat } = await import("./sniff"));
});

afterAll(() => {
  raw.close();
  fs.rmSync(databasePath, { force: true });
});

function seedExportSource() {
  raw
    .prepare(
      `INSERT INTO chats (
        id, user_id, project_id, title, kind, active_stream_id, created_at, updated_at
      ) VALUES (?, ?, NULL, ?, 'voice', NULL, ?, ?)`,
    )
    .run("source-chat", "user", "Context meter", 1_000, 3_000);

  const insertMessage = raw.prepare(
    `INSERT INTO messages (
      id, chat_id, role, parts, metadata, created_at
    ) VALUES (?, 'source-chat', ?, ?, ?, ?)`,
  );
  insertMessage.run(
    "source-user",
    "user",
    JSON.stringify([{ type: "text", text: "Hello" }]),
    null,
    1_000,
  );
  insertMessage.run(
    "source-assistant",
    "assistant",
    JSON.stringify([{ type: "text", text: "Hi" }]),
    JSON.stringify({
      stats: {
        contextTokens: 8_192,
        responseTokens: 256,
      },
    }),
    2_000,
  );
  raw
    .prepare(
      `INSERT INTO generation_usage (
        id, user_id, chat_id, message_id, occurred_at, provider_id, model,
        total_tokens, cost_source, total_cost_nano_usd
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      "source-stream",
      "user",
      "source-chat",
      "source-assistant",
      2_000,
      "custom",
      "test-model",
      8_448,
      "models.dev",
      12_345,
    );
}

describe("native export/import compatibility", () => {
  it("remaps submitted OpenUI state to imported message identities", async () => {
    const source = {
      format: "overtchat",
      chats: [
        {
          title: "Form replay",
          messages: [
            {
              id: "form-answer",
              role: "assistant",
              parts: [
                {
                  type: "tool-present_openui",
                  toolCallId: "form-tool",
                  state: "output-available",
                  input: { ui: 'root = Card([TextContent("Booking")])' },
                  output: { displayed: true, text: "Booking to Kyoto" },
                },
              ],
              createdAt: 1,
            },
            {
              id: "form-user",
              role: "user",
              parts: [{ type: "text", text: "Book" }],
              metadata: {
                openuiAction: {
                  messageId: "form-answer",
                  toolCallId: "form-tool",
                  message: "Book",
                  formState: { trip: { destination: { value: "Kyoto" } } },
                  context: { ticket: "T-42" },
                },
              },
              createdAt: 2,
            },
          ],
        },
      ],
    };
    await importChats(
      "form-user",
      new TextEncoder().encode(JSON.stringify(source)),
    );
    const chat = raw
      .prepare("SELECT id FROM chats WHERE user_id = 'form-user'")
      .get() as { id: string };
    const exported = await exportChat(chat.id, "form-user");
    const imported = exported!.chats[0].messages;
    expect(imported[0].id).not.toBe("form-answer");
    expect(imported[1].metadata).toMatchObject({
      openuiAction: {
        messageId: imported[0].id,
        toolCallId: "form-tool",
        context: { ticket: "T-42" },
      },
    });
    expect(
      raw
        .prepare(
          "SELECT message_id FROM messages_fts WHERE messages_fts MATCH 'Kyoto' AND user_id = 'form-user'",
        )
        .get(),
    ).toEqual({ message_id: imported[0].id });
    source.chats[0].messages[1].id = "form-answer";
    await expect(
      importChats(
        "duplicate-user",
        new TextEncoder().encode(JSON.stringify(source)),
      ),
    ).rejects.toThrow("Duplicate message IDs");
    expect(
      raw
        .prepare("SELECT id FROM chats WHERE user_id = 'duplicate-user'")
        .all(),
    ).toEqual([]);
  });

  it("round-trips the native export envelope and message metadata", async () => {
    seedExportSource();

    const payload = await exportChat("source-chat", "user");
    expect(payload).not.toBeNull();
    expect("messages" in (payload ?? {})).toBe(false);
    expect(payload?.chats[0]?.messages[1]?.metadata).toEqual({
      stats: {
        contextTokens: 8_192,
        responseTokens: 256,
      },
    });
    expect(payload?.chats[0]?.kind).toBe("voice");

    const result = await importChats(
      "user",
      new TextEncoder().encode(JSON.stringify(payload)),
    );
    expect(result).toEqual({
      format: "ours",
      importedChats: 1,
      importedMessages: 2,
      importedMemories: 0,
    });

    const importedChat = raw
      .prepare(
        `SELECT id, title, kind
         FROM chats
         WHERE user_id = ? AND id <> ?
         ORDER BY rowid DESC
         LIMIT 1`,
      )
      .get("user", "source-chat") as
      | { id: string; title: string; kind: string }
      | undefined;
    expect(importedChat?.title).toBe("Context meter");
    expect(importedChat?.kind).toBe("voice");

    const importedMessages = raw
      .prepare(
        `SELECT role, parts, metadata
         FROM messages
         WHERE chat_id = ?
         ORDER BY rowid`,
      )
      .all(importedChat?.id) as {
      role: string;
      parts: string;
      metadata: string | null;
    }[];
    expect(importedMessages).toEqual([
      {
        role: "user",
        parts: JSON.stringify([{ type: "text", text: "Hello" }]),
        metadata: null,
      },
      {
        role: "assistant",
        parts: JSON.stringify([{ type: "text", text: "Hi" }]),
        metadata: JSON.stringify({
          stats: {
            contextTokens: 8_192,
            responseTokens: 256,
          },
        }),
      },
    ]);
    expect(
      raw
        .prepare(
          `SELECT
             id,
             cost_source AS costSource,
             total_cost_nano_usd AS totalCostNanoUsd
           FROM generation_usage
           ORDER BY id`,
        )
        .all(),
    ).toEqual([
      {
        id: "source-stream",
        costSource: "models.dev",
        totalCostNanoUsd: 12_345,
      },
    ]);
  });

  it("keeps legacy direct-chat and chat-array imports working", () => {
    const chat = {
      title: "Legacy export",
      createdAt: "2026-07-29T00:00:00.000Z",
      messages: [
        {
          role: "assistant",
          parts: [{ type: "text", text: "Old shape" }],
          metadata: { stats: { contextTokens: 512 } },
          createdAt: "2026-07-29T00:00:01.000Z",
        },
      ],
    };

    expect(sniffFormat(chat)).toBe("ours");
    expect(sniffFormat([chat])).toBe("ours");
    expect(importOurs(chat)).toEqual(importOurs([chat]));
    expect(importOurs(chat)[0]?.messages[0]?.metadata).toEqual({
      stats: { contextTokens: 512 },
    });
  });

  it("round-trips personalization and memories in a full export", async () => {
    raw
      .prepare(
        `INSERT INTO user_personalization (
          user_id, enabled, preferred_name, occupation, about
        ) VALUES (?, ?, ?, ?, ?)`,
      )
      .run("user", 1, "Boomer", "Engineer", "Builds self-hosted software.");
    raw
      .prepare(
        `INSERT INTO memories (id, user_id, key, value)
         VALUES (?, ?, ?, ?)`,
      )
      .run("memory", "user", "response_style", "Prefer concise answers.");

    const payload = await exportAllChats("user");
    expect(payload.version).toBe(3);
    expect(payload.personalization).toEqual({
      enabled: true,
      preferredName: "Boomer",
      occupation: "Engineer",
      about: "Builds self-hosted software.",
    });
    expect(payload.memories).toMatchObject([
      { key: "response_style", value: "Prefer concise answers." },
    ]);

    const result = await importChats(
      "restored-user",
      new TextEncoder().encode(JSON.stringify(payload)),
    );
    expect(result.importedMemories).toBe(1);
    expect(
      raw
        .prepare(
          `SELECT enabled, preferred_name AS preferredName,
                  occupation, about
           FROM user_personalization WHERE user_id = ?`,
        )
        .get("restored-user"),
    ).toEqual({
      enabled: 1,
      preferredName: "Boomer",
      occupation: "Engineer",
      about: "Builds self-hosted software.",
    });
    expect(
      raw
        .prepare(
          `SELECT key, value FROM memories WHERE user_id = ?`,
        )
        .all("restored-user"),
    ).toEqual([
      { key: "response_style", value: "Prefer concise answers." },
    ]);
  });

  it("rolls back chats and personalization when any native import write fails", async () => {
    const payload = {
      format: "overtchat",
      version: 2,
      exportedAt: new Date().toISOString(),
      chats: [
        {
          id: "rollback-chat",
          title: "Must roll back",
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          messages: [
            {
              id: "rollback-message",
              role: "user",
              parts: [{ type: "text", text: "Do not persist partially" }],
              createdAt: new Date().toISOString(),
            },
          ],
        },
      ],
      personalization: {
        enabled: true,
        preferredName: "Rollback",
        occupation: null,
        about: null,
      },
      memories: Array.from({ length: 3 }, (_, index) => ({
        key: `oversized_${index}`,
        value: "界".repeat(500),
      })),
    };

    await expect(
      importChats(
        "rollback-user",
        new TextEncoder().encode(JSON.stringify(payload)),
      ),
    ).rejects.toThrow("Personalization context is limited");

    expect(
      raw
        .prepare("SELECT count(*) AS count FROM chats WHERE user_id = ?")
        .get("rollback-user"),
    ).toEqual({ count: 0 });
    expect(
      raw
        .prepare("SELECT count(*) AS count FROM memories WHERE user_id = ?")
        .get("rollback-user"),
    ).toEqual({ count: 0 });
    expect(
      raw
        .prepare(
          "SELECT count(*) AS count FROM user_personalization WHERE user_id = ?",
        )
        .get("rollback-user"),
    ).toEqual({ count: 0 });
    expect(
      raw
        .prepare("SELECT count(*) AS count FROM messages_fts WHERE user_id = ?")
        .get("rollback-user"),
    ).toEqual({ count: 0 });
  });
});
