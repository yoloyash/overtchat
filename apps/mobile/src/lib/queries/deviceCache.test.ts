import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { attachDeviceCache, savedOnDevice } from "./deviceCache";
import type { DeviceCacheStorage } from "./deviceCacheStore";
import { queryKeys } from "./keys";

vi.mock("expo-sqlite", () => ({ openDatabaseAsync: vi.fn() }));

/** A device's storage, kept in memory. */
function memoryStorage() {
  const entries = new Map<string, string>();
  const storage: DeviceCacheStorage = {
    getItem: async (key) => entries.get(key) ?? null,
    setItem: async (key, value) => void entries.set(key, value),
    removeItem: async (key) => void entries.delete(key),
  };
  return { entries, storage };
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

let client: QueryClient;
beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => client.clear());

it("saves the lists and a chat's messages, and nothing else", () => {
  expect(savedOnDevice(queryKeys.chats())).toBe(true);
  expect(savedOnDevice(queryKeys.projects())).toBe(true);
  expect(savedOnDevice(queryKeys.modelConfigs())).toBe(true);
  expect(savedOnDevice(queryKeys.chatMessages("c1"))).toBe(true);

  // Settings can carry credentials; the rest is small, live or the session's.
  expect(savedOnDevice(queryKeys.settings("/model-configs"))).toBe(false);
  expect(savedOnDevice(queryKeys.settingsRoot())).toBe(false);
  expect(savedOnDevice(queryKeys.authCookie("https://chat.example", "s", "u"))).toBe(false);
  expect(savedOnDevice(queryKeys.chatUsage("c1"))).toBe(false);
  expect(savedOnDevice(queryKeys.activeChats())).toBe(false);
  expect(savedOnDevice(queryKeys.project("p1"))).toBe(false);
  expect(savedOnDevice(queryKeys.projectFiles("p1"))).toBe(false);
  expect(savedOnDevice(queryKeys.personalization())).toBe(false);
  expect(savedOnDevice(queryKeys.agentSession("https://chat.example", "a1"))).toBe(false);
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
