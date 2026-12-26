import {
  experimental_createQueryPersister,
  PERSISTER_KEY_PREFIX,
  type PersistedQuery,
} from "@tanstack/query-persist-client-core";
import {
  hashKey,
  type Query,
  type QueryClient,
  type QueryKey,
} from "@tanstack/react-query";
import {
  deviceCacheStorage,
  MAX_AGE_MS,
  type DeviceCacheStorage,
} from "@/lib/queries/deviceCacheStore";
import { queryKeys } from "@/lib/queries/keys";

/**
 * Bump when a saved value's shape changes in a way this app could no longer
 * read: every entry written under another number is dropped unread.
 */
const CACHE_VERSION = "1";

/**
 * Whether a query's result is kept on the device. Only what the drawer, a
 * conversation and an agent session draw from: the lists, a chat's messages
 * and a session's transcript. Settings, which can hold credentials, and
 * everything about the sign-in are never written.
 */
export function savedOnDevice(queryKey: readonly unknown[]): boolean {
  const [root, , leaf] = queryKey;
  if (queryKey.length === 1) {
    return (
      root === queryKeys.chats()[0] ||
      root === queryKeys.projects()[0] ||
      root === queryKeys.modelConfigs()[0]
    );
  }
  if (root === "agents") {
    return (
      (queryKey.length === 3 && leaf === "connections") ||
      (queryKey.length === 4 && leaf === "session")
    );
  }
  return queryKey.length === 3 && root === "chat" && leaf === "messages";
}

export type DeviceCache = {
  open: () => void;
  /** Ends the client's use of the cache, for when the account is left. */
  close: () => void;
  /**
   * The copy of a saved query that no request fills, such as a session a
   * stream writes. Undefined when the device holds none.
   */
  read: (queryKey: QueryKey) => Promise<unknown>;
  /** Saves what the client holds for such a query now. */
  save: (queryKey: QueryKey) => Promise<void>;
};

const caches = new WeakMap<QueryClient, DeviceCache>();

/** The device cache of a signed-in account's query client. */
export function deviceCacheOf(client: QueryClient): DeviceCache | undefined {
  return caches.get(client);
}

/**
 * Gives a query client the device's copy of the server's last answers. A
 * saved query shows that copy as soon as it is asked for and reads the
 * server behind it; an answer that differs from the copy replaces it.
 * `scope` names the account and its server, whose entries no other account
 * sees.
 */
export function attachDeviceCache(
  client: QueryClient,
  scope: string,
  storage: DeviceCacheStorage = deviceCacheStorage(scope),
): DeviceCache {
  let attached = true;
  // What each entry on the device holds, by storage key. A query keeps its
  // data object when a new answer equals it, so an answer that changed
  // nothing is recognised without comparing it and is not written again.
  const held = new Map<string, unknown>();
  const persister = experimental_createQueryPersister<PersistedQuery>({
    storage: {
      getItem: async (key) => {
        if (!attached) return null;
        const text = await storage.getItem(key);
        if (!text) return null;
        let saved: PersistedQuery;
        try {
          saved = JSON.parse(text) as PersistedQuery;
        } catch {
          await storage.removeItem(key);
          return null;
        }
        held.set(key, saved.state.data);
        return saved;
      },
      setItem: (key, saved) => {
        // A request that outlives the account must not write after it is gone.
        if (!attached || held.get(key) === saved.state.data) return;
        held.set(key, saved.state.data);
        return storage.setItem(key, JSON.stringify(saved));
      },
      removeItem: (key) => {
        held.delete(key);
        return storage.removeItem(key);
      },
    },
    // The storage above reads and writes the text itself.
    serialize: (saved) => saved,
    deserialize: (saved) => saved,
    prefix: PERSISTER_KEY_PREFIX,
    buster: CACHE_VERSION,
    maxAge: MAX_AGE_MS,
    // A copy is always followed by the server's answer, whatever the query
    // counts as fresh.
    refetchOnRestore: "always",
    filters: { predicate: (query: Query) => savedOnDevice(query.queryKey) },
  });
  client.getQueryCache().subscribe((event) => {
    if (event.type === "removed")
      held.delete(`${PERSISTER_KEY_PREFIX}-${event.query.queryHash}`);
  });
  const defaults = client.getDefaultOptions();
  client.setDefaultOptions({
    ...defaults,
    queries: { ...defaults.queries, persister: persister.persisterFn as never },
  });
  const cache: DeviceCache = {
    open: () => {
      attached = true;
    },
    close: () => {
      attached = false;
    },
    read: async (queryKey) =>
      savedOnDevice(queryKey)
        ? persister.retrieveQuery(hashKey(queryKey))
        : undefined,
    save: async (queryKey) => {
      if (savedOnDevice(queryKey))
        await persister.persistQueryByKey(queryKey, client);
    },
  };
  caches.set(client, cache);
  return cache;
}
