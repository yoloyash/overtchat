import {
  experimental_createQueryPersister,
  PERSISTER_KEY_PREFIX,
  type PersistedQuery,
} from "@tanstack/query-persist-client-core";
import {
  hashKey,
  notifyManager,
  type Query,
  type QueryClient,
  type QueryFunctionContext,
  type QueryKey,
} from "@tanstack/react-query";
import {
  deviceCacheStorage,
  MAX_AGE_MS,
  MAX_ENTRY_CHARS,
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
  /**
   * Saves what the client holds for such a query now. False when that is too
   * large to keep, which also drops the copy saved before it.
   */
  save: (queryKey: QueryKey) => Promise<boolean>;
  /** Drops the copy of a query, for something the server no longer has. */
  remove: (queryKey: QueryKey) => Promise<void>;
  /**
   * Whether a query was given the device's copy and the server has not
   * answered since. What it holds may be behind the server's.
   */
  awaitingServer: (queryKey: QueryKey) => boolean;
  /** Calls back when an answer of `awaitingServer` may have changed. */
  subscribe: (listener: () => void) => () => void;
};

const caches = new WeakMap<QueryClient, DeviceCache>();

/** The device cache of a signed-in account's query client. */
export function deviceCacheOf(client: QueryClient): DeviceCache | undefined {
  return caches.get(client);
}

const entryKey = (queryHash: string) => `${PERSISTER_KEY_PREFIX}-${queryHash}`;

/** The chat whose messages an entry holds, when it holds a chat's messages. */
function chatOfMessagesEntry(key: string): string | undefined {
  if (!key.startsWith(`${PERSISTER_KEY_PREFIX}-`)) return undefined;
  try {
    const queryKey: unknown = JSON.parse(key.slice(PERSISTER_KEY_PREFIX.length + 1));
    return Array.isArray(queryKey) &&
      queryKey.length === 3 &&
      queryKey[0] === "chat" &&
      queryKey[2] === "messages" &&
      typeof queryKey[1] === "string"
      ? queryKey[1]
      : undefined;
  } catch {
    return undefined;
  }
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
  // What each entry on the device holds, by entry key. A query keeps its
  // data object when a new answer equals it, so an answer that changed
  // nothing is recognised without comparing it and is not written again.
  const held = new Map<string, unknown>();
  // The entries read from the device that the server has not answered since.
  const unanswered = new Set<string>();
  // Queries whose request to the server has returned and is about to land.
  const answered = new Set<string>();
  // Entries whose held data was too large to write.
  const tooLarge = new Set<string>();
  // Entries removed for good. A request that was already on its way back
  // must not write one again.
  const removed = new Set<string>();
  const listeners = new Set<() => void>();
  const changed = () => listeners.forEach((listener) => listener());

  // Leaves `unanswered` alone: a copy on screen stays one the server has not
  // answered, whatever becomes of its entry.
  const forget = (key: string) => {
    held.delete(key);
    tooLarge.delete(key);
    return storage.removeItem(key);
  };
  /** Writes an entry unless the device already holds this data. */
  const write = async (key: string, saved: PersistedQuery): Promise<boolean> => {
    // A request that outlives the account must not write after it is gone.
    if (!attached || removed.has(key)) return true;
    if (held.get(key) === saved.state.data) return !tooLarge.has(key);
    held.set(key, saved.state.data);
    const text = JSON.stringify(saved);
    if (text.length > MAX_ENTRY_CHARS) {
      // The copy saved before it would show in its place.
      tooLarge.add(key);
      await storage.removeItem(key);
      return false;
    }
    tooLarge.delete(key);
    await storage.setItem(key, text);
    return true;
  };
  /** Drops the saved messages of chats the server no longer lists. */
  const pruneChats = async (chats: unknown) => {
    if (!attached || !Array.isArray(chats)) return;
    const listed = new Set(chats.map((chat: { id?: unknown } | null) => chat?.id));
    for (const key of await storage.keys()) {
      const chat = chatOfMessagesEntry(key);
      if (chat !== undefined && !listed.has(chat)) await forget(key);
    }
  };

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
        unanswered.add(key);
        return saved;
      },
      setItem: (key, saved) => write(key, saved).then(() => undefined),
      // The library drops an entry it will not use, then asks the server.
      removeItem: (key) => {
        if (unanswered.delete(key)) changed();
        return forget(key);
      },
    },
    // The storage above reads and writes the text itself.
    serialize: (saved) => saved,
    deserialize: (saved) => saved,
    prefix: PERSISTER_KEY_PREFIX,
    buster: CACHE_VERSION,
    maxAge: MAX_AGE_MS,
    // The server is asked below.
    refetchOnRestore: false,
    filters: { predicate: (query: Query) => savedOnDevice(query.queryKey) },
  });
  const chatsHash = hashKey(queryKeys.chats());
  const persisterFn = async (
    queryFn: (context: QueryFunctionContext) => unknown,
    context: QueryFunctionContext,
    query: Query,
  ) => {
    let asked = false;
    const data = await persister.persisterFn(
      async (inner: QueryFunctionContext) => {
        asked = true;
        const result = await queryFn(inner);
        answered.add(entryKey(query.queryHash));
        if (query.queryHash === chatsHash) void pruneChats(result);
        return result;
      },
      context,
      query,
    );
    if (!asked && attached) {
      // What came back is the device's copy, so the server is asked next,
      // whatever the query counts as fresh. The library can do this itself
      // but leaves a failed request as an unhandled rejection. Scheduled
      // behind the library's own step, which puts the copy's time on the
      // query once this fetch has ended.
      notifyManager.schedule(() => {
        void query.fetch().catch(() => {});
      });
    }
    return data;
  };
  client.getQueryCache().subscribe((event) => {
    const key = entryKey(event.query.queryHash);
    if (event.type === "removed") {
      held.delete(key);
      tooLarge.delete(key);
      answered.delete(key);
      if (unanswered.delete(key)) changed();
    } else if (
      event.type === "updated" &&
      event.action.type === "success" &&
      // Data set by hand is not the server's answer.
      !event.action.manual &&
      answered.delete(key) &&
      unanswered.delete(key)
    ) {
      // Told only now, with the answer on the query: a listener told earlier
      // would read the copy as the server's.
      changed();
    }
  });
  const defaults = client.getDefaultOptions();
  client.setDefaultOptions({
    ...defaults,
    queries: { ...defaults.queries, persister: persisterFn as never },
  });
  const cache: DeviceCache = {
    open: () => {
      attached = true;
    },
    close: () => {
      attached = false;
    },
    read: async (queryKey) => {
      if (!savedOnDevice(queryKey)) return undefined;
      const data = await persister.retrieveQuery(hashKey(queryKey));
      // Nothing asks the server for a query read this way.
      unanswered.delete(entryKey(hashKey(queryKey)));
      return data;
    },
    save: async (queryKey) => {
      const query = client.getQueryCache().find({ queryKey, exact: true });
      if (!savedOnDevice(queryKey) || !query || query.state.data === undefined)
        return true;
      return write(entryKey(query.queryHash), {
        state: query.state,
        queryKey: query.queryKey,
        queryHash: query.queryHash,
        buster: CACHE_VERSION,
      });
    },
    remove: async (queryKey) => {
      if (!attached || !savedOnDevice(queryKey)) return;
      const key = entryKey(hashKey(queryKey));
      removed.add(key);
      await forget(key);
    },
    awaitingServer: (queryKey) => unanswered.has(entryKey(hashKey(queryKey))),
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  caches.set(client, cache);
  return cache;
}
