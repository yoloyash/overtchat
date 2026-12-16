import "server-only";
import { ROUTING_TIERS, type RoutingTier, type RoutingSettings } from "@overtchat/shared";
import type { ModelConfigRow } from "@/lib/db/modelConfigs";
import { getModelUserCredential } from "@/lib/db/modelConfigs";
import { resolveModelCapabilities, resolveModelContextWindow } from "@/lib/providers/server/model-catalog";

export interface RoutingNeeds {
  tools: boolean;
  vision: boolean;
  estimatedInputTokens: number;
}

/**
 * Whether a model can answer this request at all. The router only ever chooses
 * from models that pass this check, so a tier pointing at a model that cannot
 * take images, call tools, or hold the conversation is skipped rather than
 * chosen and then failing.
 */
export function eligibility(
  row: ModelConfigRow,
  userId: string,
  needs: RoutingNeeds,
): { eligible: true } | { eligible: false; reason: string } {
  if (!row.enabled) return { eligible: false, reason: "disabled" };
  if (row.modelType !== "chat") return { eligible: false, reason: "not a chat model" };
  if (row.credentialScope === "user" && !getModelUserCredential(row.id, userId)) {
    return { eligible: false, reason: "no key" };
  }
  if (needs.tools && row.toolCallingEnabled === false) {
    return { eligible: false, reason: "no tools" };
  }
  const capabilities = resolveModelCapabilities(
    row.discoveredCapabilities,
    row.providerId,
    row.model,
    row.reasoningOverride,
  );
  if (needs.vision && !capabilities?.inputModalities?.includes("image")) {
    return { eligible: false, reason: "no vision" };
  }
  const contextWindow = resolveModelContextWindow(
    row.contextWindow,
    row.discoveredContextWindow,
    row.providerId,
    row.model,
  );
  if (
    typeof contextWindow === "number" &&
    contextWindow < needs.estimatedInputTokens + 8192
  ) {
    return { eligible: false, reason: "context too small" };
  }
  return { eligible: true };
}

/** Hard falls to medium, easy climbs to medium; the middle is always chosen. */
const TIER_ORDER: readonly RoutingTier[] = ["easy", "medium", "hard"];

export interface TierModelChoice {
  modelConfigId: string;
  requestedModelConfigId: string;
  fallbackTier: RoutingTier | null;
  skipped: string[];
}

/**
 * Resolves a tier to a model, walking the tier's own fallbacks and then the
 * neighbouring tiers. The tier the classifier chose is kept in `fallbackTier`
 * so the decision can say what it wanted rather than what it got.
 */
export function resolveTierModel(
  settings: RoutingSettings,
  tier: RoutingTier,
  models: ReadonlyMap<string, ModelConfigRow>,
  needs: RoutingNeeds,
  userId: string,
): TierModelChoice | null {
  const skipped: string[] = [];
  const startIndex = TIER_ORDER.indexOf(tier);
  // The requested tier first, then the neighbours, nearest first: a hard tier
  // that cannot answer falls to medium, and easy climbs to it the same way.
  const searchOrder = [
    tier,
    ...TIER_ORDER.filter((t) => t !== tier && settings.tiers[t] !== null).sort(
      (a, b) =>
        Math.abs(TIER_ORDER.indexOf(a) - startIndex) -
        Math.abs(TIER_ORDER.indexOf(b) - startIndex),
    ),
  ].filter((t) => settings.tiers[t] !== null);

  for (const candidateTier of searchOrder) {
    const entry = settings.tiers[candidateTier];
    if (!entry) continue;
    for (const id of [entry.modelConfigId, ...entry.fallbackModelConfigIds]) {
      const row = models.get(id);
      if (!row) {
        skipped.push(`${id} is missing`);
        continue;
      }
      const check = eligibility(row, userId, needs);
      if (check.eligible === false) {
        skipped.push(`${id} skipped: ${check.reason}`);
        continue;
      }
      return {
        modelConfigId: id,
        requestedModelConfigId: entry.modelConfigId,
        fallbackTier: candidateTier === tier ? null : candidateTier,
        skipped,
      };
    }
  }
  return null;
}
