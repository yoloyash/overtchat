import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { attachDeviceCache, deviceCacheOf, savedOnDevice } from "./deviceCache";
import { MAX_ENTRY_CHARS, type DeviceCacheStorage } from "./deviceCacheStore";
import { queryKeys } from "./keys";

vi.mock("expo-sqlite", () => ({ openDatabaseAsync: vi.fn() }));

/** A device's storage, kept in memory. */
function memoryStorage() {
  const entries = new Map<string, string>();
  const writes: string[] = [];
  const storage: DeviceCacheStorage = {
    getItem: async (key) => entries.get(key) ?? null,
    setItem: async (key, value) => {
      writes.push(key);
      entries.set(key, value);
    },
    removeItem: async (key) => void entries.delete(key),
    keys: async () => [...entries.keys()],
  };
  return { entries, writes, storage };
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

let client: QueryClient;
beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => client.clear());

it("saves the lists, a chat's messages and an agent session, and nothing else", () => {
  const server = "https://chat.example";
  expect(savedOnDevice(queryKeys.chats())).toBe(true);
  expect(savedOnDevice(queryKeys.projects())).toBe(true);
  expect(savedOnDevice(queryKeys.modelConfigs())).toBe(true);
  expect(savedOnDevice(queryKeys.chatMessages("c1"))).toBe(true);
  expect(savedOnDevice(queryKeys.agentConnections(server))).toBe(true);
  expect(savedOnDevice(queryKeys.agentSession(server, "a1"))).toBe(true);

  // Settings can carry credentials; the rest is small, live or the session's.
  expect(savedOnDevice(queryKeys.settings("/model-configs"))).toBe(false);
  expect(savedOnDevice(queryKeys.settingsRoot())).toBe(false);
  expect(savedOnDevice(queryKeys.authCookie("https://chat.example", "s", "u"))).toBe(false);
  expect(savedOnDevice(queryKeys.chatUsage("c1"))).toBe(false);
  expect(savedOnDevice(queryKeys.activeChats())).toBe(false);
  expect(savedOnDevice(queryKeys.project("p1"))).toBe(false);
  expect(savedOnDevice(queryKeys.projectFiles("p1"))).toBe(false);
  expect(savedOnDevice(queryKeys.personalization())).toBe(false);
  expect(savedOnDevice(queryKeys.agentCatalog(server, "w1", "claude"))).toBe(false);
  expect(savedOnDevice(queryKeys.agentGitStatus(server, "w1"))).toBe(false);
  expect(savedOnDevice(queryKeys.agentProviderSnapshot(server, "t1"))).toBe(false);
  expect(savedOnDevice(queryKeys.search("q"))).toBe(false);
});

it("shows the device's copy first, then the server's answer, and saves that", async () => {
  const { entries, storage } = memoryStorage();
  attachDeviceCache(client, "server\nuser", storage);
  const key = queryKeys.chats();
  await client.fetchQuery({ queryKey: key, queryFn: async () => ["from the first launch"] });
  await settle();
  expect(entries.size).toBe(1);

  // The next launch: a new client over the same storage.
  const next = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  attachDeviceCache(next, "server\nuser", storage);
  let answer!: (value: string[]) => void;
  const seen: unknown[] = [];
  const observer = new QueryObserver(next, {
    queryKey: key,
    queryFn: () => new Promise<string[]>((resolve) => (answer = resolve)),
  });
  const stop = observer.subscribe((result) => {
    if (result.data && seen.at(-1) !== result.data) seen.push(result.data);
  });
  await settle();
  expect(seen).toEqual([["from the first launch"]]);
  expect(observer.getCurrentResult().isFetching).toBe(true);

  answer(["from the server"]);
  await settle();
  expect(seen).toEqual([["from the first launch"], ["from the server"]]);
  expect([...entries.values()].join()).toContain("from the server");
  stop();
  next.clear();
});

it("writes nothing for a query that is not saved", async () => {
  const { entries, storage } = memoryStorage();
  attachDeviceCache(client, "server\nuser", storage);
  await client.fetchQuery({
    queryKey: queryKeys.settings("/model-configs"),
    queryFn: async () => ({ apiKey: "secret" }),
  });
  await settle();
  expect(entries.size).toBe(0);
});

it("stops reading and writing once the account is left", async () => {
  const { entries, storage } = memoryStorage();
  const cache = attachDeviceCache(client, "server\nuser", storage);
  cache.close();
  await client.fetchQuery({ queryKey: queryKeys.chats(), queryFn: async () => ["late"] });
  await settle();
  expect(entries.size).toBe(0);

  cache.open();
  await client.fetchQuery({ queryKey: queryKeys.projects(), queryFn: async () => ["kept"] });
  await settle();
  expect(entries.size).toBe(1);
});

