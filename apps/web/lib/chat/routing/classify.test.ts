import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createConfiguredLanguageModel: vi.fn(),
  generateObject: vi.fn(),
  generateText: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("ai", () => ({
  generateObject: mocks.generateObject,
  generateText: mocks.generateText,
}));
vi.mock("@/lib/providers/server/registry", () => ({
  createConfiguredLanguageModel: mocks.createConfiguredLanguageModel,
}));

import type { ModelConfigRow } from "@/lib/db/modelConfigs";
import type { RouterConfigRow } from "@overtchat/shared";
import { scoreConditions } from "./classify";

const config = (discoveredCapabilities: ModelConfigRow["discoveredCapabilities"] = null) =>
  ({
    id: "decision",
    providerId: "custom",
    apiFormat: "openai-chat",
    baseUrl: "http://model.test/v1",
    apiKey: "key",
    headers: null,
    model: "qwen4-35b-a3b",
    providerOptions: null,
    toolCallingEnabled: false,
    discoveredCapabilities,
    reasoningOverride: null,
    pricing: null,
  }) as unknown as ModelConfigRow;

const routerConfig = (scoringEngine: RouterConfigRow["scoringEngine"]): RouterConfigRow => ({
  enabled: true,
  decisionModelConfigId: "decision",
  decisionTimeoutMs: 15000,
  tiers: { easy: null, medium: null, hard: null },
  defaultModelConfigId: "small",
  threshold: 0.5,
  patterns: [],
  conditions: [],
  promptTemplate: "Conversation branch:\n{{history}}",
  truncation: { maxMessages: 6, maxChars: 2000 },
  scoringEngine,
  scoringSeed: 0,
});

const condition = {
  id: "complex-reasoning",
  text: "needs a stronger model",
  threshold: 0.2,
  targetModelConfigId: "large",
};

const usage = { inputTokens: 10, outputTokens: 5, totalTokens: 15 };

describe("scoreConditions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.createConfiguredLanguageModel.mockReturnValue({
      model: {},
      providerOptions: undefined,
    });
  });

  it("uses structured outputs when the model advertises the capability", async () => {
    mocks.generateObject.mockResolvedValue({
      object: { scores: [{ conditionId: "complex-reasoning", score: 0.93 }] },
      usage,
      finishReason: "stop",
    });

    const outcome = await scoreConditions({
      config: config({ structuredOutput: true }),
      routerConfig: routerConfig("structured_outputs"),
      branch: [{ role: "user", content: "prove this protocol" }],
      latestUserMessage: { role: "user", content: "prove this protocol" },
      conditions: [condition],
    });

    expect(mocks.createConfiguredLanguageModel).toHaveBeenCalledWith(
      expect.objectContaining({ supportsStructuredOutput: true }),
    );
    expect(mocks.generateObject).toHaveBeenCalledTimes(1);
    expect(mocks.generateText).not.toHaveBeenCalled();
    expect(outcome.scores).toEqual({ "complex-reasoning": 0.93 });
  });

  it("falls back to JSON completion when structured output is not advertised", async () => {
    mocks.generateText.mockResolvedValue({
      text: JSON.stringify({ scores: [{ conditionId: "complex-reasoning", score: 0.55 }] }),
      usage,
      finishReason: "stop",
    });

    const outcome = await scoreConditions({
      config: config(null),
      routerConfig: routerConfig("structured_outputs"),
      branch: [{ role: "user", content: "integrate this" }],
      latestUserMessage: { role: "user", content: "integrate this" },
      conditions: [condition],
    });

    expect(mocks.createConfiguredLanguageModel).toHaveBeenCalledWith(
      expect.objectContaining({ supportsStructuredOutput: false }),
    );
    expect(mocks.generateObject).not.toHaveBeenCalled();
    expect(mocks.generateText).toHaveBeenCalledTimes(1);
    expect(outcome.scores).toEqual({ "complex-reasoning": 0.55 });
  });
});
