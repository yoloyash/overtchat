import { createRequire } from "node:module";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

type Value = string | number;
type Database = {
  exec: (sql: string) => void;
  prepare: (sql: string) => {
    run: (...params: Value[]) => unknown;
    get: (...params: Value[]) => unknown;
    all: (...params: Value[]) => unknown[];
  };
  close: () => void;
};
// The device's SQLite, stood in for by Node's: the statements run for real.
const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as {
  DatabaseSync: new (path: string) => Database;
};
let db: Database;
const deleted = vi.hoisted(() => vi.fn());
const setup = vi.hoisted(() => ({ fails: false, closed: 0 }));
vi.mock("expo-sqlite", () => ({
  openDatabaseAsync: async () => {
    const open = db;
    return {
      execAsync: async (sql: string) => {
        if (setup.fails) throw new Error("malformed");
        open.exec(sql);
      },
      runAsync: async (sql: string, ...params: Value[]) => {
        open.prepare(sql).run(...params);
      },
      getFirstAsync: async (sql: string, ...params: Value[]) =>
        open.prepare(sql).get(...params) ?? null,
      getAllAsync: async (sql: string, ...params: Value[]) =>
        open.prepare(sql).all(...params),
      closeAsync: async () => {
        setup.closed += 1;
        open.close();
      },
    };
  },
  // Deleting the file leaves a new, empty one to be opened next.
  deleteDatabaseAsync: async (name: string) => {
    deleted(name);
    db = new DatabaseSync(":memory:");
  },
}));

type Store = typeof import("./deviceCacheStore");
let store: Store;
beforeEach(async () => {
  db = new DatabaseSync(":memory:");
  vi.resetModules();
  store = await import("./deviceCacheStore");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-01T00:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
  deleted.mockClear();
  setup.fails = false;
  setup.closed = 0;
  try {
    db.close();
  } catch {
    // Closed by a clear.
  }
});

const keys = () =>
  (db.prepare("SELECT scope, key FROM entries ORDER BY scope, key").all() as {
    scope: string;
    key: string;
  }[]).map((row) => `${row.scope}/${row.key}`);

it("keeps each account's entries apart", async () => {
  const mine = store.deviceCacheStorage("server\nme");
  const theirs = store.deviceCacheStorage("server\nthem");
  await mine.setItem("chats", "my chats");
  await theirs.setItem("chats", "their chats");
  expect(await mine.getItem("chats")).toBe("my chats");
  expect(await theirs.getItem("chats")).toBe("their chats");
  await mine.removeItem("chats");
  expect(await mine.getItem("chats")).toBeNull();
  expect(await theirs.getItem("chats")).toBe("their chats");
});

it("replaces an entry that is saved again", async () => {
  const cache = store.deviceCacheStorage("scope");
  await cache.setItem("chats", "first");
  await cache.setItem("chats", "second");
  expect(await cache.getItem("chats")).toBe("second");
  expect(keys()).toEqual(["scope/chats"]);
});

it("does not keep a value too large to be worth reading back", async () => {
  const cache = store.deviceCacheStorage("scope");
  await cache.setItem("chat", "small");
  await cache.setItem("chat", "x".repeat(store.MAX_ENTRY_CHARS + 1));
  // The earlier, smaller copy would now be out of date, so it goes too.
  expect(await cache.getItem("chat")).toBeNull();
});

it("trims to the account in use, to what is recent, and to the size limit", async () => {
  const day = 24 * 60 * 60 * 1000;
  const cache = store.deviceCacheStorage("mine");
  await store.deviceCacheStorage("someone else").setItem("chats", "theirs");
  await cache.setItem("stale", "from long ago");
  vi.setSystemTime(Date.now() + store.MAX_AGE_MS + day);

  // Seventeen entries of the largest size kept are 34 MiB, over the limit of
  // 32: the one saved longest ago goes.
  const largest = "x".repeat(store.MAX_ENTRY_CHARS);
  for (let n = 1; n <= 17; n++) {
    await cache.setItem(`chat-${String(n).padStart(2, "0")}`, largest);
    vi.setSystemTime(Date.now() + 1000);
  }

  await store.trimDeviceCache("mine");
  const kept = keys();
  expect(kept).toHaveLength(16);
  expect(kept).not.toContain("mine/chat-01");
  expect(kept).toContain("mine/chat-02");
  expect(kept).toContain("mine/chat-17");
});

it("clears by deleting the file, and saves into a new one afterwards", async () => {
  const cache = store.deviceCacheStorage("a");
  await cache.setItem("chats", "one");
  await store.deviceCacheStorage("b").setItem("chats", "two");
  await store.clearDeviceCache();
  expect(deleted).toHaveBeenCalledWith("device-cache.db");
  expect(await cache.getItem("chats")).toBeNull();

  await cache.setItem("chats", "after");
  expect(await cache.getItem("chats")).toBe("after");
  expect(keys()).toEqual(["a/chats"]);
});

it("waits for a clear before opening the file again", async () => {
  const cache = store.deviceCacheStorage("a");
  await cache.setItem("chats", "before");
  const cleared = store.clearDeviceCache();
  // Asked for while the clear is still running.
  const read = cache.getItem("chats");
  await cleared;
  expect(await read).toBeNull();
});

it("lists the keys of the account's entries, and no other account's", async () => {
  const mine = store.deviceCacheStorage("mine");
  await mine.setItem("chats", "list");
  await mine.setItem("chat-1", "messages");
  await store.deviceCacheStorage("theirs").setItem("chat-2", "messages");
  expect((await mine.keys()).sort()).toEqual(["chat-1", "chats"]);
});

it("closes a file whose table could not be set up", async () => {
  setup.fails = true;
  const cache = store.deviceCacheStorage("scope");
  await expect(cache.getItem("chats")).resolves.toBeNull();
  await expect(cache.keys()).resolves.toEqual([]);
  // Left open, it could not be deleted when the account signs out.
  expect(setup.closed).toBe(1);
});

it("behaves as an empty cache when the file cannot be opened", async () => {
  vi.resetModules();
  vi.doMock("expo-sqlite", () => ({
    openDatabaseAsync: async () => {
      throw new Error("disk full");
    },
    deleteDatabaseAsync: async () => {
      throw new Error("disk full");
    },
  }));
  const broken = await import("./deviceCacheStore");
  const cache = broken.deviceCacheStorage("scope");
  await expect(cache.setItem("chats", "value")).resolves.toBeUndefined();
  await expect(cache.getItem("chats")).resolves.toBeNull();
  await expect(broken.trimDeviceCache("scope")).resolves.toBeUndefined();
  await expect(broken.clearDeviceCache()).resolves.toBeUndefined();
  vi.doUnmock("expo-sqlite");
});
