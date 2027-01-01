"use client";

import { useCallback, useSyncExternalStore } from "react";
import type { AgentWorkspaceChangesCompare } from "@overtchat/agent-bridge";

const DEFAULT_COMPARISON: AgentWorkspaceChangesCompare = "all";

// Kept for as long as the page is open, so a workspace's Changes list comes
// back on the comparison it was left on.
const chosen = new Map<string, AgentWorkspaceChangesCompare>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The comparison a workspace's Changes list shows: all changes until another is chosen. */
export function workspaceChangesComparison(
  workspaceId: string,
): AgentWorkspaceChangesCompare {
  return chosen.get(workspaceId) ?? DEFAULT_COMPARISON;
}

export function chooseWorkspaceChangesComparison(
  workspaceId: string,
  compare: AgentWorkspaceChangesCompare,
): void {
  if (workspaceChangesComparison(workspaceId) === compare) return;
  chosen.set(workspaceId, compare);
  for (const listener of listeners) listener();
}

export function resetWorkspaceChangesComparisons(): void {
  chosen.clear();
  for (const listener of listeners) listener();
}

export function useWorkspaceChangesComparison(
  workspaceId: string,
): [
  AgentWorkspaceChangesCompare,
  (compare: AgentWorkspaceChangesCompare) => void,
] {
  const compare = useSyncExternalStore(
    subscribe,
    () => workspaceChangesComparison(workspaceId),
    () => DEFAULT_COMPARISON,
  );
  const choose = useCallback(
    (next: AgentWorkspaceChangesCompare) =>
      chooseWorkspaceChangesComparison(workspaceId, next),
    [workspaceId],
  );
  return [compare, choose];
}
