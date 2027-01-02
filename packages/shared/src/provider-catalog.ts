import type { TFunction } from "i18next";
import type { ModelBrandIconId } from "./models";

export const PROVIDER_IDS = [
  "openai",
  "anthropic",
  "google",
  "deepseek",
  "bedrock",
  "openrouter",
  "synthetic",
  "vllm",
  "llamacpp",
  "sglang",
  "ollamacloud",
  "aiapinetwork",
  "custom",
] as const;

export type ProviderId = (typeof PROVIDER_IDS)[number];

export const API_FORMAT_IDS = [
  "auto",
  "openai-chat",
  "openai-images",
  "openai-responses",
  "anthropic-messages",
] as const;

export type ApiFormat = (typeof API_FORMAT_IDS)[number];
export type ExplicitApiFormat = Exclude<ApiFormat, "auto">;

export interface ProviderDefinition {
  id: ProviderId;
  label: string;
  iconId: ModelBrandIconId | null;
  defaultBaseUrl: string;
  defaultApiFormat: ApiFormat;
  modelPlaceholder: string;
  requiresApiKey: boolean;
  localRuntime?: boolean;
}

export const PROVIDERS: Record<ProviderId, ProviderDefinition> = {
  openai: {
    id: "openai",
    label: "OpenAI",
    iconId: "openai",
    defaultBaseUrl: "https://api.openai.com/v1",
    defaultApiFormat: "auto",
    modelPlaceholder: "gpt-4o-mini",
    requiresApiKey: true,
  },
  anthropic: {
    id: "anthropic",
    label: "Anthropic",
    iconId: "anthropic",
    defaultBaseUrl: "https://api.anthropic.com/v1",
    defaultApiFormat: "auto",
    modelPlaceholder: "claude-sonnet-4-6",
    requiresApiKey: true,
  },
  google: {
    id: "google",
    label: "Google Gemini",
    iconId: "gemini",
    defaultBaseUrl: "https://generativelanguage.googleapis.com/v1beta",
    defaultApiFormat: "auto",
    modelPlaceholder: "gemini-2.5-flash",
    requiresApiKey: true,
  },
  deepseek: {
    id: "deepseek",
    label: "DeepSeek",
    iconId: "deepseek",
    defaultBaseUrl: "https://api.deepseek.com",
    defaultApiFormat: "auto",
    modelPlaceholder: "deepseek-v4-flash",
    requiresApiKey: true,
  },
  bedrock: {
    id: "bedrock",
    label: "Amazon Bedrock",
    iconId: "bedrock",
    defaultBaseUrl: "https://bedrock-mantle.us-east-1.api.aws/v1",
    defaultApiFormat: "auto",
    modelPlaceholder: "openai.gpt-5.6-terra",
    requiresApiKey: true,
  },
  openrouter: {
    id: "openrouter",
    label: "OpenRouter",
    iconId: "openrouter",
    defaultBaseUrl: "https://openrouter.ai/api/v1",
    defaultApiFormat: "auto",
    modelPlaceholder: "openai/gpt-5-mini",
    requiresApiKey: true,
  },
  synthetic: {
    id: "synthetic",
    label: "Synthetic",
    iconId: null,
    defaultBaseUrl: "https://api.synthetic.new/openai/v1",
    defaultApiFormat: "auto",
    modelPlaceholder: "hf:zai-org/GLM-5.3",
    requiresApiKey: true,
  },
  vllm: {
    id: "vllm",
    label: "vLLM",
    iconId: "vllm",
    defaultBaseUrl: "http://localhost:8000/v1",
    defaultApiFormat: "auto",
    modelPlaceholder: "model-id",
    requiresApiKey: false,
    localRuntime: true,
  },
  llamacpp: {
    id: "llamacpp",
    label: "llama.cpp",
    iconId: "llamacpp",
    defaultBaseUrl: "http://localhost:8080/v1",
    defaultApiFormat: "auto",
    modelPlaceholder: "model-id",
    requiresApiKey: false,
    localRuntime: true,
  },
  sglang: {
    id: "sglang",
    label: "SGLang",
    iconId: "sglang",
    defaultBaseUrl: "http://localhost:30000/v1",
    defaultApiFormat: "auto",
    modelPlaceholder: "model-id",
    requiresApiKey: false,
    localRuntime: true,
  },
  ollamacloud: {
    id: "ollamacloud",
    label: "Ollama Cloud",
    iconId: "ollama",
    defaultBaseUrl: "https://ollama.com/v1",
    defaultApiFormat: "auto",
    modelPlaceholder: "gpt-oss:120b",
    requiresApiKey: true,
  },
  aiapinetwork: {
    id: "aiapinetwork",
    label: "AI API (aiapi.network)",
    iconId: null,
    defaultBaseUrl: "https://api.aiapi.network/v1",
    defaultApiFormat: "auto",
    modelPlaceholder: "deepseek-v4.1-flash",
    requiresApiKey: true,
  },
  custom: {
    id: "custom",
    label: "Custom",
    iconId: null,
    defaultBaseUrl: "",
    defaultApiFormat: "openai-chat",
    modelPlaceholder: "model-id",
    requiresApiKey: false,
  },
};

