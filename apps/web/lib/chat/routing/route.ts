import "server-only";
import {
  routingConfigured,
  type RouterConfigRow,
  type RouterMessageInput,
  type RoutingDecision,
} from "@overtchat/shared";
import {
  getModelConfig,
  listModelConfigs,
  modelConfigForUser,
  type ModelConfigRow,
} from "@/lib/db/modelConfigs";
import type { CompletedGenerationUsage } from "@/lib/db/chatTurns";
import {
  defaultConditionScorer,
  resolveRouterModel,
} from "./resolve";
import { eligibility, type RoutingNeeds } from "./eligibility";
import { clearRoutingSettingsCache, getRoutingSettings } from "./settings";
import type { ConditionScorer, ConditionScoringOutcome, RoutingFacts } from "./types";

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
  /** The conversation branch as the router sees it. */
  branch?: readonly RouterMessageInput[];
  /** The latest user message; defaults to `text`. */
  latestUserMessage?: RouterMessageInput | null;
  signal?: AbortSignal;
  /** Injected in tests so scoring runs without a provider. */
  scorer?: ConditionScorer;
}

export interface RouteTurnResult {
  decision: RoutingDecision;
  /** The resolved target model, already carrying this user's credential. */
  modelConfig: ModelConfigRow;
  usage: CompletedGenerationUsage | null;
}

/** A rough estimate; it only has to rule out contexts that plainly cannot fit. */
export function estimateInputTokens(facts: {
  text: string;
  previousText: string | null;
  images: number;
}): number {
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

/** Branch used when the caller only passed text and the previous message. */
function branchFromInput(input: RouteTurnInput): RouterMessageInput[] {
  if (input.branch) return [...input.branch];
  const branch: RouterMessageInput[] = [];
  if (input.previousText) {
    branch.push({ role: "user", content: input.previousText });
  }
  if (input.text) branch.push({ role: "user", content: input.text });
  return branch;
}

/**
 * Resolves one turn's model. Every turn resolves fresh: there is no decision
 * cache. Pattern rules, then one condition-scoring call, then the default.
 *
 * Returns null — meaning "run the turn exactly as a manual chat would" — when
 * routing is off, unconfigured, the scoring model is unusable, or the resolved
 * model cannot answer this request. A null is never an error; it is the old
 * behavior for a manual chat.
 */
export async function routeTurn(
  input: RouteTurnInput,
): Promise<RouteTurnResult | null> {
  const settings = getRoutingSettings(input.userId);
  if (
    !settings.enabled ||
    !routingConfigured(settings) ||
    !settings.decisionModelConfigId
  ) {
    return null;
  }

  const facts = factsOf(input);
  const needs = needsOf(facts, input.toolsAvailable);
  const rows = await listModelConfigs();
  const rowsById = new Map<string, ModelConfigRow>();
  const availableModelIds = new Set<string>();
  for (const row of rows) {
    rowsById.set(row.id, row);
    if (eligibility(row, input.userId, needs).eligible) {
      availableModelIds.add(row.id);
    }
  }

  const routerConfig: RouterConfigRow = {
    ...settings,
    userId: input.userId,
  };

  const scoringCapture: { outcome: ConditionScoringOutcome | null } = {
    outcome: null,
  };
  const captureScorer: ConditionScorer = async (request) => {
    const outcome = input.scorer
      ? await input.scorer(request)
      : await defaultConditionScorer(request);
    scoringCapture.outcome = outcome;
    return outcome;
  };

  const resolved = await resolveRouterModel(
    {
      routerConfig,
      branch: branchFromInput(input),
      latestUserMessage: input.latestUserMessage ?? input.text,
      availableModelIds,
      signal: input.signal,
    },
    captureScorer,
  );

  if (!resolved.modelConfigId) return null;
  const targetRow = rowsById.get(resolved.modelConfigId);
  if (!targetRow) return null;

  const decision: RoutingDecision = {
    modelConfigId: resolved.modelConfigId,
    ruleFired: resolved.ruleFired,
    score: resolved.score,
    matchedRuleId: resolved.matchedRuleId,
    reason: resolved.reason,
    decisionModelConfigId: settings.decisionModelConfigId,
    latencyMs: scoringCapture.outcome?.latencyMs ?? 0,
  };
  return {
    decision,
    modelConfig: modelConfigForUser(targetRow, input.userId),
    usage: scoringCapture.outcome?.usage ?? null,
  };
}

/** Kept for callers/tests that reset the settings cache after a change. */
export function resetRoutingCaches(): void {
  clearRoutingSettingsCache();
}

/** Reads the last reply's stored decision, for display/debugging. */
export async function resolvedModelForDecision(
  decision: RoutingDecision,
): Promise<ModelConfigRow | null> {
  const row = await getModelConfig(decision.modelConfigId);
  if (!row || !row.enabled || row.modelType !== "chat" || row.isRouter) return null;
  return row;
}
