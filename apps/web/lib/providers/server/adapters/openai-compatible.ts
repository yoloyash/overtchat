import "server-only";
import { listOpenAIModels } from "@/lib/providers/server/http";
import { createOpenAICompatibleChatModel } from "@/lib/providers/server/transports";
import type {
  DiscoveredModel,
  ModelDiscoveryOptions,
  ProviderAdapter,
  ProviderConnection,
} from "@/lib/providers/server/types";
import type { ProviderId } from "@/lib/providers/catalog";

type ListModels = (
  connection: ProviderConnection,
  options?: ModelDiscoveryOptions,
) => Promise<DiscoveredModel[]>;

type TransformRequestBody = (
  body: Record<string, unknown>,
  config: Parameters<ProviderAdapter["createLanguageModel"]>[0],
) => Record<string, unknown>;

interface OpenAICompatibleAdapterOptions {
  listModels?: ListModels;
  transformRequestBody?: TransformRequestBody;
  acceptsReasoningLevel?: boolean;
  assistantContinuationOptions?: Record<string, unknown>;
}

export function createOpenAICompatibleAdapter(
  id: ProviderId,
  options: OpenAICompatibleAdapterOptions = {},
): ProviderAdapter {
  const listModels =
    options.listModels ??
    ((connection: ProviderConnection) =>
      listOpenAIModels(
        connection.baseUrl,
        connection.apiKey,
        connection.headers,
      ));
  const transformRequestBody = options.transformRequestBody;
  return {
    id,
    acceptsReasoningLevel: options.acceptsReasoningLevel,
    createLanguageModel(config) {
      return {
        model: createOpenAICompatibleChatModel({
          providerName: id,
          baseUrl: config.baseUrl,
          apiKey: config.apiKey,
          headers: config.headers,
          model: config.model,
          supportsImageInput: config.supportsImageInput,
          supportsStructuredOutput: config.supportsStructuredOutput,
          ...(transformRequestBody
            ? {
                transformRequestBody: (body: Record<string, unknown>) =>
                  transformRequestBody(body, config),
              }
            : {}),
        }),
        providerOptionsKey: id,
        assistantContinuationOptions: options.assistantContinuationOptions,
      };
    },
    listModels,
  };
}
