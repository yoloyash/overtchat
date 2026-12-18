import type {
  RouterConfigRow,
  RouterConditionRule,
  RouterMessageInput,
  RouterRuleFired,
  RouterResolutionResult,
} from "@overtchat/shared";
import type { CompletedGenerationUsage } from "@/lib/db/chatTurns";

/**
 * What the router is allowed to look at.
 *
 * The facts are deliberately small: the text of the message being answered,
 * the message before it, whether attachments came with it, and whether tools
 * are available this turn. Anything a person chose by hand stays out of the
 * scoring model's view unless it is part of the conversation branch.
 */
export interface RoutingFacts {
  /** The message being answered. */
  text: string;
  /** The user message before it, when one exists and the turn continues it. */
  previousText: string | null;
  images: number;
  files: number;
  toolsAvailable: boolean;
  continuation: boolean;
  historyMessages: number;
  /** A rough input-token estimate, used only to rule out small contexts. */
  estimatedInputTokens: number;
}

/** One condition's score from a single scoring call. */
export interface ConditionScore {
  conditionId: string;
  score: number;
  reason?: string;
}

/**
 * The outcome of one scoring call. `scores` is null when the call failed or
 * returned nothing usable; scoring failure falls back to the default model
 * rather than failing the turn.
 */
export interface ConditionScoringOutcome {
  scores: Record<string, number> | null;
  reasons?: Record<string, string>;
  usage: CompletedGenerationUsage | null;
  latencyMs: number;
  error: string | null;
}

/** What the resolver hands the scorer for one scoring call. */
export interface ConditionScoringRequest {
  routerConfig: RouterConfigRow;
  branch: readonly RouterMessageInput[];
  latestUserMessage: RouterMessageInput | null;
  conditions: readonly RouterConditionRule[];
  signal?: AbortSignal;
}

/** Injected so tests can score conditions without a provider. */
export type ConditionScorer = (
  input: ConditionScoringRequest,
) => Promise<ConditionScoringOutcome>;

export type { RouterResolutionResult, RouterRuleFired };
