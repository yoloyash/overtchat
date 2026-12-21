import { z } from "zod";

/**
 * How a chat picks its model.
 *
 * `manual` runs every turn on the model the person chose. `auto` hands each
 * turn to the server's router, which resolves a model from rules and a default.
 * Auto is a value of the selection, never a second switch beside it.
 */
export const MODEL_SELECTION_MODES = ["manual", "auto"] as const;
export type ModelSelectionMode = (typeof MODEL_SELECTION_MODES)[number];

export type ModelSelection =
  | { mode: "manual"; modelConfigId: string | null }
  | { mode: "auto" };

/** The only place the pair of stored values is interpreted. */
export function modelSelectionOf(chat: {
  modelSelectionMode: string | null;
  modelConfigId: string | null;
}): ModelSelection {
  return chat.modelSelectionMode === "auto"
    ? { mode: "auto" }
    : { mode: "manual", modelConfigId: chat.modelConfigId };
}

export function isModelSelectionMode(
  value: unknown,
): value is ModelSelectionMode {
  return (
    typeof value === "string" &&
    (MODEL_SELECTION_MODES as readonly string[]).includes(value)
  );
}

/** The id of the router's own first-class model config row. */
export const ROUTER_MODEL_CONFIG_ID = "router";

export const ROUTING_TIERS = ["easy", "medium", "hard"] as const;
export type RoutingTier = (typeof ROUTING_TIERS)[number];

export function isRoutingTier(value: unknown): value is RoutingTier {
  return (
    typeof value === "string" &&
    (ROUTING_TIERS as readonly string[]).includes(value)
  );
}

// --- Legacy tier classification shape -------------------------------------
// Kept so older stored settings and clients remain readable. The resolver no
// longer uses tiers; it resolves patterns → conditions → default.

export type RoutingDecisionSource = "classifier" | "heuristic" | "user_hint";

export interface RoutingTierModels {
  modelConfigId: string;
  fallbackModelConfigIds: string[];
}

export const DEFAULT_DECISION_TIMEOUT_MS = 60_000;
/** Upper bound for a configured scoring timeout, in milliseconds. */
export const MAX_DECISION_TIMEOUT_MS = 60_000;
export const DEFAULT_ROUTER_SCORING_TEMPERATURE = 0;

// --- Router rules and contract --------------------------------------------

export const ROUTER_RULE_FIRED_VALUES = [
  "pattern",
  "condition",
  "default",
] as const;
export type RouterRuleFired = (typeof ROUTER_RULE_FIRED_VALUES)[number];

export const ROUTER_RULE_SCOPES = [
  "latest_user_message",
  "conversation_branch",
] as const;
export type RouterRuleScope = (typeof ROUTER_RULE_SCOPES)[number];

/** One conversation message as the router sees it. */
export interface ChatMessage {
  role: "user" | "assistant" | "system";
  content: string;
}

export type RouterMessageInput = ChatMessage | string;

/** A case-insensitive regex rule. Scope defaults to the latest user message. */
export interface RouterPatternRule {
  id: string;
  pattern: string;
  scope?: RouterRuleScope;
  targetModelConfigId: string;
}

/** A plain-language condition scored as a probability from 0 to 1. */
export interface RouterConditionRule {
  id: string;
  text: string;
  threshold?: number;
  targetModelConfigId: string | null;
}

export interface RouterTruncation {
  /** Number of newest messages kept for scoring. */
  maxMessages: number;
  /** Maximum characters kept per message, middle-truncated. */
  maxChars: number;
}

export type RouterScoringEngine = "structured_outputs" | "decisions_api";

export const DEFAULT_ROUTER_TRUNCATION: RouterTruncation = {
  maxMessages: 6,
  maxChars: 2000,
};

export const DEFAULT_ROUTER_PROMPT_TEMPLATE = `You score how strongly each condition applies to the user's request in the conversation below.

Conversation branch (oldest to newest, truncated):
{{history}}

Score every condition separately as a probability from 0 to 1. A higher score means the condition applies more strongly. Answer with JSON containing one score per condition id.`;

export const DEFAULT_ROUTER_CONDITION_ID = "complex-reasoning";
export const DEFAULT_ROUTER_CONDITION_THRESHOLD = 0.2;
export const DEFAULT_ROUTER_THRESHOLD = 0.5;
export const DEFAULT_COMPLEX_REASONING_CONDITION_TEXT =
  "The user is asking for complex reasoning, multi-step analysis, deep problem solving, detailed research, comparison of options, technical deep-dives, high-intellect work, or anything that would clearly benefit from a stronger model.";

export const DEFAULT_ROUTER_CONDITION: RouterConditionRule = {
  id: DEFAULT_ROUTER_CONDITION_ID,
  text: DEFAULT_COMPLEX_REASONING_CONDITION_TEXT,
  threshold: DEFAULT_ROUTER_CONDITION_THRESHOLD,
  targetModelConfigId: null,
};

