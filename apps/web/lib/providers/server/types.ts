import type { LanguageModelV4 } from "@ai-sdk/provider";
import type { AnthropicProviderOptions } from "@ai-sdk/anthropic";
import type { ChatReasoningLevel, ModelCapabilities } from "@overtchat/shared";
import type { ApiFormat, ProviderId } from "@/lib/providers/catalog";

export interface ProviderConnection {
  providerId: ProviderId;
  apiFormat: ApiFormat;
  baseUrl: string;
  apiKey: string | null | undefined;
  /**
   * Administrator-configured request headers. The registry fills placeholders
   * and adds any app attribution before adapters see them; other callers use
   * `connectionHeaders()`.
   */
  headers?: Record<string, string> | null;
  /** The chat a request belongs to, for the `{{CHAT_ID}}` header placeholder. */
  chatId?: string;
}

export interface ProviderModelConfig extends ProviderConnection {
  model: string;
  providerOptions: Record<string, unknown> | null | undefined;
  /** App capability policy; provider adapters do not infer this from model IDs. */
  toolCallingEnabled?: boolean;
  supportsImageInput?: boolean;
  /** The model's output limit, for transports that must send one. */
  maxOutputTokens?: number;
  /** Resolved model capability: accepts a JSON schema in response_format. */
  supportsStructuredOutput?: boolean;
  /** Per-chat override. Provider adapters decide whether and how to consume it. */
  reasoningLevel?: ChatReasoningLevel;
  /** Administrator-configured request fields for `reasoningLevel`. */
  reasoningRequest?: Record<string, unknown>;
}

export interface ResolvedLanguageModel {
  model: LanguageModelV4;
  providerOptionsKey: string;
  defaultProviderOptions?: Record<string, unknown>;
  /** Extra options only for a request that prefills the final assistant answer. */
  assistantContinuationOptions?: Record<string, unknown>;
  /** Applies explicit per-chat controls after saved provider options merge. */
  transformProviderOptions?: (
    options: Record<string, unknown>,
  ) => Record<string, unknown>;
  promptCacheKind?: "anthropic" | "openai";
  /** The API rejects a request without an output limit. */
  requiresOutputLimit?: boolean;
}

export interface DiscoveredModel {
  id: string;
  contextWindow?: number;
  capabilities?: ModelCapabilities;
}

export interface ModelDiscoveryOptions {
  /** Providers with a separate image listing use it for image models. */
  modelType?: "chat" | "image";
}

export type AnthropicCacheControl = NonNullable<
  AnthropicProviderOptions["cacheControl"]
>;

export type PromptCacheStrategy =
  | { kind: "anthropic"; cacheControl: AnthropicCacheControl }
  | { kind: "openai" };

export interface ProviderAdapter {
  readonly id: ProviderId;
  /** The adapter consumes `reasoningLevel` instead of silently ignoring it. */
  readonly acceptsReasoningLevel?: boolean;
  validateConnection?(connection: ProviderConnection): void;
  validateModelConfig?(config: ProviderModelConfig): void;
  createLanguageModel(config: ProviderModelConfig): ResolvedLanguageModel;
  listModels(
    connection: ProviderConnection,
    options?: ModelDiscoveryOptions,
  ): Promise<DiscoveredModel[]>;
}
