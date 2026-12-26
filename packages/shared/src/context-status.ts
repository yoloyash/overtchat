import type { TFunction } from "i18next";

/** Server-emitted progress; transient chunks never replace chat messages. */
export const CONTEXT_STATUS_DATA_TYPE = "data-context-status";
export type ContextStatus =
  | "compacting"
  | "compacted"
  | "manual-compacting"
  | "manual-compacted";

export function isContextStatus(value: unknown): value is ContextStatus {
  return (
    value === "compacting" ||
    value === "compacted" ||
    value === "manual-compacting" ||
    value === "manual-compacted"
  );
}

/** Estimated prompt tokens around a compaction, saved on the reply that ran it. */
export interface ContextCompactionStats {
  beforeTokens: number;
  afterTokens: number;
}

/** What a transcript shows where a reply compacted the context. */
export interface ContextCompactionMarker {
  state: "running" | "auto" | "manual";
  stats?: ContextCompactionStats;
  /** The checkpoint that stands in for older messages from this reply on. */
  summary?: string;
}

function readCompactionStats(value: unknown): ContextCompactionStats | undefined {
  const stats = value as Partial<ContextCompactionStats> | null | undefined;
  const before = stats?.beforeTokens;
  const after = stats?.afterTokens;
  return typeof before === "number" &&
    typeof after === "number" &&
    Number.isFinite(before) &&
    Number.isFinite(after) &&
    after >= 0 &&
    after < before
    ? { beforeTokens: before, afterTokens: after }
    : undefined;
}

/**
 * The compaction marker for one message. `liveStatus` is the status of the
 * reply being streamed, and only the newest message passes it. A reply from a
 * server that saves no token numbers gets the marker without them.
 */
export function contextCompactionMarker(
  metadata: unknown,
  liveStatus?: ContextStatus | null,
): ContextCompactionMarker | null {
  if (liveStatus === "compacting" || liveStatus === "manual-compacting")
    return { state: "running" };
  const saved = metadata as
    | {
        contextStatus?: unknown;
        contextCompaction?: unknown;
        contextCheckpoint?: { summary?: unknown } | null;
      }
    | null
    | undefined;
  const status =
    saved?.contextStatus === "compacted" ||
    saved?.contextStatus === "manual-compacted"
      ? saved.contextStatus
      : liveStatus;
  if (status !== "compacted" && status !== "manual-compacted") return null;
  const stats = readCompactionStats(saved?.contextCompaction);
  const summary = saved?.contextCheckpoint?.summary;
  return {
    state: status === "compacted" ? "auto" : "manual",
    ...(stats ? { stats } : {}),
    ...(typeof summary === "string" && summary.trim()
      ? { summary: summary.trim() }
      : {}),
  };
}

/** The marker's wording, the same as a coding agent's compaction divider. */
export function contextCompactionText(
  marker: ContextCompactionMarker,
  t: TFunction,
  locale: string,
): { label: string; detail: string | null } {
  return {
    label:
      marker.state === "running"
        ? t("agents.compaction.running")
        : marker.state === "auto"
          ? t("agents.compaction.auto")
          : t("agents.compaction.manual"),
    detail: marker.stats
      ? t("agents.compaction.tokensBeforeAfter", {
          before: marker.stats.beforeTokens.toLocaleString(locale),
          after: marker.stats.afterTokens.toLocaleString(locale),
        })
      : null,
  };
}

/** A manual checkpoint is a transcript marker, with no model-authored answer. */
export function isManualCompactionMessage(message: {
  metadata?: unknown;
}): boolean {
  const status = (message.metadata as { contextStatus?: unknown } | undefined)
    ?.contextStatus;
  return status === "manual-compacting" || status === "manual-compacted";
}
