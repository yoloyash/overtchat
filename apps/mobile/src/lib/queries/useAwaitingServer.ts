import { useSyncExternalStore } from "react";
import { useQueryClient, type QueryKey } from "@tanstack/react-query";
import { deviceCacheOf } from "@/lib/queries/deviceCache";

const never = () => () => {};

/**
 * True while a saved query holds the device's copy and the server has not
 * answered since: it may be behind, so nothing should be built on it that
 * the server's answer could contradict.
 */
export function useAwaitingServer(queryKey: QueryKey): boolean {
  const cache = deviceCacheOf(useQueryClient());
  return useSyncExternalStore(
    cache?.subscribe ?? never,
    () => cache?.awaitingServer(queryKey) ?? false,
  );
}
