import { z } from "zod";

/**
 * How a chat picks its model.
 *
 * `manual` runs every turn on the model the person chose. `auto` hands each
 * turn to the server's router, which classifies the request and resolves the
 * tier to a configured model. Auto is a value of the selection, never a
 * second switch beside it.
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

export const ROUTING_TIERS = ["easy", "medium", "hard"] as const;
export type RoutingTier = (typeof ROUTING_TIERS)[number];

export function isRoutingTier(value: unknown): value is RoutingTier {
  return (
    typeof value === "string" &&
    (ROUTING_TIERS as readonly string[]).includes(value)
  );
}

export type RoutingDecisionSource = "classifier" | "heuristic" | "user_hint";

export interface RoutingDecision {
  tier: RoutingTier;
  confidence: number;
  reason: string;
  source: RoutingDecisionSource;
  decisionModelConfigId: string | null;
  modelConfigId: string;
  /** The model the tier named that was ineligible for this request. */
  fallbackFrom?: string;
  latencyMs: number;
}

export const RoutingDecisionSchema = z.object({
  tier: z.enum(ROUTING_TIERS),
  confidence: z.number().min(0).max(1),
  reason: z.string().max(200),
  source: z.enum(["classifier", "heuristic", "user_hint"]),
  decisionModelConfigId: z.string().nullable(),
  modelConfigId: z.string().min(1),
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

export interface RoutingTierModels {
  modelConfigId: string;
  fallbackModelConfigIds: string[];
}

export interface RoutingSettings {
  enabled: boolean;
  decisionModelConfigId: string | null;
  decisionTimeoutMs: number;
  tiers: Record<RoutingTier, RoutingTierModels | null>;
}

export const DEFAULT_DECISION_TIMEOUT_MS = 2500;

export const DEFAULT_ROUTING_SETTINGS: RoutingSettings = {
  enabled: false,
  decisionModelConfigId: null,
  decisionTimeoutMs: DEFAULT_DECISION_TIMEOUT_MS,
  tiers: { easy: null, medium: null, hard: null },
};

const TierModelsSchema = z.object({
  modelConfigId: z.string().min(1),
  fallbackModelConfigIds: z.array(z.string().min(1)).max(8).default([]),
});

/**
 * Stored settings are read leniently: a tier that names no model is left
 * unset rather than throwing, so a deleted model config never makes settings
 * unreadable.
 */
export const RoutingSettingsSchema = z.object({
  enabled: z.boolean().default(false),
  decisionModelConfigId: z.string().min(1).nullable().default(null),
  decisionTimeoutMs: z
    .number()
    .int()
    .min(500)
    .max(15_000)
    .default(DEFAULT_DECISION_TIMEOUT_MS),
  tiers: z
    .object({
      easy: TierModelsSchema.nullable().default(null),
      medium: TierModelsSchema.nullable().default(null),
      hard: TierModelsSchema.nullable().default(null),
    })
    .default({ easy: null, medium: null, hard: null }),
});

/** A fresh copy, so a caller can never mutate the shared default. */
export function defaultRoutingSettings(): RoutingSettings {
  return {
    ...DEFAULT_ROUTING_SETTINGS,
    tiers: { easy: null, medium: null, hard: null },
  };
}

export function parseRoutingSettings(value: unknown): RoutingSettings {
  if (!value || typeof value !== "object") return defaultRoutingSettings();
  const parsed = RoutingSettingsSchema.safeParse(value);
  return parsed.success ? parsed.data : defaultRoutingSettings();
}

/** Auto can run once there is a classifier and at least one tier model. */
export function routingConfigured(settings: RoutingSettings): boolean {
  if (!settings.decisionModelConfigId) return false;
  return ROUTING_TIERS.some((tier) => settings.tiers[tier] !== null);
}

/** What Auto still needs, for the setup prompt in the picker and the panel. */
export function routingMissingParts(settings: RoutingSettings): string[] {
  const missing: string[] = [];
  if (settings.decisionModelConfigId === null) missing.push("decision model");
  if (ROUTING_TIERS.every((tier) => settings.tiers[tier] === null)) {
    missing.push("one tier model");
  }
  return missing;
}

export const TIER_HINT_PREFIXES = ["/easy", "/medium", "/hard"] as const;

export interface TierHint {
  tier: RoutingTier;
  text: string;
}

/**
 * A `/easy`, `/medium`, or `/hard` prefix overrides one message. It is read
 * from the message itself so it survives a client that never learned about it.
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
  return `Auto · ${tierLabel(decision.tier)}`;
}

export function tierLabel(tier: RoutingTier): string {
  return tier[0].toUpperCase() + tier.slice(1);
}