/**
 * The router's configuration as a row-like object. The resolver reads
 * leniently: missing fields fall back to the shipped defaults, and `routes`
 * is accepted as an alias for `patterns` for callers that name rules routes.
 */
export interface RouterConfigRow {
  id?: string;
  userId?: string;
  enabled?: boolean;
  decisionModelConfigId?: string | null;
  decisionTimeoutMs?: number;
  defaultModelConfigId?: string | null;
  /** General default threshold, 0.5 unless set. */
  threshold?: number;
  patterns?: RouterPatternRule[];
  routes?: RouterPatternRule[];
  conditions?: RouterConditionRule[];
  tiers?: Partial<Record<RoutingTier, RoutingTierModels | null>>;
  promptTemplate?: string;
  truncation?: Partial<RouterTruncation>;
  scoringEngine?: RouterScoringEngine;
  scoringSeed?: number;
  scoringTemperature?: number;
  /** UI-facing switch for routing complex queries to a chosen advanced model. */
  advancedModelEnabled?: boolean;
  /** The model selected for advanced queries; kept while the switch is off. */
  advancedModelConfigId?: string | null;
}

export interface RouterResolutionResult {
  modelConfigId: string | null;
  ruleFired: RouterRuleFired;
  score: number | null;
  matchedRuleId: string | null;
  reason: string;
}

/** The decision recorded on a chat turn and streamed before the first token. */
export interface RoutingDecision {
  modelConfigId: string;
  ruleFired: RouterRuleFired;
  score: number | null;
  matchedRuleId: string | null;
  reason: string;
  decisionModelConfigId: string | null;
  fallbackFrom?: string;
  latencyMs: number;
}

export const RoutingDecisionSchema = z.object({
  modelConfigId: z.string().min(1),
  ruleFired: z.enum(ROUTER_RULE_FIRED_VALUES),
  score: z.number().min(0).max(1).nullable(),
  matchedRuleId: z.string().nullable(),
  reason: z.string().max(400),
  decisionModelConfigId: z.string().nullable(),
  fallbackFrom: z.string().optional(),
  latencyMs: z.number().min(0),
});

