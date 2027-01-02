import "server-only";
import { createOpenAICompatibleAdapter } from "@/lib/providers/server/adapters/openai-compatible";
import { listInfronChatModels } from "@/lib/providers/server/http";

export const infronAdapter = createOpenAICompatibleAdapter("infron", {
  listModels: ({ baseUrl, apiKey, headers }, options) =>
    options?.modelType === "image"
      ? Promise.resolve([])
      : listInfronChatModels(baseUrl, apiKey, headers),
});
