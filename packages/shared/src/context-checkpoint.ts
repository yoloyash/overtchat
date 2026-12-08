/** Estimated token counts a compaction records for its checkpoint. */
export interface ContextCheckpointStats {
  /** Estimated prompt tokens before the checkpoint replaced history. */
  beforeTokens: number;
  /** Estimated prompt tokens after compaction. */
  afterTokens: number;
  /** The input budget compaction aims to stay within. */
  budgetTokens: number;
}

/**
 * A checkpoint a saved assistant message owns. Version 2 adds the token stats;
 * version 1 checkpoints stay readable and simply show no numbers.
 */
export interface ContextCheckpointSummary {
  version: 1 | 2;
  summary: string;
  boundaryMessageId: string;
  stats?: ContextCheckpointStats;
}

/** Where a checkpoint's marker belongs in the loaded transcript. */
export interface ContextCheckpointMarker {
  checkpoint: ContextCheckpointSummary;
  /** Index of the boundary, or null when it predates the loaded messages. */
  boundaryIndex: number | null;
  /** Index of the assistant message that owns the checkpoint. */
  ownerIndex: number;
  /** Whether the user compacted the context themselves. */
  manual: boolean;
}

type TranscriptMessage = {
  id: string;
  role: string;
  metadata?: unknown;
};

function readStats(value: unknown): ContextCheckpointStats | undefined {
  if (!value || typeof value !== "object") return undefined;
  const stats = value as Record<string, unknown>;
  if (
    typeof stats.beforeTokens !== "number" ||
    !Number.isFinite(stats.beforeTokens) ||
    stats.beforeTokens < 0 ||
    typeof stats.afterTokens !== "number" ||
    !Number.isFinite(stats.afterTokens) ||
    stats.afterTokens < 0 ||
    typeof stats.budgetTokens !== "number" ||
    !Number.isFinite(stats.budgetTokens) ||
    stats.budgetTokens <= 0
  )
    return undefined;
  return {
    beforeTokens: stats.beforeTokens,
    afterTokens: stats.afterTokens,
    budgetTokens: stats.budgetTokens,
  };
}

/** Reads the checkpoint a saved assistant message owns, if it is well formed. */
export function readContextCheckpointMetadata(
  metadata: unknown,
): ContextCheckpointSummary | null {
  const value = (metadata as { contextCheckpoint?: unknown } | undefined)
    ?.contextCheckpoint;
  if (!value || typeof value !== "object") return null;
  const checkpoint = value as Partial<ContextCheckpointSummary> & {
    stats?: unknown;
  };
  if (
    (checkpoint.version !== 1 && checkpoint.version !== 2) ||
    typeof checkpoint.summary !== "string" ||
    !checkpoint.summary.trim() ||
    typeof checkpoint.boundaryMessageId !== "string"
  )
    return null;
  const stats = readStats(checkpoint.stats);
  return {
    version: checkpoint.version,
    summary: checkpoint.summary,
    boundaryMessageId: checkpoint.boundaryMessageId,
    ...(stats ? { stats } : {}),
  };
}

/** The context estimate a saved reply carries, when the server reported one. */
export function readContextTokenEstimate(metadata: unknown): number | null {
  const estimate = (metadata as { contextEstimate?: unknown } | undefined)
    ?.contextEstimate;
  if (!estimate || typeof estimate !== "object") return null;
  const value = (estimate as { estimatedInputTokens?: unknown })
    .estimatedInputTokens;
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : null;
}

/**
 * The checkpoint markers a client can place in a transcript, keyed by the
 * message the card renders before: the checkpoint boundary when the loaded
 * transcript contains it, otherwise the assistant message that owns the
 * checkpoint. A long chat loads only its newest messages, and the card must
 * stay visible even when the boundary is older than them. The server
 * additionally verifies the covered prefix hash when it resumes a chat; a
 * client only needs a place to put the card.
 */
export function contextCheckpointMarkers(
  messages: readonly TranscriptMessage[],
): Map<string, ContextCheckpointMarker> {
  const indexById = new Map<string, number>();
  messages.forEach((message, index) => indexById.set(message.id, index));
  const markers = new Map<string, ContextCheckpointMarker>();
  messages.forEach((message, ownerIndex) => {
    if (message.role !== "assistant") return;
    const checkpoint = readContextCheckpointMetadata(message.metadata);
    if (!checkpoint) return;
    const boundaryIndex = indexById.get(checkpoint.boundaryMessageId);
    let target: string;
    if (boundaryIndex === undefined) {
      target = message.id;
    } else {
      if (
        boundaryIndex < 1 ||
        boundaryIndex >= ownerIndex ||
        messages[boundaryIndex].role !== "user"
      )
        return;
      target = checkpoint.boundaryMessageId;
    }
    const status = (
      message.metadata as { contextStatus?: unknown } | undefined
    )?.contextStatus;
    markers.set(target, {
      checkpoint,
      boundaryIndex: boundaryIndex ?? null,
      ownerIndex,
      manual: status === "manual-compacted",
    });
  });
  return markers;
}
