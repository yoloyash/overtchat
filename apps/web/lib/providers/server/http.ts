import "server-only";
import {
  REASONING_EFFORTS,
  type ModelCapabilities,
  type ModelReasoningControls,
  type ReasoningEffort,
} from "@overtchat/shared";
import { applyHeaders } from "@/lib/providers/server/request-headers";
import type { DiscoveredModel } from "@/lib/providers/server/types";

/** A connection's extra request headers, placeholders already filled. */
type ConnectionHeaders = Record<string, string> | null | undefined;

const MODEL_LIST_TIMEOUT_MS = 10_000;
const MAX_MODEL_LIST_PAGES = 20;

interface OpenAIModelList {
  data?: Array<{
    id?: unknown;
    owned_by?: unknown;
    max_model_len?: unknown;
    max_context_length?: unknown;
    context_length?: unknown;
    max_output_tokens?: unknown;
    max_tokens?: unknown;
    input_modalities?: unknown;
    output_modalities?: unknown;
    modalities?: unknown;
    architecture?: unknown;
    capabilities?: unknown;
    top_provider?: unknown;
    supported_parameters?: unknown;
    reasoning?: unknown;
  }>;
}

interface InfronModelList {
  data?: Array<{
    id?: unknown;
    category_type?: unknown;
    supported_endpoint_types?: unknown;
    supports_streaming?: unknown;
    deprecated?: unknown;
    is_display_only?: unknown;
    context_length?: unknown;
    max_input_tokens?: unknown;
    max_output_tokens?: unknown;
    input_modalities?: unknown;
    output_modalities?: unknown;
    supports_function_calling?: unknown;
  }>;
}

interface OpenRouterImageModelList {
  data?: Array<{
    id?: unknown;
    architecture?: unknown;
  }>;
}

interface AnthropicModelList {
  data?: Array<{
    id?: unknown;
    max_input_tokens?: unknown;
    max_tokens?: unknown;
    capabilities?: unknown;
  }>;
  has_more?: boolean;
  last_id?: string | null;
}

interface GoogleModelList {
  models?: Array<{
    name?: unknown;
    inputTokenLimit?: unknown;
    outputTokenLimit?: unknown;
    thinking?: unknown;
    temperature?: unknown;
    maxTemperature?: unknown;
    supportedGenerationMethods?: string[];
  }>;
  nextPageToken?: string;
}

interface LlamaCppProps {
  default_generation_settings?: {
    n_ctx?: unknown;
  };
  chat_template_caps?: unknown;
  modalities?: unknown;
}

export function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, "");
}

export function appendPath(baseUrl: string, path: string): string {
  return `${normalizeBaseUrl(baseUrl)}/${path.replace(/^\/+/, "")}`;
}

export async function listOpenAIModels(
  baseUrl: string,
  apiKey: string | null | undefined,
  headers?: ConnectionHeaders,
): Promise<DiscoveredModel[]> {
  return listOpenAIModelsWithOptions(baseUrl, apiKey, headers, false);
}

/** Infron's listing mixes chat with media, embeddings and Responses-only LLMs. */
export async function listInfronChatModels(
  baseUrl: string,
  apiKey: string | null | undefined,
  headers?: ConnectionHeaders,
): Promise<DiscoveredModel[]> {
  const json = await fetchJson<InfronModelList>(
    appendPath(baseUrl, "models"),
    { headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {} },
    headers,
  );
  return normalizeDiscoveredModels(
    json.data?.flatMap((model) => {
      const inputModalities = readStringArray(model?.input_modalities);
      const outputModalities = readStringArray(model?.output_modalities);
      if (
        model?.category_type !== "LLM" ||
        model.deprecated === true ||
        model.is_display_only === true ||
        model.supports_streaming !== true ||
        !readStringArray(model.supported_endpoint_types)?.includes("openai") ||
        !inputModalities?.includes("text") ||
        !outputModalities?.includes("text")
      ) {
        return [];
      }
      return [
        {
          id: model.id,
          contextWindow: model.context_length,
          capabilities: {
            inputModalities,
            outputModalities,
            maxInputTokens: readPositiveInteger(model.max_input_tokens),
            maxOutputTokens: readPositiveInteger(model.max_output_tokens),
            toolCalling: readSupportedBoolean(model.supports_function_calling),
          },
        },
      ];
    }),
  );
}

