import Database from "better-sqlite3";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  createContextCheckpoint,
  restoreContextCheckpoint,
} from "../chat/context-checkpoint";

vi.mock("server-only", () => ({}));

const databasePath = path.join(
  os.tmpdir(),
  `overtchat-chat-fork-${process.pid}-${Date.now()}.db`,
);
process.env.DATABASE_URL = databasePath;

const raw = new Database(databasePath);
raw.pragma("foreign_keys = ON");
raw.exec(`
  CREATE TABLE user (
    id TEXT PRIMARY KEY NOT NULL
  );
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
  CREATE TABLE messages (
    id TEXT PRIMARY KEY NOT NULL,
    chat_id TEXT NOT NULL,
    role TEXT NOT NULL,
    parts TEXT NOT NULL,
    metadata TEXT,
    created_at INTEGER NOT NULL DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)),
    FOREIGN KEY (chat_id) REFERENCES chats(id) ON DELETE CASCADE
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

let forkChat: typeof import("./chatFork").forkChat;
let chatDb: typeof import("./chats");

beforeAll(async () => {
  ({ forkChat } = await import("./chatFork"));
  chatDb = await import("./chats");
});

beforeEach(() => {
  raw.exec(`
    DELETE FROM messages;
    DELETE FROM messages_fts;
    DELETE FROM chats;
    DELETE FROM user;
    INSERT INTO user (id) VALUES ('owner'), ('other');
  `);
});

afterAll(() => {
  raw.close();
  fs.rmSync(databasePath, { force: true });
});

const text = (value: string) => [{ type: "text" as const, text: value }];

function seedChat() {
  raw
    .prepare(
      `INSERT INTO chats (
         id, user_id, project_id, title, pinned, scheduled_task_name, kind,
         model_config_id, mcp_server_ids, created_at, updated_at
       ) VALUES (
         'chat', 'owner', 'project', 'Trip plan', 1, 'Morning brief', 'voice',
         'model', '["home"]', 1000, 1000
       )`,
    )
    .run();
  const insert = raw.prepare(
    `INSERT INTO messages (id, chat_id, role, parts, metadata, created_at)
     VALUES (?, 'chat', ?, ?, ?, ?)`,
  );
  const index = raw.prepare(
    `INSERT INTO messages_fts (content, message_id, chat_id, user_id)
     VALUES (?, ?, 'chat', 'owner')`,
  );
  for (const [id, role, value, metadata, createdAt] of [
    ["q1", "user", "Where to in spring", null, 1_000],
    ["a1", "assistant", "Lisbon", { stats: { totalTokens: 9 } }, 2_000],
    ["q2", "user", "And in autumn", null, 3_000],
    ["a2", "assistant", "Kyoto", null, 4_000],
  ] as const) {
    insert.run(
      id,
      role,
      JSON.stringify(text(value)),
      metadata ? JSON.stringify(metadata) : null,
      createdAt,
    );
    index.run(value, id);
  }
}

type MessageRow = {
  id: string;
  role: string;
  parts: string;
  metadata: string | null;
  created_at: number;
};

function messagesOf(chatId: string): MessageRow[] {
  return raw
    .prepare(
      `SELECT id, role, parts, metadata, created_at FROM messages
       WHERE chat_id = ? ORDER BY rowid`,
    )
    .all(chatId) as MessageRow[];
}

function forked(messageId: string, chatId = "chat", userId = "owner") {
  const result = forkChat({ chatId, userId, messageId });
  if (typeof result === "string") throw new Error(result);
  return result.id;
}

describe("forking a chat", () => {
  it("copies the conversation up to and including the reply into a new chat", () => {
    seedChat();
    const id = forked("a1");

    const copies = messagesOf(id);
    expect(copies.map(({ role, parts, created_at }) => [role, parts, created_at])).toEqual([
      ["user", JSON.stringify(text("Where to in spring")), 1_000],
      ["assistant", JSON.stringify(text("Lisbon")), 2_000],
    ]);
    expect(JSON.parse(copies[1].metadata!)).toEqual({ stats: { totalTokens: 9 } });
    // Message IDs are unique across chats.
    expect(copies.map((copy) => copy.id)).not.toContain("q1");
    expect(copies.map((copy) => copy.id)).not.toContain("a1");
    expect(new Set(copies.map((copy) => copy.id)).size).toBe(2);
  });

  it("names the fork after its chat and keeps the project, model and kind", () => {
    seedChat();
    const before = Date.now();
    const id = forked("a2");

    const chat = raw.prepare("SELECT * FROM chats WHERE id = ?").get(id) as Record<string, unknown>;
    expect(chat).toMatchObject({
      user_id: "owner",
      title: "Trip plan (fork)",
      project_id: "project",
      model_config_id: "model",
      mcp_server_ids: '["home"]',
      kind: "voice",
      pinned: 0,
      scheduled_task_name: null,
      active_stream_id: null,
    });
    expect(chat.updated_at as number).toBeGreaterThanOrEqual(before);
    expect(messagesOf(id)).toHaveLength(4);
  });

  it("leaves the chat it came from as it was", () => {
    seedChat();
    const chatBefore = raw.prepare("SELECT * FROM chats WHERE id = 'chat'").get();
    const messagesBefore = messagesOf("chat");

    forked("a1");

    expect(raw.prepare("SELECT * FROM chats WHERE id = 'chat'").get()).toEqual(chatBefore);
    expect(messagesOf("chat")).toEqual(messagesBefore);
  });

  it("indexes the copies for search under the new chat", () => {
    seedChat();
    const id = forked("a1");

    const hits = raw
      .prepare("SELECT content, chat_id, user_id FROM messages_fts WHERE chat_id = ? ORDER BY rowid")
      .all(id);
    expect(hits).toEqual([
      { content: "Where to in spring", chat_id: id, user_id: "owner" },
      { content: "Lisbon", chat_id: id, user_id: "owner" },
    ]);
    expect(
      raw.prepare("SELECT count(*) AS n FROM messages_fts WHERE chat_id = 'chat'").get(),
    ).toEqual({ n: 4 });
  });

  it("survives the deletion of the chat it came from", () => {
    seedChat();
    const id = forked("a2");

    raw.prepare("DELETE FROM chats WHERE id = 'chat'").run();

    expect(messagesOf(id)).toHaveLength(4);
    expect(
      raw.prepare("SELECT count(*) AS n FROM messages_fts WHERE chat_id = ?").get(id),
    ).toEqual({ n: 4 });
  });

  it("keeps a context checkpoint working in the fork", async () => {
    seedChat();
    const source = await chatDb.getMessages("chat");
    const checkpoint = createContextCheckpoint(source, "q2", "They chose Lisbon.");
    raw
      .prepare("UPDATE messages SET metadata = ? WHERE id = 'a2'")
      .run(JSON.stringify({ contextCheckpoint: checkpoint }));

    const id = forked("a2");
    const restored = restoreContextCheckpoint(await chatDb.getMessages(id));

    expect(restored.checkpoint?.summary).toBe("They chose Lisbon.");
    expect(restored.messages).toHaveLength(2);
    expect(restored.checkpoint?.boundaryMessageId).not.toBe("q2");
  });

  it("refuses a chat the user does not own", () => {
    seedChat();

    expect(forkChat({ chatId: "chat", userId: "other", messageId: "a1" })).toBe("not-found");
    expect(forkChat({ chatId: "missing", userId: "owner", messageId: "a1" })).toBe("not-found");
    expect(raw.prepare("SELECT count(*) AS n FROM chats").get()).toEqual({ n: 1 });
  });

  it("forks only from a reply that is in the chat", () => {
    seedChat();
    raw
      .prepare("INSERT INTO chats (id, user_id, title) VALUES ('elsewhere', 'owner', 'Other')")
      .run();
    raw
      .prepare(
        "INSERT INTO messages (id, chat_id, role, parts) VALUES ('stray', 'elsewhere', 'assistant', '[]')",
      )
      .run();

    expect(forkChat({ chatId: "chat", userId: "owner", messageId: "q2" })).toBe("not-a-reply");
    expect(forkChat({ chatId: "chat", userId: "owner", messageId: "stray" })).toBe("message-not-found");
    expect(forkChat({ chatId: "chat", userId: "owner", messageId: "gone" })).toBe("message-not-found");
    expect(raw.prepare("SELECT count(*) AS n FROM chats").get()).toEqual({ n: 2 });
  });
});
