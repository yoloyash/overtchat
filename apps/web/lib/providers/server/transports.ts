import "server-only";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenResponses } from "@ai-sdk/open-responses";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import {
  isJSONObject,
  type LanguageModelV4,
  type LanguageModelV4Middleware,
  type LanguageModelV4Usage,
} from "@ai-sdk/provider";
import { wrapLanguageModel } from "ai";
import { openAICompatibleToolImagesMiddleware } from "@/lib/providers/server/openai-compatible-tool-images";
import { fetchWithHeaders } from "@/lib/providers/server/request-headers";

interface TransportConfig {
  providerName: string;
  baseUrl: string;
  apiKey: string | null | undefined;
  /** Extra request headers, placeholders already filled. */
  headers?: Record<string, string> | null;
  model: string;
  supportsImageInput?: boolean;
  supportsStructuredOutput?: boolean;
  transformRequestBody?: (
    body: Record<string, unknown>,
  ) => Record<string, unknown>;
}

export function createOpenAIResponsesModel(
  config: TransportConfig,
): LanguageModelV4 {
  return createOpenAI({
    name: config.providerName,
    baseURL: config.baseUrl,
    apiKey: credential(config.apiKey),
    ...customFetch(config),
  }).responses(config.model);
}

export function createOpenAICompatibleChatModel(
  config: TransportConfig,
): LanguageModelV4 {
  const model = createOpenAICompatible({
    name: config.providerName,
    baseURL: config.baseUrl,
    apiKey: credential(config.apiKey),
    ...customFetch(config),
    // OpenAI-compatible servers do not include usage in streamed responses
    // unless the client requests it. vLLM and llama.cpp support this standard
    // stream option, and the final usage chunk supplies the context meter's
    // numerator.
    includeUsage: true,
    convertUsage: convertOpenAICompatibleUsage,
    ...(config.supportsStructuredOutput
      ? { supportsStructuredOutputs: true }
      : {}),
    ...(config.transformRequestBody
      ? { transformRequestBody: config.transformRequestBody }
      : {}),
  }).chatModel(config.model);

  return wrapLanguageModel({
    model,
    middleware: [
      apiFieldNamesMiddleware(config.providerName),
      openAICompatibleToolImagesMiddleware({
        supportsImageInput: config.supportsImageInput,
      }),
    ],
  });
}

/** Chat Completions fields the SDK only sends under its own option name. */
const SDK_OPTION_FOR_API_FIELD: Record<string, string> = {
  reasoning_effort: "reasoningEffort",
  verbosity: "textVerbosity",
};

/**
 * The SDK copies unknown provider options into the request body as written,
 * then overwrites these fields from its own option names. A value saved under
 * the API's name would be dropped, so a string value is moved to the SDK's
 * name.
 */
export function apiFieldNamesMiddleware(
  providerName: string,
): LanguageModelV4Middleware {
  return {
    specificationVersion: "v4",
    transformParams: async ({ params }) => {
      const options = params.providerOptions?.[providerName];
      if (!options) return params;
      const renamed = { ...options };
      for (const [field, option] of Object.entries(SDK_OPTION_FOR_API_FIELD)) {
        // The SDK accepts only strings here and fails the whole request on
        // anything else, so other values are left to be dropped as before.
        const value = renamed[field];
        if (typeof value !== "string") continue;
        if (renamed[option] == null) renamed[option] = value;
        delete renamed[field];
      }
      return {
        ...params,
        providerOptions: { ...params.providerOptions, [providerName]: renamed },
      };
    },
  };
}

export function convertOpenAICompatibleUsage(
  usage: unknown,
): LanguageModelV4Usage {
  if (!isJSONObject(usage)) {
    return {
      inputTokens: {
        total: undefined,
        noCache: undefined,
        cacheRead: undefined,
        cacheWrite: undefined,
      },
      outputTokens: {
        total: undefined,
        text: undefined,
        reasoning: undefined,
      },
      raw: undefined,
    };
  }

  const promptTokens = usageNumber(usage.prompt_tokens) ?? 0;
  const completionTokens = usageNumber(usage.completion_tokens) ?? 0;
  const promptDetails = isJSONObject(usage.prompt_tokens_details)
    ? usage.prompt_tokens_details
    : undefined;
  const completionDetails = isJSONObject(usage.completion_tokens_details)
    ? usage.completion_tokens_details
    : undefined;
  const cacheReadTokens =
    usageNumber(usage.prompt_cache_hit_tokens) ??
    usageNumber(promptDetails?.cached_tokens) ??
    0;
  const reasoningTokens =
    usageNumber(completionDetails?.reasoning_tokens) ?? 0;

  return {
    inputTokens: {
      total: promptTokens,
      noCache: Math.max(promptTokens - cacheReadTokens, 0),
      cacheRead: cacheReadTokens,
      cacheWrite: undefined,
    },
    outputTokens: {
      total: completionTokens,
      text: completionTokens - reasoningTokens,
      reasoning: reasoningTokens,
    },
    raw: usage,
  };
}

export function createOpenResponsesModel(
  config: Omit<TransportConfig, "baseUrl"> & { url: string },
): LanguageModelV4 {
  return createOpenResponses({
    name: config.providerName,
    url: config.url,
    apiKey: credential(config.apiKey),
    ...customFetch(config),
  })(config.model);
}

export function createAnthropicMessagesModel(
  config: TransportConfig & { authentication: "api-key" | "bearer" },
): LanguageModelV4 {
  const apiKey = credential(config.apiKey);
  return createAnthropic({
    name: `${config.providerName}.messages`,
    baseURL: config.baseUrl,
    ...(config.authentication === "bearer"
      ? { authToken: apiKey }
      : { apiKey }),
    ...customFetch(config),
  }).messages(config.model);
}

export function createGoogleGenerativeModel(
  config: TransportConfig,
): LanguageModelV4 {
  return createGoogleGenerativeAI({
    name: `${config.providerName}.generative-ai`,
    baseURL: config.baseUrl,
    apiKey: credential(config.apiKey),
    ...customFetch(config),
  }).chat(config.model);
}

function customFetch(config: Pick<TransportConfig, "headers">) {
  return config.headers ? { fetch: fetchWithHeaders(config.headers) } : {};
}

function credential(apiKey: string | null | undefined): string {
  // Always pass a value so a saved connection never silently falls back to a
  // process-wide SDK environment variable.
  return apiKey || "none";
}

function usageNumber(value: unknown): number | undefined {
  return typeof value === "number" ? value : undefined;
}
