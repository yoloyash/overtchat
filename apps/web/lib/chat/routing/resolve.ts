import "server-only";
import {
  DEFAULT_DECISION_TIMEOUT_MS,
  DEFAULT_ROUTER_THRESHOLD,
  type RouterConditionRule,
  type RouterConfigRow,
  type RouterMessageInput,
  type RouterPatternRule,
  type RouterResolutionResult,
} from "@overtchat/shared";
import { getModelConfig, modelConfigForUser } from "@/lib/db/modelConfigs";
import { scoreConditions } from "./classify";
import { effectiveThreshold, messageContent, normalizeBranch } from "./prompt";
import type { ConditionScorer, ConditionScoringRequest } from "./types";

export interface ResolveRouterModelInput {
  routerConfig: RouterConfigRow;
  branch: readonly RouterMessageInput[];
  latestUserMessage: RouterMessageInput | null;
  /** Optional: ids the router may choose from. Omit to trust config targets. */
  availableModelIds?: ReadonlySet<string>;
  /** Optional: injected scorer, so tests can score without a provider. */
  scorer?: ConditionScorer;
  signal?: AbortSignal;
}

/** The DB-backed scorer shared by the chat path and the routing tester. */
export const defaultConditionScorer: ConditionScorer = async (
  request: ConditionScoringRequest,
) => {
  const decisionId = request.routerConfig.decisionModelConfigId;
  if (!decisionId) {
    return {
      scores: null,
      usage: null,
      latencyMs: 0,
      error: "No scoring model is configured.",
    };
  }
  const row = await getModelConfig(decisionId);
  if (
    !row ||
    !row.enabled ||
    row.modelType !== "chat" ||
    row.isRouter ||
    row.credentialScope !== "shared"
  ) {
    return {
      scores: null,
      usage: null,
      latencyMs: 0,
      error: `Scoring model ${decisionId} is missing, disabled, or not a shared chat model.`,
    };
  }
  const config = modelConfigForUser(row, request.routerConfig.userId ?? "");
  if (config.apiKey === null) {
    return {
      scores: null,
      usage: null,
      latencyMs: 0,
      error: `Scoring model ${decisionId} has no API key.`,
    };
  }
  return scoreConditions({
    config,
    routerConfig: request.routerConfig,
    branch: request.branch,
    latestUserMessage: request.latestUserMessage,
    conditions: request.conditions,
    timeoutMs:
      request.routerConfig.decisionTimeoutMs ?? DEFAULT_DECISION_TIMEOUT_MS,
    signal: request.signal,
  });
};

function isAvailable(
  id: string | null | undefined,
  available?: ReadonlySet<string>,
): boolean {
  if (!id) return false;
  if (available && !available.has(id)) return false;
  return true;
}

function scopeOf(rule: RouterPatternRule): "latest_user_message" | "conversation_branch" {
  const scope = rule.scope as string | undefined;
  return scope === "conversation_branch" ||
    scope === "branch" ||
    scope === "conversation"
    ? "conversation_branch"
    : "latest_user_message";
}

function defaultResult(
  routerConfig: RouterConfigRow,
  available: ReadonlySet<string> | undefined,
  reason: string,
  score: number | null = null,
): RouterResolutionResult {
  const defaultId = routerConfig.defaultModelConfigId ?? null;
  if (!defaultId) {
    return {
      modelConfigId: null,
      ruleFired: "default",
      score,
      matchedRuleId: null,
      reason: `${reason} No default model is configured.`,
    };
  }
  if (!isAvailable(defaultId, available)) {
    return {
      modelConfigId: null,
      ruleFired: "default",
      score,
      matchedRuleId: null,
      reason: `${reason} Default model ${defaultId} is missing or unavailable.`,
    };
  }
  return {
    modelConfigId: defaultId,
    ruleFired: "default",
    score,
    matchedRuleId: null,
    reason,
  };
}

function formatScore(score: number): string {
  return Number.isInteger(score) ? String(score) : score.toFixed(3);
}

/**
 * Resolves a turn's model: patterns → conditions → default.
 *
 * - Pattern rules run first against the latest user message, or the whole
 *   conversation branch when scoped that way. Case-insensitive regex. The
 *   latest matching pattern wins and no scoring call is made.
 * - If no pattern matched, every condition is scored in one call (temperature
 *   0). The first condition whose score is >= its threshold wins; ties keep
 *   the earlier condition. Scoring runs exactly once.
 * - A matched pattern or condition whose target is missing/unavailable falls
 *   back to the default model. Scoring failure falls back to the default with
 *   a warning. No rule matching uses the default model.
 *
 * `score` is null when no scoring call ran, and the condition score otherwise
 * so borderline values near a threshold stay visible.
 */
