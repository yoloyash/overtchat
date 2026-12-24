import "server-only";
import { createOpenAICompatibleAdapter } from "@/lib/providers/server/adapters/openai-compatible";
import { applyLocalReasoningLevel } from "@/lib/providers/server/adapters/local-reasoning";

/** Ollama Cloud and local Ollama servers through Chat Completions. */
export const ollamaAdapter = createOpenAICompatibleAdapter("ollama", {
  acceptsReasoningLevel: true,
  transformRequestBody: (body, config) =>
    applyLocalReasoningLevel(
      body,
      config.reasoningLevel,
      config.reasoningRequest,
    ),
});
