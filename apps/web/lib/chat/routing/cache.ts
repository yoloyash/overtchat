import "server-only";
import { createHash } from "node:crypto";
import type { Classification } from "./types";

const TTL_MS = 10 * 60 * 1000;
const MAX_ENTRIES = 500;

interface Entry {
  classification: Classification;
  expiresAt: number;
}

const entries = new Map<string, Entry>();

/**
 * The decision cache keys on the message text, the decision model, and the
 * settings that produced it. Attachments, tools, and the previous tier are
 * left out: the first two cannot change the tier a model would read, and the
 * previous tier is applied after a hit so a cached answer still follows the
 * conversation's shape.
 */
export function decisionCacheKey(parts: {
  decisionModelConfigId: string;
  settingsKey: string;
  text: string;
}): string {
  return createHash("sha256")
    .update(`${parts.settingsKey}\u0000${parts.decisionModelConfigId}\u0000${parts.text}`)
    .digest("hex");
}

export function readCachedDecision(key: string): Classification | null {
  const entry = entries.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    entries.delete(key);
    return null;
  }
  return entry.classification;
}

export function cacheDecision(key: string, classification: Classification): void {
  if (entries.size >= MAX_ENTRIES) {
    const oldest = entries.keys().next().value;
    if (oldest !== undefined) entries.delete(oldest);
  }
  entries.set(key, { classification, expiresAt: Date.now() + TTL_MS });
}

export function clearDecisionCache(): void {
  entries.clear();
}