/** OpenRouter's image listing; every entry generates images. */
export async function listOpenRouterImageModels(
  baseUrl: string,
  apiKey: string | null | undefined,
  headers?: ConnectionHeaders,
): Promise<DiscoveredModel[]> {
  const json = await fetchJson<OpenRouterImageModelList>(
    appendPath(baseUrl, "images/models"),
    { headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {} },
    headers,
  );
  return normalizeDiscoveredModels(
    json.data?.map((model) => {
      const architecture = isRecord(model.architecture)
        ? model.architecture
        : undefined;
      return {
        id: model.id,
        capabilities: compactCapabilities({
          inputModalities: readStringArray(architecture?.input_modalities),
          outputModalities: readStringArray(
            architecture?.output_modalities,
          ) ?? ["image"],
        }),
      };
    }),
  );
}

export async function listLlamaCppModels(
  baseUrl: string,
  apiKey: string | null | undefined,
  headers?: ConnectionHeaders,
): Promise<DiscoveredModel[]> {
  return listOpenAIModelsWithOptions(baseUrl, apiKey, headers, true);
}

async function listOpenAIModelsWithOptions(
  baseUrl: string,
  apiKey: string | null | undefined,
  headers: ConnectionHeaders,
  probeAllLlamaCppProps: boolean,
): Promise<DiscoveredModel[]> {
  const json = await fetchJson<OpenAIModelList>(
    appendPath(baseUrl, "models"),
    { headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {} },
    headers,
  );
  const models = normalizeDiscoveredModels(
    json.data?.map((model) => ({
      id: model.id,
      contextWindow:
        readPositiveInteger(model.max_model_len) ??
        readPositiveInteger(model.max_context_length) ??
        readPositiveInteger(model.context_length),
      capabilities: openAIModelCapabilities(model),
    })),
  );

  const llamaModelIds = new Set(
    json.data
      ?.filter(
        (model) =>
          probeAllLlamaCppProps ||
          (typeof model.owned_by === "string" &&
            model.owned_by.toLowerCase() === "llamacpp"),
      )
      .flatMap((model) => {
        if (typeof model.id !== "string") return [];
        const id = model.id.trim().replace(/^models\//, "");
        return id ? [id] : [];
      }) ?? [],
  );

  if (llamaModelIds.size === 0) return models;

  return Promise.all(
    models.map(async (model) => {
      if (!llamaModelIds.has(model.id)) return model;
      const props = await readLlamaCppProps(
        baseUrl,
        apiKey,
        headers,
        model.id,
      );
      if (!props) return model;
      return {
        ...model,
        contextWindow:
          readPositiveInteger(props.default_generation_settings?.n_ctx) ??
          model.contextWindow,
        capabilities: mergeCapabilities(
          model.capabilities,
          llamaCppCapabilities(props),
        ),
      };
    }),
  );
}

export async function listAnthropicModels(
  baseUrl: string,
  apiKey: string | null | undefined,
  headers?: ConnectionHeaders,
): Promise<DiscoveredModel[]> {
  const models: Array<{
    id?: unknown;
    contextWindow?: unknown;
    capabilities?: ModelCapabilities;
  }> = [];
  let afterId: string | null = null;

  for (let page = 0; page < MAX_MODEL_LIST_PAGES; page += 1) {
    const url = new URL(appendPath(baseUrl, "models"));
    url.searchParams.set("limit", "1000");
    if (afterId) url.searchParams.set("after_id", afterId);

    const json = await fetchJson<AnthropicModelList>(
      url.toString(),
      {
        headers: {
          "anthropic-version": "2023-06-01",
          ...(apiKey ? { "x-api-key": apiKey } : {}),
        },
      },
      headers,
    );
    models.push(
      ...(json.data?.map((model) => ({
        id: model.id,
        contextWindow: readPositiveInteger(model.max_input_tokens),
        capabilities: anthropicModelCapabilities(model),
      })) ?? []),
    );

    if (!json.has_more || !json.last_id || json.last_id === afterId) break;
    afterId = json.last_id;
  }

  return normalizeDiscoveredModels(models);
}

export async function listGoogleModels(
  baseUrl: string,
  apiKey: string | null | undefined,
  headers?: ConnectionHeaders,
): Promise<DiscoveredModel[]> {
  const models: Array<{
    id?: unknown;
    contextWindow?: unknown;
    capabilities?: ModelCapabilities;
  }> = [];
  let pageToken: string | null = null;

  for (let page = 0; page < MAX_MODEL_LIST_PAGES; page += 1) {
    const url = new URL(appendPath(baseUrl, "models"));
    url.searchParams.set("pageSize", "1000");
    if (pageToken) url.searchParams.set("pageToken", pageToken);

    const json = await fetchJson<GoogleModelList>(
      url.toString(),
      { headers: apiKey ? { "x-goog-api-key": apiKey } : {} },
      headers,
    );
    models.push(
      ...(json.models ?? [])
        .filter((model) =>
          model.supportedGenerationMethods?.includes("generateContent"),
        )
        .map((model) => ({
          id: model.name,
          contextWindow: readPositiveInteger(model.inputTokenLimit),
          capabilities: googleModelCapabilities(model),
        })),
    );

    if (!json.nextPageToken || json.nextPageToken === pageToken) break;
    pageToken = json.nextPageToken;
  }

  return normalizeDiscoveredModels(models);
}

async function fetchJson<T>(
  url: string,
  init: Omit<RequestInit, "signal">,
  headers?: ConnectionHeaders,
): Promise<T> {
  const response = await fetch(url, {
    ...init,
    ...(headers ? { headers: applyHeaders(init.headers, headers) } : {}),
    signal: AbortSignal.timeout(MODEL_LIST_TIMEOUT_MS),
  });
  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).trim();
    const suffix = detail ? `: ${detail.slice(0, 500)}` : "";
    throw new Error(
      `Upstream ${response.status} ${response.statusText}${suffix}`,
    );
  }
  return (await response.json()) as T;
}

