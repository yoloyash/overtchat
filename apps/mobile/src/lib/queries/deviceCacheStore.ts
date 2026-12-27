import {
  deleteDatabaseAsync,
  openDatabaseAsync,
  type SQLiteDatabase,
} from "expo-sqlite";

/** One saved value larger than this is not kept: reading it back would cost more than asking the server. */
export const MAX_ENTRY_CHARS = 2 * 1024 * 1024;
/** Everything saved stays under this; the entries saved longest ago go first. */
export const MAX_TOTAL_CHARS = 32 * 1024 * 1024;
/** An entry nobody has refreshed for this long is dropped. */
export const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

const DATABASE = "device-cache.db";

let opened: Promise<SQLiteDatabase | null> | undefined;
/** A clear in progress: the file is not opened again until it is gone. */
let clearing: Promise<void> = Promise.resolve();

/** The cache file, or null on a device where it cannot be opened. */
function database(): Promise<SQLiteDatabase | null> {
  opened ??= clearing
    .then(() => openDatabaseAsync(DATABASE))
    .then(async (db) => {
      try {
        await db.execAsync(
          // A deleted entry is overwritten, not left in the file's free pages.
          "PRAGMA journal_mode = WAL; PRAGMA secure_delete = ON;" +
            "CREATE TABLE IF NOT EXISTS entries (" +
            "scope TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL," +
            " size INTEGER NOT NULL, saved_at INTEGER NOT NULL," +
            " PRIMARY KEY (scope, key)) WITHOUT ROWID;",
        );
      } catch (error) {
        // A file left open could not be deleted when the account signs out.
        await db.closeAsync().catch(() => {});
        throw error;
      }
      return db;
    })
    .catch(() => null);
  return opened;
}

/**
 * Runs one statement against the cache. A cache that fails is a cache that is
 * empty: the caller then reads from the server as it would have without one.
 */
async function run<T>(
  work: (db: SQLiteDatabase) => Promise<T>,
  fallback: T,
): Promise<T> {
  try {
    const db = await database();
    return db ? await work(db) : fallback;
  } catch {
    return fallback;
  }
}

export type DeviceCacheStorage = {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
  removeItem: (key: string) => Promise<void>;
  /** The key of every entry saved. */
  keys: () => Promise<string[]>;
};

/** The saved values of one account on one server. */
export function deviceCacheStorage(scope: string): DeviceCacheStorage {
  const removeItem = (key: string) =>
    run(async (db) => {
      await db.runAsync("DELETE FROM entries WHERE scope = ? AND key = ?", scope, key);
    }, undefined);
  return {
    getItem: (key) =>
      run(async (db) => {
        const row = await db.getFirstAsync<{ value: string }>(
          "SELECT value FROM entries WHERE scope = ? AND key = ?",
          scope,
          key,
        );
        return row?.value ?? null;
      }, null),
    setItem: (key, value) =>
      value.length > MAX_ENTRY_CHARS
        ? removeItem(key)
        : run(async (db) => {
            await db.runAsync(
              "INSERT OR REPLACE INTO entries (scope, key, value, size, saved_at) VALUES (?, ?, ?, ?, ?)",
              scope,
              key,
              value,
              value.length,
              Date.now(),
            );
          }, undefined),
    removeItem,
    keys: () =>
      run(async (db) => {
        const rows = await db.getAllAsync<{ key: string }>(
          "SELECT key FROM entries WHERE scope = ?",
          scope,
        );
        return rows.map((row) => row.key);
      }, []),
  };
}

/**
 * Keeps the cache to the account in use and within its limits: another
 * account's entries go, then old ones, then the ones saved longest ago until
 * the rest fit.
 */
export function trimDeviceCache(scope: string): Promise<void> {
  return run(async (db) => {
    await db.runAsync(
      "DELETE FROM entries WHERE scope != ? OR saved_at < ?",
      scope,
      Date.now() - MAX_AGE_MS,
    );
    const rows = await db.getAllAsync<{ key: string; size: number }>(
      "SELECT key, size FROM entries WHERE scope = ? ORDER BY saved_at DESC",
      scope,
    );
    let total = 0;
    for (const row of rows) {
      total += row.size;
      if (total <= MAX_TOTAL_CHARS) continue;
      await db.runAsync("DELETE FROM entries WHERE scope = ? AND key = ?", scope, row.key);
    }
    // What was deleted is still in the write-ahead log until that is folded
    // back into the file.
    await db.execAsync("PRAGMA wal_checkpoint(TRUNCATE)");
  }, undefined);
}

/**
 * Removes everything saved, for every account, by deleting the file: rows
 * deleted from it would leave their text in the log beside it.
 */
export function clearDeviceCache(): Promise<void> {
  const closing = opened;
  opened = undefined;
  clearing = clearing.then(async () => {
    try {
      await (await closing)?.closeAsync();
    } catch {
      // Already closed, or never opened.
    }
    try {
      await deleteDatabaseAsync(DATABASE);
    } catch {
      // There was no file.
    }
  });
  return clearing;
}
