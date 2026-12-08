import "server-only";
import type { ChatReasoningLevel, ModelCapabilities } from "@overtchat/shared";
import { modelSupportsChatReasoningLevel } from "@overtchat/shared";
import type { ModelConfigRow } from "@/lib/db/modelConfigs";
import { readReasoningOverride } from "@/lib/model-config/reasoning-override";
import { configuredOutputTokens } from "@/lib/providers/server/output-budget";
import {
  resolveModelCapabilities,
  resolveModelContextWindow,
} from "@/lib/providers/server/model-catalog";
import { createConfiguredLanguageModel } from "@/lib/providers/server/registry";
import { resolveContextBudget } from "@/lib/chat/context-budget";

type ConfiguredModel = ReturnType<typeof createConfiguredLanguageModel>;

export interface SummaryModel {
  /** The model whose credentials, context window and pricing are used. */
  config: ModelConfigRow;
  model: ConfiguredModel["model"];
  providerOptions: ConfiguredModel["providerOptions"];
  contextBudget: ReturnType<typeof resolveContextBudget> | undefined;
}

interface SummaryReasoning {
  capabilities: ModelCapabilities | undefined;
  level: ChatReasoningLevel;
  request?: Record<string, unknown>;
}

/** Summaries are mechanical work; never inherit the chat's thinking level. */
export function summaryReasoning(config: ModelConfigRow): SummaryReasoning {
  const capabilities = resolveModelCapabilities(
    config.discoveredCapabilities,
    config.providerId,
    config.model,
    config.reasoningOverride,
  );
  const override = readReasoningOverride(config.reasoningOverride);
  const level: ChatReasoningLevel = modelSupportsChatReasoningLevel(
    capabilities,
    "off",
  )
    ? "off"
    : "default";
  return {
    capabilities,
    level,
    request: level === "default" ? undefined : override?.requests[level],
  };
}

/**
 * The model that writes context summaries. An administrator's task model wins;
 * otherwise the chat model is used without its per-chat thinking level. A task
 * model that cannot be constructed falls back to the chat model so a bad
 * background setting does not take ordinary chat down with it.
 */
export function createSummaryModel(input: {
  chat: ModelConfigRow;
  chatModel: ConfiguredModel["model"];
  chatProviderOptions: ConfiguredModel["providerOptions"];
  task: ModelConfigRow | null;
  chatId: string;
  chatContextWindow?: number;
}): SummaryModel {
  const selected = input.task ?? input.chat;
  const reasoning = summaryReasoning(selected);
  const configure = (
    level: SummaryReasoning["level"],
    request: SummaryReasoning["request"],
  ) =>
    createConfiguredLanguageModel({
      providerId: selected.providerId,
      apiFormat: selected.apiFormat,
      baseUrl: selected.baseUrl,
      apiKey: selected.apiKey,
      headers: selected.headers,
      chatId: input.chatId,
      model: selected.model,
      providerOptions: selected.providerOptions,
      toolCallingEnabled: false,
      supportsImageInput: true,
      reasoningLevel: level,
      reasoningRequest: request,
    });

  try {
    let configured: ConfiguredModel;
    try {
      configured = configure(reasoning.level, reasoning.request);
    } catch (error) {
      // Not every adapter accepts a per-request thinking level. The summary
      // still works with the model's saved defaults.
      if (reasoning.level === "default") throw error;
      configured = configure("default", undefined);
    }
    return {
      config: selected,
      model: configured.model,
      providerOptions: configured.providerOptions,
      contextBudget: summaryBudget(
        selected,
        reasoning.capabilities,
        configured.providerOptions,
        input.chatContextWindow,
      ),
    };
  } catch (error) {
    console.warn("[chat-summary-model]", error);
    return {
      config: input.chat,
      model: input.chatModel,
      providerOptions: input.chatProviderOptions,
      contextBudget: summaryBudget(
        input.chat,
        summaryReasoning(input.chat).capabilities,
        input.chatProviderOptions,
        input.chatContextWindow,
      ),
    };
  }
}

function summaryBudget(
  config: ModelConfigRow,
  capabilities: ModelCapabilities | undefined,
  providerOptions: ConfiguredModel["providerOptions"],
  fallbackWindow: number | undefined,
) {
  const contextWindow =
    resolveModelContextWindow(
      config.contextWindow,
      config.discoveredContextWindow,
      config.providerId,
      config.model,
    ) ?? fallbackWindow;
  if (!contextWindow) return undefined;
  return resolveContextBudget(
    contextWindow,
    capabilities,
    configuredOutputTokens(providerOptions),
  );
}
