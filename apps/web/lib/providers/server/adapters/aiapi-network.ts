import "server-only";
import { createOpenAICompatibleAdapter } from "@/lib/providers/server/adapters/openai-compatible";
import { applyLocalReasoningLevel } from "@/lib/providers/server/adapters/local-reasoning";

/** AI API (aiapi.network) serves models from several labs through Chat Completions. */
export const aiApiNetworkAdapter = createOpenAICompatibleAdapter(
  "aiapinetwork",
  {
    acceptsReasoningLevel: true,
    transformRequestBody: (body, config) =>
      applyLocalReasoningLevel(
        body,
        config.reasoningLevel,
        config.reasoningRequest,
      ),
  },
);
