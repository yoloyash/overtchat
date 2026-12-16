import "server-only";
import {
  routingConfigured,
  ROUTING_TIERS,
  type RoutingDecision,
  type RoutingTier,
} from "@overtchat/shared";
import { getModelConfig, listModelConfigs, modelConfigForUser, type ModelConfigRow } from "@/lib/db/modelConfigs";
import type { CompletedGenerationUsage } from "@/lib/db/chatTurns";
import { cacheDecision, clearDecisionCache, decisionCacheKey, readCachedDecision } from "./cache";
import { classifyTurn } from "./classify";
import { resolveTierModel, type RoutingNeeds } from "./eligibility";
import { heuristicClassification, stabilizeTier } from "./heuristic";
import { getRoutingSettings, routingSettingsKey } from "./settings";
import type { ClassifyRequest, Classification, RoutingFacts } from "./types";

export interface RouteTurnInput {
  userId: string;
  chatId: string | null;
  text: string;
  previousText: string | null;
  images: number;
  files: number;
  toolsAvailable: boolean;
  historyMessages: number;
  continuation: boolean;
  /** The tier of the chat's last classified turn, for step limiting. */
  previousTier: RoutingTier | null;
  /** A `/easy`-style hint. Overrides the classifier for this one message. */
  hint?: RoutingTier;
  signal?: AbortSignal;
  /** Injected in tests so routing runs without a provider. */
  classify?: ClassifyRequest;
}

export interface RouteTurnResult {
  decision: RoutingDecision;
  /** The tier's model, already carrying this user's credential where needed. */
  modelConfig: ModelConfigRow;
  usage: CompletedGenerationUsage | null;
}

/** A rough estimate; it only has to rule out contexts that plainly cannot fit. */
export function estimateInputTokens(facts: { text: string; previousText: string | null; images: number }): number {
  const characters = facts.text.length + (facts.previousText?.length ?? 0);
  return Math.ceil(characters / 4) + facts.images * 1500 + 2000;
}

function factsOf(input: RouteTurnInput): RoutingFacts {
  return {
    text: input.text,
    previousText: input.previousText,
    images: input.images,
    files: input.files,
    toolsAvailable: input.toolsAvailable,
    continuation: input.continuation,
    historyMessages: input.historyMessages,
    estimatedInputTokens: estimateInputTokens(input),
  };
}

function needsOf(facts: RoutingFacts, toolsAvailable: boolean): RoutingNeeds {
  return {
    tools: toolsAvailable,
    vision: facts.images > 0,
    estimatedInputTokens: facts.estimatedInputTokens,
  };
}

/**
 * Classifies one turn and resolves the tier to a model.
 *
 * Returns null — meaning "run the turn exactly as a manual chat would" — when
 * routing is off, unconfigured, or no tier resolves to a model this request
 * can use. A null is never an error; it is the old behavior.
 */
export async function routeTurn(input: RouteTurnInput): Promise<RouteTurnResult | null> {
  const settings = getRoutingSettings(input.userId);
  if (!settings.enabled || !routingConfigured(settings) || !settings.decisionModelConfigId) {
    return null;
  }

  const facts = factsOf(input);
  const needs = needsOf(facts, input.toolsAvailable);
  const models = new Map(
    (await listModelConfigs()).map((row) => [row.id, modelConfigForUser(row, input.userId)] as const),
  );

  const decisionModel = models.get(settings.decisionModelConfigId);
  if (!decisionModel || decisionModel.modelType !== "chat" || !decisionModel.enabled) {
    return null;
  }

  // No configured tier can answer this request at all: skip the classifier
  // rather than paying for a decision that cannot change the turn.
  const anyTierUsable = ROUTING_TIERS.some(
    (tier) =>
      settings.tiers[tier] !== null &&
      resolveTierModel(settings, tier, models, needs, input.userId) !== null,
  );
  if (!anyTierUsable) return null;

  let classification: Classification | null = null;
  let source: RoutingDecision["source"] = "classifier";
  let usage: CompletedGenerationUsage | null = null;
  let latencyMs = 0;

  if (input.hint) {
    classification = {
      tier: input.hint,
      confidence: 1,
      reason: "Chosen by the message's tier hint.",
    };
    source = "user_hint";
  } else {
    const key = decisionCacheKey({
      decisionModelConfigId: decisionModel.id,
      settingsKey: routingSettingsKey(settings),
      text: facts.text,
    });
    classification = readCachedDecision(key);
    if (classification) {
      latencyMs = 0;
    } else if (input.classify) {
      classification = await input.classify({
        facts,
        signal: input.signal ?? new AbortController().signal,
      });
    } else {
      const result = await classifyTurn({
        config: decisionModel,
        facts,
        timeoutMs: settings.decisionTimeoutMs,
        signal: input.signal,
      });
      classification = result.classification;
      usage = result.usage;
      latencyMs = result.latencyMs;
    }
    if (classification) {
      if (latencyMs > 0) cacheDecision(key, classification);
    } else {
      classification = heuristicClassification(facts);
      source = "heuristic";
    }
  }

  const stabilized = stabilizeTier(
    classification.tier,
    input.hint ? null : input.previousTier,
    classification.confidence,
  );
  const chosen = resolveTierModel(
    settings,
    stabilized.tier,
    models,
    needs,
    input.userId,
  );
  if (!chosen) return null;

  const modelConfig = models.get(chosen.modelConfigId) ?? (await getModelConfig(chosen.modelConfigId));
  if (!modelConfig) return null;

  const requested = settings.tiers[stabilized.tier]?.modelConfigId;
  const decision: RoutingDecision = {
    tier: stabilized.tier,
    confidence: classification.confidence,
    reason: stabilized.stepped
      ? `${classification.reason} Kept one step from the previous turn.`
      : classification.reason,
    source,
    decisionModelConfigId: decisionModel.id,
    modelConfigId: chosen.modelConfigId,
    ...(requested && requested !== chosen.modelConfigId
      ? { fallbackFrom: requested }
      : {}),
    latencyMs,
  };
  return { decision, modelConfig: modelConfigForUser(modelConfig, input.userId), usage };
}

/** The tier of the chat's previous turn, read from the last reply's metadata. */
export function previousTierOf(
  messages: readonly { id: string; role: string; metadata?: unknown }[],
  before?: string,
): RoutingTier | null {
  const ordered = before
    ? messages.filter((message) => message.id !== before)
    : messages;
  for (let index = ordered.length - 1; index >= 0; index -= 1) {
    const message = ordered[index];
    if (message.role !== "assistant") continue;
    const routing = (message.metadata as { routing?: { tier?: unknown } } | undefined)?.routing;
    const tier = routing?.tier;
    if (typeof tier === "string" && (ROUTING_TIERS as readonly string[]).includes(tier)) {
      return tier as RoutingTier;
    }
    return null;
  }
  return null;
}

/** Settings changes invalidate both caches; a deleted model must not linger. */
export function resetRoutingCaches(): void {
  clearDecisionCache();
}
