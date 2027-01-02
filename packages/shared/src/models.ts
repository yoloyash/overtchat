export const MODEL_BRAND_ICON_IDS = [
  "anthropic",
  "bedrock",
  "bytedance",
  "claude",
  "cohere",
  "deepseek",
  "gemini",
  "gemma",
  "grok",
  "groq",
  "hunyuan",
  "ibm",
  "kimi",
  "ling",
  "liquid",
  "llamacpp",
  "longcat",
  "meta",
  "microsoft",
  "minimax",
  "mistral",
  "nova",
  "nvidia",
  "ollama",
  "openai",
  "openrouter",
  "perplexity",
  "poolside",
  "qwen",
  "sakana",
  "sglang",
  "stepfun",
  "upstage",
  "vllm",
  "xiaomimimo",
  "zai",
] as const;

export type ModelBrandIconId = (typeof MODEL_BRAND_ICON_IDS)[number];

export const REASONING_EFFORTS = [
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
] as const;

export type ReasoningEffort = (typeof REASONING_EFFORTS)[number];
export type ModelReasoningLevel = "off" | "on" | ReasoningEffort;

export interface ModelReasoningControls {
  /** The runtime can render a distinct non-reasoning prompt. */
  toggle: boolean;
  /** Explicit level whose rendered prompt matches an omitted override. */
  defaultLevel: ModelReasoningLevel;
  /** Distinct effort behaviors accepted by the loaded chat template. */
  efforts?: ReasoningEffort[];
}

/**
 * Capabilities reported by a provider/runtime or supplied by the exact
 * vendored model catalog. Missing fields are unknown, not false.
 */
export interface ModelCapabilities {
  maxInputTokens?: number;
  maxOutputTokens?: number;
  inputModalities?: string[];
  outputModalities?: string[];
  attachment?: boolean;
  toolCalling?: boolean;
  reasoning?: boolean;
  reasoningControls?: ModelReasoningControls;
  structuredOutput?: boolean;
  temperature?: boolean;
}

export interface PublicModelConfig {
  id: string;
  label: string;
  displayProvider: string;
  providerIconId?: ModelBrandIconId;
  modelIconId?: ModelBrandIconId;
  model: string;
  contextWindow?: number;
  capabilities?: ModelCapabilities;
  hasProviderOptions: boolean;
  toolCallingEnabled: boolean;
  /** A router: it sends each turn to one of the models behind it. */
  isRouter?: boolean;
  /**
   * The image model this model's chats create with unless one is picked in
   * the chat. Absent when it follows the default.
   */
  imageModelId?: string;
}

/** Treat older servers that omit the capability as tool-capable. */
export function modelSupportsToolCalling(
  model:
    | Partial<Pick<PublicModelConfig, "toolCallingEnabled">>
    | null
    | undefined,
): boolean {
  return Boolean(model && model.toolCallingEnabled !== false);
}
