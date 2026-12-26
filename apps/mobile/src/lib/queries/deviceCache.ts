import { experimental_createQueryPersister } from "@tanstack/query-persist-client-core";
import type { Query, QueryClient } from "@tanstack/react-query";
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
 * Whether a query's result is kept on the device. Only what the drawer and a
 * conversation draw from: the lists and a chat's messages. Settings, which
 * can hold credentials, and everything about the session are never written.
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
  return queryKey.length === 3 && root === "chat" && leaf === "messages";
}

/**
 * Gives a query client the device's copy of the server's last answers. A
 * saved query shows that copy as soon as it is asked for and reads the
 * server behind it; each answer from the server replaces the copy. `scope`
 * names the account and its server, whose entries no other account sees.
 * `close` ends the client's use of the cache, for when the account is left.
 */
export function attachDeviceCache(
  client: QueryClient,
  scope: string,
  storage: DeviceCacheStorage = deviceCacheStorage(scope),
): { open: () => void; close: () => void } {
  let attached = true;
  const persister = experimental_createQueryPersister<string>({
    storage: {
      getItem: (key) => (attached ? storage.getItem(key) : null),
      // A request that outlives the account must not write after it is gone.
      setItem: (key, value) => (attached ? storage.setItem(key, value) : undefined),
      removeItem: (key) => storage.removeItem(key),
    },
    buster: CACHE_VERSION,
    maxAge: MAX_AGE_MS,
    filters: { predicate: (query: Query) => savedOnDevice(query.queryKey) },
  });
  const defaults = client.getDefaultOptions();
  client.setDefaultOptions({
    ...defaults,
    queries: { ...defaults.queries, persister: persister.persisterFn as never },
  });
  return {
    open: () => {
      attached = true;
    },
    close: () => {
      attached = false;
    },
  };
}
