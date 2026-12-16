import "server-only";
import { generateText, type LanguageModelUsage } from "ai";
import { estimateGenerationCost } from "@/lib/providers/server/model-cost";
import { createConfiguredLanguageModel } from "@/lib/providers/server/registry";
import type { ModelConfigRow } from "@/lib/db/modelConfigs";
import type { CompletedGenerationUsage } from "@/lib/db/chatTurns";
import { buildClassifierPrompt, parseClassification, ROUTING_INSTRUCTIONS } from "./prompt";
import type { ClassifyRequest, Classification, RoutingFacts } from "./types";

export interface ClassifyTurnResult {
  classification: Classification | null;
  usage: CompletedGenerationUsage | null;
  latencyMs: number;
  error: string | null;
}

/**
 * Runs the decision model once for one turn.
 *
 * The call is bounded by the caller's timeout and capped at a handful of
 * tokens: a classifier that answers slowly must not hold the turn open, and a
 * classifier that answers verbosely is still parsed from its JSON.
 */
export async function classifyTurn({
  config,
  facts,
  timeoutMs,
  signal,
}: {
  config: ModelConfigRow;
  facts: RoutingFacts;
  timeoutMs: number;
  signal?: AbortSignal;
}): Promise<ClassifyTurnResult> {
  const startedAt = Date.now();
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener("abort", abort, { once: true });
  }
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const { model, providerOptions } = createConfiguredLanguageModel({
      providerId: config.providerId,
      apiFormat: config.apiFormat,
      baseUrl: config.baseUrl,
      apiKey: config.apiKey,
      headers: config.headers,
      model: config.model,
      providerOptions: config.providerOptions,
      toolCallingEnabled: false,
      supportsImageInput: false,
      reasoningLevel: "default",
    });
    const result = await generateText({
      model,
      ...(providerOptions ? { providerOptions } : {}),
      instructions: ROUTING_INSTRUCTIONS,
      prompt: buildClassifierPrompt(facts),
      maxOutputTokens: 160,
      temperature: 0,
      abortSignal: controller.signal,
    });
    const latencyMs = Date.now() - startedAt;
    const usage = toUsage(config, result.usage, result.finishReason);
    return {
      classification: parseClassification(result.text),
      usage,
      latencyMs,
      error: null,
    };
  } catch (error) {
    return {
      classification: null,
      usage: null,
      latencyMs: Date.now() - startedAt,
      error: error instanceof Error ? error.message : "Classifier failed.",
    };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}

function toUsage(
  config: ModelConfigRow,
  usage: LanguageModelUsage,
  finishReason: string,
): CompletedGenerationUsage {
  const cost = estimateGenerationCost({
    providerId: config.providerId,
    model: config.model,
    usage,
    pricing: config.pricing,
  });
  return {
    occurredAt: new Date(),
    providerId: config.providerId,
    model: config.model,
    inputTokens: usage.inputTokens,
    uncachedInputTokens: usage.inputTokenDetails?.noCacheTokens,
    outputTokens: usage.outputTokens,
    cacheReadTokens: usage.inputTokenDetails?.cacheReadTokens,
    cacheWriteTokens: usage.inputTokenDetails?.cacheWriteTokens,
    totalTokens: usage.totalTokens,
    finishReason,
    ...(cost ?? {}),
  };
}

/** Exposed for the routing panel's test box, which calls one model once. */
export function classifierFor(config: ModelConfigRow): ClassifyRequest {
  return async ({ facts, signal }) => {
    const result = await classifyTurn({
      config,
      facts,
      timeoutMs: 8000,
      signal,
    });
    return result.classification;
  };
}
