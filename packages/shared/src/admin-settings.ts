import type { ModelCapabilities, ModelReasoningLevel } from "./models";
import type { ProviderId, ApiFormat } from "./provider-catalog";

export type ReasoningRequestFields = Record<string, unknown>;

/**
 * Administrator-declared thinking levels for an OpenAI-compatible local model.
 * Each level's fields are merged into the Chat Completions body as a JSON Merge
 * Patch (RFC 7396). An empty `requests` object hides the thinking selector.
 */
export interface ReasoningOverride {
  /** Level the server applies when no thinking field is sent. */
  defaultLevel?: ModelReasoningLevel;
  requests: Partial<Record<ModelReasoningLevel, ReasoningRequestFields>>;
}

export interface ModelPricing {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

export interface CatalogModelPricing extends ModelPricing {
  tiered: boolean;
}

/**
 * Who a model's connection belongs to. `shared`: one base URL and key for
 * everyone. `user`: each person may have their own key and base URL, set by
 * an administrator; whatever they have not set falls back to the model's own.
 */
export const MODEL_CREDENTIAL_SCOPES = ["shared", "user"] as const;
export type ModelCredentialScope = (typeof MODEL_CREDENTIAL_SCOPES)[number];

/** Sends a turn to `modelConfigId` when `pattern` matches the conversation. */
export interface ModelRouterPattern {
  /** A regular expression, matched without regard to case. */
  pattern: string;
  modelConfigId: string;
}

/** Sends a turn to `modelConfigId` when the scoring model finds `condition` likely. */
export interface ModelRouterCondition {
  /** The condition in plain language. */
  condition: string;
  modelConfigId: string;
}

export interface ModelRouterScoring {
  /** The chat model that scores the conditions. */
  modelConfigId: string;
  /** How likely a condition must be to win, from 0 to 1. */
  threshold: number;
}

/**
 * How a router picks a model for a turn: the first pattern that matches, then
 * the likeliest condition if it reaches the threshold, then the default.
 */
export interface ModelRouterConfig {
  patterns: ModelRouterPattern[];
  conditions: ModelRouterCondition[];
  defaultModelConfigId: string;
  /** Null when there are no conditions to score. */
  scoring: ModelRouterScoring | null;
}

export const DEFAULT_MODEL_ROUTER_THRESHOLD = 0.5;

/** What an administrator saves for a router. */
export interface ModelRouterInput {
  label: string;
  enabled: boolean;
  router: ModelRouterConfig;
}

/** Admin-facing model config DTO. Includes secrets and provider options for editing. */
export interface AdminModelConfig {
  modelType: "chat" | "image";
  id: string;
  label: string;
  providerId: ProviderId;
  /** Label for clients that do not know `providerId`. Absent on older servers. */
  displayProvider?: string;
  apiFormat: ApiFormat;
  baseUrl: string;
  apiKey: string | null;
  /**
   * Extra headers sent with every request to this connection. Absent on
   * servers that predate them; omit on save to keep the stored headers.
   */
  headers?: Record<string, string> | null;
  /** Last model configuration update, in milliseconds since epoch. */
  updatedAt: number;
  model: string;
  pricing: ModelPricing | null;
  /** Exact models.dev base rates for admin UI guidance. */
  catalogPricing: CatalogModelPricing | null;
  /** Explicit administrator override. */
  contextWindow: number | null;
  /** Last limit reported by model discovery. */
  discoveredContextWindow: number | null;
  /** Last capabilities explicitly reported by model discovery. */
  discoveredCapabilities: ModelCapabilities | null;
  /** Effective override, discovered, or catalog value for admin UI guidance. */
  resolvedContextWindow?: number;
  /** Runtime fields with exact-catalog fallback for admin UI guidance. */
  resolvedCapabilities?: ModelCapabilities;
  /** Null follows the catalog or saved detection; survives re-detection. */
  reasoningOverride: ReasoningOverride | null;
  systemPrompt: string | null;
  providerOptions: Record<string, unknown> | null;
  toolCallingEnabled: boolean;
  enabled: boolean;
  taskModel: boolean;
  /**
   * Marked as the default image model. Absent on servers that allow one
   * enabled image model; read the default through `defaultImageModel`.
   */
  imageDefault?: boolean;
  /**
   * On a chat model: the image model its chats create with, or null for the
   * default. Absent on servers that predate it; omit on save to keep it.
   */
  imageModelId?: string | null;
  /** Absent on servers that predate per-user credentials; treat as `shared`. */
  credentialScope?: ModelCredentialScope;
  /**
   * Set on a router, whose connection fields are placeholders. Routers are
   * listed only for a client that asks for them.
   */
  router?: ModelRouterConfig;
  sortOrder: number;
}

/**
 * The image model chats use when nothing else names one: the marked model
 * while it is enabled, else the first enabled image model in list order.
 */
export function defaultImageModel<
  T extends Pick<AdminModelConfig, "modelType" | "enabled" | "imageDefault">,
>(models: readonly T[]): T | undefined {
  const enabled = models.filter(
    (model) => model.modelType === "image" && model.enabled,
  );
  return enabled.find((model) => model.imageDefault) ?? enabled[0];
}

export interface SettingsUser {
  id: string;
  name: string;
  email: string;
  role?: string | null;
  createdAt: string | Date;
}
export type CapabilityId = "search" | "tts" | "stt";
export interface AdminServerCapability {
  id: CapabilityId;
  provider: string;
  bundledInstalled: boolean;
  baseUrl: string | null;
  apiKey: string | null;
  apiKeySet: boolean;
  model: string | null;
  voice: string | null;
  configured: boolean;
}
export interface AvailableMcpServer {
  id: string;
  name: string;
  enabled: boolean;
}
