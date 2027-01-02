import "server-only";
import {
  appendPath,
  listAnthropicModels,
  listOpenAIModels,
} from "@/lib/providers/server/http";
import {
  createAnthropicMessagesModel,
  createOpenAICompatibleChatModel,
  createOpenResponsesModel,
} from "@/lib/providers/server/transports";
import { ProviderConfigurationError } from "@/lib/providers/server/errors";
import type {
  ProviderAdapter,
  ProviderConnection,
  ProviderModelConfig,
  ResolvedLanguageModel,
  DiscoveredModel,
} from "@/lib/providers/server/types";

import { applyLocalReasoningLevel } from "./local-reasoning";

export const customAdapter: ProviderAdapter = {
  id: "custom",
  acceptsReasoningLevel: true,
  validateModelConfig(config) {
    if (
      config.reasoningLevel &&
      config.reasoningLevel !== "default" &&
      config.apiFormat !== "openai-chat"
    ) {
      throw new ProviderConfigurationError(
        "Custom thinking controls require the Chat Completions API.",
      );
    }
  },
  createLanguageModel: createCustomLanguageModel,
  listModels: listCustomModels,
};

function createCustomLanguageModel(
  config: ProviderModelConfig,
): ResolvedLanguageModel {
  switch (config.apiFormat) {
    case "openai-chat":
      return {
        model: createOpenAICompatibleChatModel({
          providerName: "custom",
          baseUrl: config.baseUrl,
          apiKey: config.apiKey,
          headers: config.headers,
          model: config.model,
          supportsImageInput: config.supportsImageInput,
          supportsStructuredOutput: config.supportsStructuredOutput,
          transformRequestBody: (body) =>
            applyLocalReasoningLevel(
              body,
              config.reasoningLevel,
              config.reasoningRequest,
            ),
        }),
        providerOptionsKey: "custom",
      };
    case "openai-responses":
      return {
        model: createOpenResponsesModel({
          providerName: "custom",
          url: appendPath(config.baseUrl, "responses"),
          apiKey: config.apiKey,
          headers: config.headers,
          model: config.model,
        }),
        providerOptionsKey: "custom",
      };
    case "anthropic-messages":
      return {
        model: createAnthropicMessagesModel({
          providerName: "custom",
          baseUrl: config.baseUrl,
          apiKey: config.apiKey,
          headers: config.headers,
          model: config.model,
          authentication: "api-key",
        }),
        providerOptionsKey: "custom",
        promptCacheKind: "anthropic",
        requiresOutputLimit: true,
      };
    case "openai-images":
      throw new ProviderConfigurationError(
        "The Images API cannot be used for chat.",
      );
    case "auto":
      throw new ProviderConfigurationError(
        "Custom providers require an explicit API format.",
      );
  }
}

function listCustomModels(
  connection: ProviderConnection,
): Promise<DiscoveredModel[]> {
  switch (connection.apiFormat) {
    case "openai-images":
    case "openai-chat":
    case "openai-responses":
      return listOpenAIModels(
        connection.baseUrl,
        connection.apiKey,
        connection.headers,
      );
    case "anthropic-messages":
      return listAnthropicModels(
        connection.baseUrl,
        connection.apiKey,
        connection.headers,
      );
    case "auto":
      throw new ProviderConfigurationError(
        "Custom providers require an explicit API format.",
      );
  }
}