export async function resolveRouterModel(
  input: ResolveRouterModelInput,
  scorerOverride?: ConditionScorer,
): Promise<RouterResolutionResult> {
  const { routerConfig } = input;
  const branch = normalizeBranch(input.branch);
  const latest =
    input.latestUserMessage != null
      ? {
          role: "user" as const,
          content: messageContent(input.latestUserMessage),
        }
      : null;
  const available = input.availableModelIds;
  const patterns = routerConfig.patterns ?? routerConfig.routes ?? [];

  // Patterns first. The last matching rule wins; no scoring call.
  let matchedPattern: RouterPatternRule | null = null;
  let matchedScope: "latest_user_message" | "conversation_branch" | null = null;
  for (const rule of patterns) {
    if (!rule || typeof rule.pattern !== "string" || !rule.targetModelConfigId) {
      continue;
    }
    const scope = scopeOf(rule);
    let targetText: string;
    if (scope === "latest_user_message") {
      if (!latest) continue;
      targetText = latest.content;
    } else {
      const messages =
        branch.length > 0 ? branch : latest ? [latest] : [];
      if (messages.length === 0) continue;
      targetText = messages.map((message) => message.content).join("\n");
    }

    let expression: RegExp;
    try {
      expression = new RegExp(rule.pattern, "i");
    } catch {
      continue;
    }
    if (!expression.test(targetText)) continue;
    matchedPattern = rule;
    matchedScope = scope;
  }

  if (matchedPattern && matchedScope) {
    if (!isAvailable(matchedPattern.targetModelConfigId, available)) {
      return defaultResult(
        routerConfig,
        available,
        `Pattern "${matchedPattern.id}" matched but its target model ${matchedPattern.targetModelConfigId} is missing or unavailable; using the default model.`,
      );
    }
    return {
      modelConfigId: matchedPattern.targetModelConfigId,
      ruleFired: "pattern",
      score: null,
      matchedRuleId: matchedPattern.id,
      reason: `Pattern "${matchedPattern.id}" matched the ${
        matchedScope === "conversation_branch"
          ? "conversation branch"
          : "latest user message"
      }.`,
    };
  }

  // Conditions: one scoring call, only when no pattern matched.
  const conditions = routerConfig.conditions ?? [];
  if (conditions.length > 0) {
    const scoreRequest: ConditionScoringRequest = {
      routerConfig,
      branch: input.branch,
      latestUserMessage: input.latestUserMessage,
      conditions,
      signal: input.signal,
    };
    const scorer = input.scorer ?? scorerOverride;
    let outcome;
    try {
      outcome = scorer
        ? await scorer(scoreRequest)
        : await defaultConditionScorer(scoreRequest);
    } catch (error) {
      outcome = {
        scores: null,
        usage: null,
        latencyMs: 0,
        error:
          error instanceof Error ? error.message : "Condition scoring failed.",
      };
    }

    if (!outcome.scores) {
      const error = outcome.error ?? "Scoring returned no usable scores.";
      console.warn(`[routing] ${error} Falling back to the default model.`);
      return defaultResult(
        routerConfig,
        available,
        `Condition scoring failed (${error}); using the default model.`,
      );
    }

    let usableCount = 0;
    let highestScore: number | null = null;
    let best:
      | {
          condition: RouterConditionRule;
          score: number;
          threshold: number;
        }
      | null = null;

    for (const condition of conditions) {
      const raw = outcome.scores[condition.id];
      if (typeof raw !== "number" || !Number.isFinite(raw)) continue;
      usableCount += 1;
      const score = Math.min(1, Math.max(0, raw));
      if (highestScore === null || score > highestScore) {
        highestScore = score;
      }
      const threshold = effectiveThreshold(condition, routerConfig);
      // Inclusive: a score equal to the threshold fires. The first qualifying
      // condition in configured order wins; later higher scores do not override it.
      if (score >= threshold && best === null) {
        best = { condition, score, threshold };
      }
    }

    if (usableCount === 0) {
      const error = "Scoring returned no scores for the configured conditions.";
      console.warn(`[routing] ${error} Falling back to the default model.`);
      return defaultResult(
        routerConfig,
        available,
        `${error} Using the default model.`,
      );
    }

    if (best) {
      if (!isAvailable(best.condition.targetModelConfigId, available)) {
        return defaultResult(
          routerConfig,
          available,
          `Condition "${best.condition.id}" scored ${formatScore(
            best.score,
          )} at threshold ${formatScore(best.threshold)} but its target model ${
            best.condition.targetModelConfigId ?? "(none)"
          } is missing or unavailable; using the default model.`,
          best.score,
        );
      }
      const detail = outcome.reasons?.[best.condition.id];
      return {
        modelConfigId: best.condition.targetModelConfigId,
        ruleFired: "condition",
        score: best.score,
        matchedRuleId: best.condition.id,
        reason: `Condition "${best.condition.id}" scored ${formatScore(
          best.score,
        )} at threshold ${formatScore(best.threshold)}.${detail ? ` ${detail}` : ""}`,
      };
    }

    return defaultResult(
      routerConfig,
      available,
      `No condition reached its threshold (highest score ${formatScore(
        highestScore ?? 0,
      )}); using the default model.`,
      highestScore,
    );
  }

  // No rules matched — default.
  return defaultResult(
    routerConfig,
    available,
    "No pattern or condition matched; using the default model.",
  );
}

/** Threshold used for one condition, exposed for panel labels and tests. */
export function routerThreshold(
  condition: RouterConditionRule,
  routerConfig: RouterConfigRow,
): number {
  return effectiveThreshold(condition, routerConfig);
}

export function defaultRouterThreshold(routerConfig: RouterConfigRow): number {
  return typeof routerConfig.threshold === "number" &&
    Number.isFinite(routerConfig.threshold)
    ? Math.min(1, Math.max(0, routerConfig.threshold))
    : DEFAULT_ROUTER_THRESHOLD;
}