it("drops a copy that this version of the app did not write", async () => {
  const { entries, storage } = memoryStorage();
  attachDeviceCache(client, "server\nuser", storage);
  const key = queryKeys.chats();
  await client.fetchQuery({ queryKey: key, queryFn: async () => ["old shape"] });
  await settle();
  const [storageKey, value] = [...entries][0];
  entries.set(storageKey, JSON.stringify({ ...JSON.parse(value), buster: "0" }));

  const next = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  attachDeviceCache(next, "server\nuser", storage);
  const data = await next.fetchQuery({ queryKey: key, queryFn: async () => ["from the server"] });
  expect(data).toEqual(["from the server"]);
  next.clear();
});

it("does not write an answer that changed nothing", async () => {
  const { writes, storage } = memoryStorage();
  attachDeviceCache(client, "server\nuser", storage);
  const key = queryKeys.agentConnections("https://chat.example");
  const poll = () =>
    client.fetchQuery({ queryKey: key, queryFn: async () => [{ id: "one" }] });
  await poll();
  await settle();
  await poll();
  await settle();
  expect(writes).toHaveLength(1);

  // Nor on the next launch, when the server repeats what the device holds.
  const next = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  attachDeviceCache(next, "server\nuser", storage);
  const observer = new QueryObserver(next, {
    queryKey: key,
    queryFn: async () => [{ id: "one" }],
  });
  const stop = observer.subscribe(() => {});
  await settle();
  expect(observer.getCurrentResult().data).toEqual([{ id: "one" }]);
  expect(writes).toHaveLength(1);

  await next.fetchQuery({ queryKey: key, queryFn: async () => [{ id: "two" }] });
  await settle();
  expect(writes).toHaveLength(2);
  stop();
  next.clear();
});

it("asks the server after showing a copy, however long the query stays fresh", async () => {
  const { storage } = memoryStorage();
  attachDeviceCache(client, "server\nuser", storage);
  const key = queryKeys.agentConnections("https://chat.example");
  await client.fetchQuery({ queryKey: key, queryFn: async () => ["saved"] });
  await settle();

  const next = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  attachDeviceCache(next, "server\nuser", storage);
  const asked = vi.fn(async () => ["from the server"]);
  const observer = new QueryObserver(next, {
    queryKey: key,
    queryFn: asked,
    staleTime: Infinity,
  });
  const stop = observer.subscribe(() => {});
  await settle();
  expect(asked).toHaveBeenCalledTimes(1);
  expect(observer.getCurrentResult().data).toEqual(["from the server"]);
  stop();
  next.clear();
});

it("saves and reads back a query that a stream fills", async () => {
  const { entries, writes, storage } = memoryStorage();
  const cache = attachDeviceCache(client, "server\nuser", storage);
  expect(deviceCacheOf(client)).toBe(cache);
  const key = queryKeys.agentSession("https://chat.example", "a1");
  expect(await cache.read(key)).toBeUndefined();

  const replica = { snapshot: { sessionId: "a1", messages: ["row"] }, cursor: null };
  client.setQueryData(key, replica);
  await cache.save(key);
  await settle();
  expect(entries.size).toBe(1);
  // Left again with nothing new.
  await cache.save(key);
  await settle();
  expect(writes).toHaveLength(1);

  const next = new QueryClient();
  const later = attachDeviceCache(next, "server\nuser", storage);
  const read = await later.read(key);
  expect(read).toEqual(replica);
  // What was read is what the device holds: saving it again writes nothing.
  next.setQueryData(key, read);
  await later.save(key);
  await settle();
  expect(writes).toHaveLength(1);
  next.clear();
});

it("reads and saves only the queries it keeps", async () => {
  const { entries, storage } = memoryStorage();
  const cache = attachDeviceCache(client, "server\nuser", storage);
  const key = queryKeys.settings("/model-configs");
  client.setQueryData(key, { apiKey: "secret" });
  await cache.save(key);
  await settle();
  expect(entries.size).toBe(0);
  expect(await cache.read(key)).toBeUndefined();
  expect(deviceCacheOf(new QueryClient())).toBeUndefined();
});

/** A later launch over the same storage, with one saved answer for `key`. */
async function relaunchWith(
  storage: DeviceCacheStorage,
  key: readonly unknown[],
  saved: unknown,
) {
  attachDeviceCache(client, "server\nuser", storage);
  await client.fetchQuery({ queryKey: key, queryFn: async () => saved });
  await settle();
  const next = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return { next, cache: attachDeviceCache(next, "server\nuser", storage) };
}

it("says a copy awaits the server until the server has answered", async () => {
  const { storage } = memoryStorage();
  const key = queryKeys.chatMessages("c1");
  const { next, cache } = await relaunchWith(storage, key, { messages: ["saved"] });
  const told = vi.fn();
  cache.subscribe(told);
  let answer!: (value: unknown) => void;
  const observer = new QueryObserver(next, {
    queryKey: key,
    queryFn: () => new Promise((resolve) => (answer = resolve)),
  });
  const stop = observer.subscribe(() => {});
  await settle();
  const copy = observer.getCurrentResult().data;
  expect(copy).toEqual({ messages: ["saved"] });
  expect(cache.awaitingServer(key)).toBe(true);
  expect(told).not.toHaveBeenCalled();

  // The same messages again: the data stays the object it was.
  answer({ messages: ["saved"] });
  await settle();
  expect(observer.getCurrentResult().data).toBe(copy);
  expect(cache.awaitingServer(key)).toBe(false);
  expect(told).toHaveBeenCalledTimes(1);
  stop();
  next.clear();
});

