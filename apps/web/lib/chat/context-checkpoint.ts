import { createHash } from "node:crypto";
import type { UIMessage } from "ai";
import type {
  ContextCheckpointStats,
  ContextCheckpointSummary,
} from "@overtchat/shared";

/**
 * A checkpoint as the server stores it. `stats` is optional so checkpoints
 * written before version 2 keep restoring; they simply show no token numbers.
 */
export interface ContextCheckpoint extends ContextCheckpointSummary {
  prefixHash: string;
}

function prefixHash(messages: UIMessage[]): string {
  const hash = createHash("sha256");
  for (const { id, role, parts } of messages) {
    hash.update(JSON.stringify([id, role, parts]));
  }
  return hash.digest("hex");
}

export function createContextCheckpoint(
  messages: UIMessage[],
  boundaryMessageId: string,
  summary: string,
  stats?: ContextCheckpointStats,
): ContextCheckpoint {
  const boundary = messages.findIndex(
    (message) => message.id === boundaryMessageId,
  );
  if (boundary < 1 || messages[boundary].role !== "user") {
    throw new Error("Invalid context checkpoint boundary");
  }
  return {
    version: 2,
    summary,
    boundaryMessageId,
    prefixHash: prefixHash(messages.slice(0, boundary)),
    ...(stats ? { stats } : {}),
  };
}

/**
 * The checkpoint a message owns and the index of its boundary, when the
 * checkpoint still holds for the messages around it.
 */
function readContextCheckpoint(
  messages: UIMessage[],
  owner: number,
): { checkpoint: ContextCheckpoint; boundary: number } | null {
  const metadata = messages[owner].metadata as
    Record<string, unknown> | undefined;
  const value = metadata?.contextCheckpoint as
    | Partial<ContextCheckpoint>
    | undefined;
  if (
    messages[owner].role !== "assistant" ||
    (value?.version !== 1 && value?.version !== 2) ||
    typeof value.summary !== "string" ||
    !value.summary.trim() ||
    typeof value.boundaryMessageId !== "string" ||
    typeof value.prefixHash !== "string"
  )
    return null;
  const boundary = messages.findIndex(
    (message) => message.id === value.boundaryMessageId,
  );
  if (
    boundary < 1 ||
    boundary > owner ||
    messages[boundary].role !== "user" ||
    prefixHash(messages.slice(0, boundary)) !== value.prefixHash
  )
    return null;
  return { checkpoint: value as ContextCheckpoint, boundary };
}

/** Checkpoints live in assistant metadata; canonical messages are never replaced.
 * Edits/regeneration remove later checkpoints with their messages. The hash also
 * rejects checkpoints whose covered prefix changed in temporary/imported chats.
 */
export function restoreContextCheckpoint(messages: UIMessage[]): {
  messages: UIMessage[];
  checkpoint?: ContextCheckpoint;
} {
  for (let owner = messages.length - 1; owner >= 0; owner--) {
    const found = readContextCheckpoint(messages, owner);
    if (!found) continue;
    return {
      messages: [
        ...messages
          .slice(0, found.boundary)
          .filter((message) => message.role === "system"),
        ...messages.slice(found.boundary),
      ],
      checkpoint: found.checkpoint,
    };
  }
  return { messages };
}

/**
 * A checkpoint names its boundary and hashes the messages before it by ID, so
 * it does not survive a copy as it is. This is the checkpoint the copy of
 * `messages[owner]` owns: `copies` are the same messages in the same order
 * under their new IDs. Nothing when the original did not hold.
 */
export function copyContextCheckpoint(
  messages: UIMessage[],
  copies: UIMessage[],
  owner: number,
): ContextCheckpoint | undefined {
  const found = readContextCheckpoint(messages, owner);
  if (!found) return undefined;
  return createContextCheckpoint(
    copies,
    copies[found.boundary].id,
    found.checkpoint.summary,
    found.checkpoint.stats,
  );
}
