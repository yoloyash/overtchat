import "server-only";
import { generateObject, generateText, type LanguageModelUsage } from "ai";
import { z } from "zod";
import {
  DEFAULT_DECISION_TIMEOUT_MS,
  DEFAULT_ROUTER_SCORING_TEMPERATURE,
  type RouterConditionRule,
  type RouterConfigRow,
  type RouterMessageInput,
} from "@overtchat/shared";
import { estimateGenerationCost } from "@/lib/providers/server/model-cost";
import { resolveModelCapabilities } from "@/lib/providers/server/model-catalog";
import { createConfiguredLanguageModel } from "@/lib/providers/server/registry";
import type { ModelConfigRow } from "@/lib/db/modelConfigs";
import type { CompletedGenerationUsage } from "@/lib/db/chatTurns";
import {
  buildScoringPrompt,
  conditionScoresFromObject,
  parseConditionScores,
} from "./prompt";
import type { ConditionScoringOutcome } from "./types";

const CONDITION_SCORES_SCHEMA = z.object({
  scores: z.array(
    z.object({
      conditionId: z.string(),
      score: z.number().min(0).max(1),
      reason: z.string().optional(),
    }),
  ),
});

const DECISIONS_API_INSTRUCTION =
  "Answer with JSON only, shaped as {\"scores\":[{\"conditionId\":\"<id>\",\"score\":0..1,\"reason\":\"short\"}]}.";

/**
 * Scores every condition once. One model call, using the configured scoring
 * temperature (0 by default), bounded by the configured timeout. The structured-outputs engine asks for a JSON schema;
 * the decisions-api engine asks for JSON in one text completion. Any failure
 * returns `scores: null` so the resolver can fall back to the default model.
 */
export async function scoreConditions({
  config,
  routerConfig,
  branch,
  latestUserMessage,
  conditions,
  timeoutMs = DEFAULT_DECISION_TIMEOUT_MS,
  signal,
}: {
  config: ModelConfigRow;
  routerConfig: RouterConfigRow;
  branch: readonly RouterMessageInput[];
  latestUserMessage: RouterMessageInput | null;
  conditions: readonly RouterConditionRule[];
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<ConditionScoringOutcome> {
  const startedAt = Date.now();
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener("abort", abort, { once: true });
  }
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const capabilities = resolveModelCapabilities(
      config.discoveredCapabilities,
      config.providerId,
      config.model,
      config.reasoningOverride,
    );
    const supportsStructuredOutput = capabilities?.structuredOutput === true;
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
      supportsStructuredOutput,
      reasoningLevel: "default",
    });

    const prompt = buildScoringPrompt({
      routerConfig,
      branch,
      latestUserMessage,
      conditions,
    });
    const engine = routerConfig.scoringEngine ?? "structured_outputs";

    if (engine === "structured_outputs" && supportsStructuredOutput) {
      const result = await generateObject({
        model,
        ...(providerOptions ? { providerOptions } : {}),
        schema: CONDITION_SCORES_SCHEMA,
        schemaName: "condition_scores",
        schemaDescription:
          "One probability from 0 to 1 for each condition, with a short reason.",
        prompt,
        maxOutputTokens: 900,
        temperature:
          routerConfig.scoringTemperature ?? DEFAULT_ROUTER_SCORING_TEMPERATURE,
        seed: routerConfig.scoringSeed ?? 0,
        maxRetries: 0,
        abortSignal: controller.signal,
      });
      const latencyMs = Date.now() - startedAt;
      const usage = toUsage(config, result.usage, result.finishReason);
      const parsed = conditionScoresFromObject(result.object, conditions);
      return {
        scores: parsed?.scores ?? null,
        reasons: parsed?.reasons,
        usage,
        latencyMs,
        error: parsed ? null : "Scoring response did not contain usable condition scores.",
      };
    }

    const result = await generateText({
      model,
      ...(providerOptions ? { providerOptions } : {}),
      prompt: `${prompt}\n\n${DECISIONS_API_INSTRUCTION}`,
      maxOutputTokens: 900,
      temperature:
        routerConfig.scoringTemperature ?? DEFAULT_ROUTER_SCORING_TEMPERATURE,
      seed: routerConfig.scoringSeed ?? 0,
      maxRetries: 0,
      abortSignal: controller.signal,
    });
    const latencyMs = Date.now() - startedAt;
    const usage = toUsage(config, result.usage, result.finishReason);
    const parsed = parseConditionScores(result.text, conditions);
    return {
      scores: parsed?.scores ?? null,
      reasons: parsed?.reasons,
      usage,
      latencyMs,
      error: parsed ? null : "Scoring response did not contain usable condition scores.",
    };
  } catch (error) {
    return {
      scores: null,
      usage: null,
      latencyMs: Date.now() - startedAt,
      error:
        error instanceof Error ? error.message : "Condition scoring failed.",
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
