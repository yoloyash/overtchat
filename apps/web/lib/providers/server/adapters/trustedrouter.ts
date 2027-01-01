import "server-only";
import { createOpenAICompatibleAdapter } from "@/lib/providers/server/adapters/openai-compatible";
import { applyLocalReasoningLevel } from "@/lib/providers/server/adapters/local-reasoning";
import { listOpenAIModels } from "@/lib/providers/server/http";
import type { ReasoningRequestFields } from "@/lib/model-config/reasoning-override";
import type { ChatReasoningLevel } from "@overtchat/shared";

/**
 * TrustedRouter takes the efforts its model list reports as the top-level
 * `reasoning_effort`, with `none` for "off". It documents no field that only
 * turns reasoning on, so "on" leaves the model's own default. An
 * administrator's override still replaces these fields.
 */
function trustedRouterReasoningFields(
  level: Exclude<ChatReasoningLevel, "default">,
): ReasoningRequestFields {
  if (level === "on") return {};
  return { reasoning_effort: level === "off" ? "none" : level };
}

export const trustedRouterAdapter = createOpenAICompatibleAdapter(
  "trustedrouter",
  {
    acceptsReasoningLevel: true,
    // One list covers every kind of model; embedding, image, and video models
    // cannot answer a chat.
    listModels: async (connection) => {
      const models = await listOpenAIModels(
        connection.baseUrl,
        connection.apiKey,
        connection.headers,
      );
      return models.filter(
        ({ capabilities }) =>
          capabilities?.outputModalities?.includes("text") ?? true,
      );
    },
    transformRequestBody: (body, config) =>
      applyLocalReasoningLevel(
        body,
        config.reasoningLevel,
        config.reasoningRequest ??
          (config.reasoningLevel && config.reasoningLevel !== "default"
            ? trustedRouterReasoningFields(config.reasoningLevel)
            : undefined),
      ),
  },
);