export function readRoutingDecision(
  value: unknown,
): RoutingDecision | null {
  const parsed = RoutingDecisionSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** The UI data part carrying a decision before the first token. */
export const ROUTING_DATA_TYPE = "data-routing";

// --- Stored settings -------------------------------------------------------

export interface RoutingSettings extends RouterConfigRow {
  enabled: boolean;
  decisionModelConfigId: string | null;
  decisionTimeoutMs: number;
  tiers: Record<RoutingTier, RoutingTierModels | null>;
  defaultModelConfigId: string | null;
  threshold: number;
  patterns: RouterPatternRule[];
  conditions: RouterConditionRule[];
  promptTemplate: string;
  truncation: RouterTruncation;
  scoringEngine: RouterScoringEngine;
  scoringSeed: number;
  scoringTemperature: number;
  advancedModelEnabled: boolean;
  advancedModelConfigId: string | null;
}

export const DEFAULT_ROUTING_SETTINGS: RoutingSettings = {
  enabled: false,
  decisionModelConfigId: null,
  decisionTimeoutMs: DEFAULT_DECISION_TIMEOUT_MS,
  tiers: { easy: null, medium: null, hard: null },
  defaultModelConfigId: null,
  threshold: DEFAULT_ROUTER_THRESHOLD,
  patterns: [],
  conditions: [DEFAULT_ROUTER_CONDITION],
  promptTemplate: DEFAULT_ROUTER_PROMPT_TEMPLATE,
  truncation: DEFAULT_ROUTER_TRUNCATION,
  scoringEngine: "structured_outputs",
  scoringSeed: 0,
  scoringTemperature: DEFAULT_ROUTER_SCORING_TEMPERATURE,
  advancedModelEnabled: false,
  advancedModelConfigId: null,
};

const TierModelsSchema = z.object({
  modelConfigId: z.string().min(1),
  fallbackModelConfigIds: z.array(z.string().min(1)).max(8).default([]),
});

export const RouterPatternRuleSchema = z.object({
  id: z.string().trim().min(1).max(80),
  pattern: z
    .string()
    .min(1)
    .max(500)
    .refine((value) => {
      try {
        new RegExp(value, "i");
        return true;
      } catch {
        return false;
      }
    }, "Pattern must be a valid regular expression."),
  scope: z.enum(ROUTER_RULE_SCOPES).default("latest_user_message"),
  targetModelConfigId: z.string().min(1),
});

export const RouterConditionRuleSchema = z.object({
  id: z.string().trim().min(1).max(80),
  text: z.string().trim().min(1).max(2000),
  threshold: z.number().min(0).max(1).optional(),
  targetModelConfigId: z.string().min(1).nullable().default(null),
});

export const RouterTruncationSchema = z.object({
  maxMessages: z.number().int().min(1).max(50).default(6),
  maxChars: z.number().int().min(200).max(20000).default(2000),
});

/**
 * Stored settings are read leniently: a tier that names no model is left
 * unset rather than throwing, so a deleted model config never makes settings
 * unreadable. Missing router fields take the shipped defaults.
 */
export const RoutingSettingsSchema = z.object({
  enabled: z.boolean().default(false),
  decisionModelConfigId: z.string().min(1).nullable().default(null),
  decisionTimeoutMs: z
    .number()
    .int()
    .min(500)
    .max(MAX_DECISION_TIMEOUT_MS)
    .default(DEFAULT_DECISION_TIMEOUT_MS),
  tiers: z
    .object({
      easy: TierModelsSchema.nullable().default(null),
      medium: TierModelsSchema.nullable().default(null),
      hard: TierModelsSchema.nullable().default(null),
    })
    .default({ easy: null, medium: null, hard: null }),
  defaultModelConfigId: z.string().min(1).nullable().default(null),
  threshold: z.number().min(0).max(1).default(DEFAULT_ROUTER_THRESHOLD),
  patterns: z.array(RouterPatternRuleSchema).max(50).default([]),
  conditions: z
    .array(RouterConditionRuleSchema)
    .max(50)
    .default([DEFAULT_ROUTER_CONDITION]),
  promptTemplate: z.string().min(1).max(8000).default(DEFAULT_ROUTER_PROMPT_TEMPLATE),
  truncation: RouterTruncationSchema.default(DEFAULT_ROUTER_TRUNCATION),
  scoringEngine: z
    .enum(["structured_outputs", "decisions_api"])
    .default("structured_outputs"),
  scoringSeed: z
    .number()
    .int()
    .min(0)
    .max(2_147_483_647)
    .default(0),
  scoringTemperature: z
    .number()
    .min(0)
    .max(2)
    .default(DEFAULT_ROUTER_SCORING_TEMPERATURE),
  advancedModelEnabled: z.boolean().default(false),
  advancedModelConfigId: z.string().min(1).nullable().default(null),
});

/** A fresh copy, so a caller can never mutate the shared default. */
export function defaultRoutingSettings(): RoutingSettings {
  return {
    ...DEFAULT_ROUTING_SETTINGS,
    tiers: { easy: null, medium: null, hard: null },
    patterns: [],
    conditions: DEFAULT_ROUTING_SETTINGS.conditions.map((condition) => ({
      ...condition,
    })),
    truncation: { ...DEFAULT_ROUTING_SETTINGS.truncation },
  };
}

export function parseRoutingSettings(value: unknown): RoutingSettings {
  if (!value || typeof value !== "object") return defaultRoutingSettings();
  const parsed = RoutingSettingsSchema.safeParse(value);
  return parsed.success ? parsed.data : defaultRoutingSettings();
}

/** Auto can run once there is a scoring model and a default model. */
export function routingConfigured(settings: RouterConfigRow): boolean {
  if (!settings.decisionModelConfigId) return false;
  return Boolean(settings.defaultModelConfigId);
}

/** What Auto still needs, for the setup prompt in the picker and the panel. */
export function routingMissingParts(settings: RouterConfigRow): string[] {
  const missing: string[] = [];
  if (!settings.decisionModelConfigId) missing.push("scoring model");
  if (!settings.defaultModelConfigId) missing.push("default model");
  return missing;
}

export const TIER_HINT_PREFIXES = ["/easy", "/medium", "/hard"] as const;

export interface TierHint {
  tier: RoutingTier;
  text: string;
}

/**
 * A `/easy`, `/medium`, or `/hard` prefix overrides one message. Kept for
 * clients that predate the rule router; the router itself does not read it.
 */
export function readTierHint(text: string): TierHint | null {
  const trimmed = text.trimStart();
  for (const tier of ROUTING_TIERS) {
    const prefix = `/${tier}`;
    if (!trimmed.toLowerCase().startsWith(prefix)) continue;
    const rest = trimmed.slice(prefix.length);
    if (rest.length > 0 && !/^\s/.test(rest)) continue;
    return { tier, text: rest.trimStart() };
  }
  return null;
}

/** A compact one-line label for the chip, built from the decision alone. */
export function routingChipLabel(decision: RoutingDecision): string {
  return `Auto · ${ruleLabel(decision.ruleFired)}`;
}

export function ruleLabel(rule: RouterRuleFired): string {
  return rule[0].toUpperCase() + rule.slice(1);
}

export function tierLabel(tier: RoutingTier): string {
  return tier[0].toUpperCase() + tier.slice(1);
}