export function providerDisplayLabel(
  providerId: ProviderId,
  t: TFunction,
): string {
  return providerId === "custom"
    ? t("models.providers.custom")
    : PROVIDERS[providerId].label;
}

const API_FORMAT_DESCRIPTION_KEYS = {
  "openai-images": "models.connection.apiFormatDescriptions.openai-images",
  "openai-chat": "models.connection.apiFormatDescriptions.openai-chat",
  "openai-responses": "models.connection.apiFormatDescriptions.openai-responses",
  "anthropic-messages":
    "models.connection.apiFormatDescriptions.anthropic-messages",
} as const;

export const API_FORMATS: Record<
  ExplicitApiFormat,
  { id: ExplicitApiFormat; label: string }
> = {
  "openai-images": {
    id: "openai-images",
    label: "OpenAI Images",
  },
  "openai-chat": {
    id: "openai-chat",
    label: "OpenAI Chat Completions",
  },
  "openai-responses": {
    id: "openai-responses",
    label: "OpenAI Responses",
  },
  "anthropic-messages": {
    id: "anthropic-messages",
    label: "Anthropic Messages",
  },
};

export function apiFormatDescription(
  format: ExplicitApiFormat,
  t: TFunction,
): string {
  return t(API_FORMAT_DESCRIPTION_KEYS[format]);
}

export const EXPLICIT_API_FORMAT_IDS = Object.keys(
  API_FORMATS,
) as ExplicitApiFormat[];
export function getProvider(providerId: ProviderId): ProviderDefinition {
  return PROVIDERS[providerId];
}

export function isProviderId(value: string): value is ProviderId {
  return (PROVIDER_IDS as readonly string[]).includes(value);
}

/** Looks up a provider ID that may come from a newer server. */
export function findProvider(providerId: string): ProviderDefinition | undefined {
  return isProviderId(providerId) ? PROVIDERS[providerId] : undefined;
}