it("does not take data from the server for a copy", async () => {
  const { storage } = memoryStorage();
  const cache = attachDeviceCache(client, "server\nuser", storage);
  const key = queryKeys.chatMessages("c1");
  await client.fetchQuery({ queryKey: key, queryFn: async () => ({ messages: [] }) });
  expect(cache.awaitingServer(key)).toBe(false);
});

it("keeps a copy awaiting the server when the request fails, and leaves no rejection behind", async () => {
  const { storage } = memoryStorage();
  const key = queryKeys.chatMessages("c1");
  const { next, cache } = await relaunchWith(storage, key, { messages: ["saved"] });
  const unhandled = vi.fn();
  process.on("unhandledRejection", unhandled);
  let fail = true;
  const observer = new QueryObserver(next, {
    queryKey: key,
    queryFn: async () => {
      if (fail) throw new Error("offline");
      return { messages: ["saved", "newer"] };
    },
  });
  const stop = observer.subscribe(() => {});
  await settle();
  const copy = observer.getCurrentResult().data;
  expect(copy).toEqual({ messages: ["saved"] });
  expect(observer.getCurrentResult().error?.message).toBe("offline");
  expect(cache.awaitingServer(key)).toBe(true);
  // Data put there by hand is not the server's answer either.
  next.setQueryData(key, { messages: ["by hand"] });
  expect(cache.awaitingServer(key)).toBe(true);

  fail = false;
  await observer.refetch();
  await settle();
  expect(observer.getCurrentResult().data).toEqual({ messages: ["saved", "newer"] });
  expect(cache.awaitingServer(key)).toBe(false);
  process.off("unhandledRejection", unhandled);
  expect(unhandled).not.toHaveBeenCalled();
  stop();
  next.clear();
});

it("drops the saved messages of a chat the server no longer lists", async () => {
  const { entries, storage } = memoryStorage();
  attachDeviceCache(client, "server\nuser", storage);
  const save = (key: readonly unknown[], data: unknown) =>
    client.fetchQuery({ queryKey: key, queryFn: async () => data });
  await save(queryKeys.chatMessages("kept"), { messages: ["kept"] });
  await save(queryKeys.chatMessages("deleted"), { messages: ["deleted"] });
  await save(queryKeys.projects(), [{ id: "p1" }]);
  await settle();
  expect(entries.size).toBe(3);

  await save(queryKeys.chats(), [{ id: "kept" }]);
  await settle();
  const saved = [...entries.values()].join();
  expect(entries.size).toBe(3);
  expect(saved).toContain('"kept"');
  expect(saved).toContain("p1");
  expect(saved).not.toContain("deleted");
});

it("removes the copy of a query on request", async () => {
  const { entries, storage } = memoryStorage();
  const cache = attachDeviceCache(client, "server\nuser", storage);
  const key = queryKeys.chatMessages("c1");
  await client.fetchQuery({ queryKey: key, queryFn: async () => ({ messages: ["text"] }) });
  await settle();
  expect(entries.size).toBe(1);
  await cache.remove(key);
  expect(entries.size).toBe(0);

  // An answer that was already on its way does not bring it back.
  await client.fetchQuery({ queryKey: key, queryFn: async () => ({ messages: ["late"] }) });
  await settle();
  expect(entries.size).toBe(0);
});

it("drops the saved copy of data that has grown too large, and says so", async () => {
  const { entries, writes, storage } = memoryStorage();
  const cache = attachDeviceCache(client, "server\nuser", storage);
  const key = queryKeys.agentSession("https://chat.example", "a1");
  client.setQueryData(key, { rows: ["small"] });
  expect(await cache.save(key)).toBe(true);
  expect(entries.size).toBe(1);

  client.setQueryData(key, { rows: ["x".repeat(MAX_ENTRY_CHARS)] });
  expect(await cache.save(key)).toBe(false);
  expect(entries.size).toBe(0);
  // Asked again with nothing new: still too large, and not written out again.
  expect(await cache.save(key)).toBe(false);
  expect(writes).toHaveLength(1);
});

it("does not leave a copy it would not use awaiting the server", async () => {
  const { entries, storage } = memoryStorage();
  const key = queryKeys.chatMessages("c1");
  attachDeviceCache(client, "server\nuser", storage);
  await client.fetchQuery({ queryKey: key, queryFn: async () => ({ messages: ["old"] }) });
  await settle();
  const [storageKey, value] = [...entries][0];
  entries.set(storageKey, JSON.stringify({ ...JSON.parse(value), buster: "0" }));

  const next = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const cache = attachDeviceCache(next, "server\nuser", storage);
  await expect(
    next.fetchQuery({
      queryKey: key,
      queryFn: async () => {
        throw new Error("offline");
      },
    }),
  ).rejects.toThrow("offline");
  expect(cache.awaitingServer(key)).toBe(false);
  next.clear();
});