function normalizeDiscoveredModels(
  models:
    | Array<{
        id?: unknown;
        contextWindow?: unknown;
        capabilities?: ModelCapabilities;
      }>
    | undefined,
): DiscoveredModel[] {
  const byId = new Map<string, DiscoveredModel>();

  for (const candidate of models ?? []) {
    if (typeof candidate.id !== "string") continue;
    const id = candidate.id.trim().replace(/^models\//, "");
    if (!id) continue;

    const contextWindow = readPositiveInteger(candidate.contextWindow);
    const capabilities = compactCapabilities(candidate.capabilities);
    const existing = byId.get(id);
    if (existing) {
      if (existing.contextWindow === undefined && contextWindow !== undefined) {
        existing.contextWindow = contextWindow;
      }
      existing.capabilities = mergeCapabilities(
        existing.capabilities,
        capabilities,
      );
      continue;
    }

    byId.set(id, {
      id,
      ...(contextWindow === undefined ? {} : { contextWindow }),
      ...(capabilities === undefined ? {} : { capabilities }),
    });
  }

  return [...byId.values()].sort((left, right) =>
    left.id < right.id ? -1 : left.id > right.id ? 1 : 0,
  );
}

function readPositiveInteger(value: unknown): number | undefined {
  return typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value > 0
    ? value
    : undefined;
}

function openAIModelCapabilities(
  model: NonNullable<OpenAIModelList["data"]>[number],
): ModelCapabilities | undefined {
  const modalities = firstRecord(model.modalities, model.architecture);
  const capabilities = isRecord(model.capabilities)
    ? model.capabilities
    : undefined;
  const topProvider = isRecord(model.top_provider)
    ? model.top_provider
    : undefined;
  // Gateways list the request parameters each model accepts.
  const parameters = readStringArray(model.supported_parameters);
  const supports = (parameter: string) =>
    parameters ? parameters.includes(parameter) : undefined;
  return compactCapabilities({
    maxOutputTokens:
      readPositiveInteger(model.max_output_tokens) ??
      readPositiveInteger(model.max_tokens) ??
      readPositiveInteger(topProvider?.max_completion_tokens),
    inputModalities:
      readStringArray(model.input_modalities) ??
      readStringArray(modalities?.input_modalities) ??
      readStringArray(modalities?.input),
    outputModalities:
      readStringArray(model.output_modalities) ??
      readStringArray(modalities?.output_modalities) ??
      readStringArray(modalities?.output),
    attachment: readSupportedBoolean(capabilities?.attachment),
    toolCalling:
      readSupportedBoolean(capabilities?.tool_call) ??
      readSupportedBoolean(capabilities?.tool_calling) ??
      readSupportedBoolean(capabilities?.tools) ??
      supports("tools"),
    reasoning:
      readSupportedBoolean(capabilities?.reasoning) ?? supports("reasoning"),
    reasoningControls: gatewayReasoningControls(model.reasoning),
    structuredOutput:
      readSupportedBoolean(capabilities?.structured_output) ??
      readSupportedBoolean(capabilities?.structured_outputs) ??
      supports("structured_outputs"),
    temperature: readSupportedBoolean(capabilities?.temperature),
  });
}

/**
 * Per-model reasoning metadata from gateways such as OpenRouter: the efforts a
 * model accepts, the one applied when reasoning is on, and whether it can be
 * turned off. Effort names already match the product's levels. Models that
 * only report a toggle, or whose default is unknown, keep no selector.
 */
export function gatewayReasoningControls(
  value: unknown,
): ModelReasoningControls | undefined {
  if (!isRecord(value)) return undefined;
  const supported = readStringArray(value.supported_efforts);
  if (!supported) return undefined;
  const efforts = REASONING_EFFORTS.filter((effort) =>
    supported.includes(effort),
  );
  if (efforts.length === 0) return undefined;
  const toggle = supported.includes("none") && value.mandatory !== true;
  const defaultEffort = efforts.find(
    (effort) => effort === value.default_effort,
  ) as ReasoningEffort | undefined;
  const defaultLevel =
    value.default_enabled === false && toggle ? "off" : defaultEffort;
  if (!defaultLevel) return undefined;
  return { toggle, defaultLevel, efforts };
}

function anthropicModelCapabilities(
  model: NonNullable<AnthropicModelList["data"]>[number],
): ModelCapabilities | undefined {
  const capabilities = isRecord(model.capabilities)
    ? model.capabilities
    : undefined;
  const imageInput = readSupportedBoolean(capabilities?.image_input);
  const pdfInput = readSupportedBoolean(capabilities?.pdf_input);
  const inputModalities =
    imageInput !== undefined || pdfInput !== undefined
      ? [
          "text",
          ...(imageInput ? ["image"] : []),
          ...(pdfInput ? ["pdf"] : []),
        ]
      : undefined;

  return compactCapabilities({
    maxOutputTokens: readPositiveInteger(model.max_tokens),
    inputModalities,
    outputModalities: capabilities ? ["text"] : undefined,
    attachment:
      imageInput === undefined && pdfInput === undefined
        ? undefined
        : imageInput === true || pdfInput === true,
    reasoning: readSupportedBoolean(capabilities?.thinking),
    structuredOutput: readSupportedBoolean(
      capabilities?.structured_outputs,
    ),
  });
}

function googleModelCapabilities(
  model: NonNullable<GoogleModelList["models"]>[number],
): ModelCapabilities | undefined {
  return compactCapabilities({
    maxOutputTokens: readPositiveInteger(model.outputTokenLimit),
    reasoning:
      typeof model.thinking === "boolean" ? model.thinking : undefined,
    temperature:
      typeof model.temperature === "number" ||
      typeof model.maxTemperature === "number"
        ? true
        : undefined,
  });
}

async function readLlamaCppProps(
  baseUrl: string,
  apiKey: string | null | undefined,
  headers: ConnectionHeaders,
  model: string,
): Promise<LlamaCppProps | undefined> {
  try {
    const url = new URL(appendPath(openAIServiceRoot(baseUrl), "props"));
    url.searchParams.set("model", model);
    return await fetchJson<LlamaCppProps>(
      url.toString(),
      { headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {} },
      headers,
    );
  } catch {
    // /props is a llama.cpp extension. Older versions and compatibility
    // proxies may omit it; model discovery must still succeed.
    return undefined;
  }
}

function openAIServiceRoot(baseUrl: string): string {
  const url = new URL(normalizeBaseUrl(baseUrl));
  url.pathname = url.pathname.replace(/\/v1$/, "");
  url.search = "";
  url.hash = "";
  return normalizeBaseUrl(url.toString());
}

function llamaCppCapabilities(
  props: LlamaCppProps,
): ModelCapabilities | undefined {
  const template = isRecord(props.chat_template_caps)
    ? props.chat_template_caps
    : undefined;
  const modalities = isRecord(props.modalities)
    ? props.modalities
    : undefined;
  const vision =
    typeof modalities?.vision === "boolean" ? modalities.vision : undefined;
  return compactCapabilities({
    inputModalities:
      vision === undefined ? undefined : vision ? ["text", "image"] : ["text"],
    outputModalities: vision === undefined ? undefined : ["text"],
    attachment: vision,
    toolCalling: readSupportedBoolean(template?.supports_tools),
    reasoning: readSupportedBoolean(template?.supports_preserve_reasoning),
    temperature: true,
  });
}

export type TemplateRenderer = (
  fields: Record<string, unknown>,
) => Promise<string | undefined>;

/**
 * Renders one chat-template prompt per call without generating. vLLM's render
 * endpoint is preferred; `/tokenize` is the fallback for servers without it.
 * Returns undefined when the server exposes neither endpoint.
 */
export function createTemplateRenderer(
  providerId: "vllm" | "llamacpp",
  baseUrl: string,
  apiKey: string | null | undefined,
  model: string,
  connectionHeaders?: ConnectionHeaders,
): TemplateRenderer {
  const headers = {
    "Content-Type": "application/json",
    ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
  };
  const endpoints =
    providerId === "llamacpp"
      ? [{ url: appendPath(openAIServiceRoot(baseUrl), "apply-template") }]
      : [
          {
            url: appendPath(baseUrl, "chat/completions/render"),
            extra: { return_prompt_text: true, max_tokens: 1 },
          },
          { url: appendPath(openAIServiceRoot(baseUrl), "tokenize") },
        ];
  let endpointIndex = 0;
  let settled = false;
  return async (fields) => {
    for (;;) {
      const endpoint = endpoints[endpointIndex];
      const json = await tryFetchJson<Record<string, unknown>>(
        endpoint.url,
        {
          method: "POST",
          headers,
          body: JSON.stringify({
            ...fields,
            model,
            messages: [{ role: "user", content: "hi" }],
            add_generation_prompt: true,
            ...endpoint.extra,
          }),
        },
        connectionHeaders,
      );
      const key = renderedPromptKey(json);
      if (key) {
        settled = true;
        return key;
      }
      // Once an endpoint has rendered, a failure belongs to the submitted
      // fields rather than to endpoint support.
      if (settled || endpointIndex === endpoints.length - 1) return undefined;
      endpointIndex += 1;
    }
  };
}

function renderedPromptKey(
  json: Record<string, unknown> | undefined,
): string | undefined {
  if (!json) return undefined;
  const text = [json.prompt, json.prompt_text].find(
    (value): value is string => typeof value === "string",
  );
  if (text !== undefined) return `text:${text}`;
  // /tokenize returns `tokens`; render endpoints return token ID arrays.
  const tokenIds = [json.token_ids, json.prompt_token_ids, json.tokens].find(
    Array.isArray,
  );
  return tokenIds?.every(
    (token) => typeof token === "number" && Number.isInteger(token),
  )
    ? `tokens:${JSON.stringify(tokenIds)}`
    : undefined;
}

async function tryFetchJson<T>(
  url: string,
  init: Omit<RequestInit, "signal">,
  headers?: ConnectionHeaders,
): Promise<T | undefined> {
  try {
    return await fetchJson<T>(url, init, headers);
  } catch {
    // Render endpoints are runtime extensions and older servers may omit them.
    return undefined;
  }
}

function mergeCapabilities(
  fallback: ModelCapabilities | undefined,
  preferred: ModelCapabilities | undefined,
): ModelCapabilities | undefined {
  return compactCapabilities({ ...fallback, ...preferred });
}

function compactCapabilities(
  capabilities: ModelCapabilities | undefined,
): ModelCapabilities | undefined {
  if (!capabilities) return undefined;
  const defined = Object.fromEntries(
    Object.entries(capabilities).filter(([, value]) => value !== undefined),
  ) as ModelCapabilities;
  return Object.keys(defined).length > 0 ? defined : undefined;
}

function readStringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const result = [
    ...new Set(
      value.flatMap((item) =>
        typeof item === "string" && item.trim() ? [item.trim()] : [],
      ),
    ),
  ];
  return result.length > 0 ? result : undefined;
}

function readSupportedBoolean(value: unknown): boolean | undefined {
  if (typeof value === "boolean") return value;
  if (!isRecord(value)) return undefined;
  return typeof value.supported === "boolean" ? value.supported : undefined;
}

function firstRecord(
  ...values: unknown[]
): Record<string, unknown> | undefined {
  return values.find(isRecord);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