export function modelIconForModel(model: string): ModelBrandIconId | null {
  const normalized = model.toLowerCase();

  if (/\bclaude\b/.test(normalized)) return "claude";
  if (normalized.includes("anthropic")) return "anthropic";
  if (
    normalized.includes("gemini") ||
    /\b(?:lyria|imagen|veo)-\d/.test(normalized) ||
    /^(?:[\w.-]+\/)?deep-research-(?:max-)?preview/.test(normalized)
  ) {
    return "gemini";
  }
  if (normalized.includes("gemma")) return "gemma";
  if (normalized.includes("deepseek")) return "deepseek";
  if (normalized.includes("qwen") || /\bqwq\b/.test(normalized)) return "qwen";
  if (normalized.includes("xiaomi") || /\bmimo\b/.test(normalized)) {
    return "xiaomimimo";
  }
  if (
    normalized.includes("z-ai") ||
    normalized.includes("zai-org") ||
    /\bglm(?:\b|[-_.]?\d)/.test(normalized)
  ) {
    return "zai";
  }
  if (normalized.includes("nvidia") || normalized.includes("nemotron")) {
    return "nvidia";
  }
  if (
    normalized.includes("kimi") ||
    normalized.includes("moonshot") ||
    /^(?:[\w.-]+\/)?k3(?:[-.:]|$)/.test(normalized)
  ) {
    return "kimi";
  }
  if (normalized.includes("poolside") || normalized.includes("laguna")) {
    return "poolside";
  }
  if (normalized.includes("grok") || normalized.includes("x-ai")) return "grok";
  if (
    normalized.includes("hunyuan") ||
    normalized.includes("tencent/") ||
    /\bhy[34]\b/.test(normalized)
  ) {
    return "hunyuan";
  }
  if (
    normalized.includes("stepfun") ||
    /\bstep-\d/.test(normalized) ||
    /\bstepaudio/.test(normalized)
  ) {
    return "stepfun";
  }
  if (normalized.includes("amazon") && normalized.includes("ergo")) {
    return "nova";
  }
  if (
    normalized.includes("cohere") ||
    /\bcommand-(?:a|r)\b/.test(normalized) ||
    /\baya-/.test(normalized) ||
    /\bnorth-/.test(normalized)
  ) {
    return "cohere";
  }
  if (
    normalized.includes("ibm-granite") ||
    /\bgranite[-_.\d]/.test(normalized)
  ) {
    return "ibm";
  }
  if (/\bnova(?:\b|[-_.]\w)/.test(normalized)) return "nova";
  if (
    normalized.includes("mistral") ||
    normalized.includes("mixtral") ||
    normalized.includes("codestral") ||
    normalized.includes("magistral") ||
    normalized.includes("ministral") ||
    normalized.includes("devstral") ||
    normalized.includes("voxtral") ||
    normalized.includes("pixtral")
  ) {
    return "mistral";
  }
  if (
    normalized.includes("bytedance") ||
    normalized.includes("doubao") ||
    /\bseed-(?:\d|oss)/.test(normalized) ||
    /\bui-tars/.test(normalized)
  ) {
    return "bytedance";
  }
  if (normalized.includes("perplexity") || /\bsonar(?:\b|-)/.test(normalized)) {
    return "perplexity";
  }
  if (normalized.includes("microsoft") || /\bphi-?\d/.test(normalized)) {
    return "microsoft";
  }
  if (
    normalized.includes("inclusionai") ||
    /\b(?:ling|ring)-(?:\d|flash|mini|lite|1t)/.test(normalized)
  ) {
    return "ling";
  }
  if (normalized.includes("sakana") || /\bfugu(?:\b|-)/.test(normalized)) {
    return "sakana";
  }
  if (normalized.includes("upstage") || /\bsolar-/.test(normalized)) {
    return "upstage";
  }
  if (normalized.includes("liquid") || /\blfm[-\d]/.test(normalized)) {
    return "liquid";
  }
  if (normalized.includes("longcat")) return "longcat";
  if (normalized.includes("minimax")) return "minimax";
  if (normalized.includes("openrouter")) return "openrouter";
  if (normalized.includes("ollama")) return "ollama";
  if (normalized.includes("vllm")) return "vllm";
  if (normalized.includes("groq")) return "groq";
  if (
    normalized.includes("llama") ||
    normalized.includes("meta-") ||
    normalized.startsWith("meta/") ||
    /\bmuse-spark/.test(normalized)
  ) {
    return "meta";
  }
  if (
    /\bgpt[-\d]/.test(normalized) ||
    normalized.includes("chatgpt") ||
    /\btext-embedding-(?:3|ada)/.test(normalized) ||
    /^(?:openai\/)?whisper-/.test(normalized) ||
    /\bdall-e/.test(normalized) ||
    /\bo[1345](?:-|$)/.test(normalized)
  ) {
    return "openai";
  }

  return null;
}
