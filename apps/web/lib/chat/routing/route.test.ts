import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RoutingSettings } from "@overtchat/shared";
import type { ConditionScorer, ConditionScoringOutcome } from "./types";

const state = vi.hoisted(() => {
  const row = (overrides: Record<string, unknown>) => ({
    id: "model",
    label: "Model",
    modelType: "chat",
    enabled: true,
    apiFormat: "openai-chat",
    baseUrl: "http://model.test/v1",
    apiKey: "key",
    model: "model",
    providerId: "custom",
    headers: null,
    providerOptions: null,
    toolCallingEnabled: true,
    discoveredCapabilities: null,
    contextWindow: null,
    discoveredContextWindow: null,
    reasoningOverride: null,
    credentialScope: "shared",
    pricing: null,
    isRouter: false,
    ...overrides,
  });

  const rows = [
    row({ id: "decision", label: "Decision" }),
    row({ id: "small", label: "Small" }),
    row({ id: "large", label: "Large" }),
    row({ id: "plain", label: "Plain", toolCallingEnabled: false }),
    row({ id: "router", label: "Auto", isRouter: true, toolCallingEnabled: false }),
    row({ id: "tiny", label: "Tiny", contextWindow: 4096 }),
    row({ id: "image", label: "Image", modelType: "image" }),
    row({ id: "per-user", label: "Per user", credentialScope: "user" }),
    row({
      id: "vision",
      label: "Vision",
      discoveredCapabilities: { inputModalities: ["image"] },
    }),
  ];

  const settings = (overrides: Partial<RoutingSettings> = {}): RoutingSettings => ({
    enabled: true,
    decisionModelConfigId: "decision",
    decisionTimeoutMs: 500,
    tiers: { easy: null, medium: null, hard: null },
    defaultModelConfigId: "small",
    threshold: 0.5,
    promptTemplate: "Conversation branch:\n{{history}}",
    truncation: { maxMessages: 6, maxChars: 2000 },
    scoringEngine: "structured_outputs",
    scoringSeed: 0,
    scoringTemperature: 0,
    advancedModelEnabled: false,
    advancedModelConfigId: null,
    patterns: [],
    conditions: [
      {
        id: "complex-reasoning",
        text: "needs a stronger model",
        threshold: 0.2,
        targetModelConfigId: "large",
      },
    ],
    ...overrides,
  });

  return { rows, settings, current: settings() };
});

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db/modelConfigs", () => ({
  getModelConfig: vi.fn(async (id: string) => state.rows.find((r) => r.id === id) ?? null),
  listModelConfigs: vi.fn(async () => state.rows),
  modelConfigForUser: vi.fn((row: { baseUrl: string }) => row),
  getModelUserCredential: vi.fn(() => "user-key"),
}));
vi.mock("./settings", () => ({
  getRoutingSettings: vi.fn(() => state.current),
  clearRoutingSettingsCache: vi.fn(),
}));

import { routeTurn } from "./route";

function input(text: string, extra: Record<string, unknown> = {}) {
  return {
    userId: "user",
    chatId: null,
    text,
    previousText: null,
    images: 0,
    files: 0,
    toolsAvailable: false,
    historyMessages: 1,
    continuation: false,
    ...extra,
  };
}

function scorer(
  scores: Record<string, number> | null,
  reasons?: Record<string, string>,
): ConditionScorer & ReturnType<typeof vi.fn> {
  const outcome: ConditionScoringOutcome = {
    scores,
    ...(reasons ? { reasons } : {}),
    usage: null,
    latencyMs: 12,
    error: scores ? null : "scoring failed",
  };
  return vi.fn(async () => outcome) as ConditionScorer & ReturnType<typeof vi.fn>;
}

describe("routeTurn", () => {
  beforeEach(() => {
    state.current = state.settings();
  });

  it("does nothing when Auto is off or unconfigured", async () => {
    state.current = state.settings({ enabled: false });
    expect(await routeTurn(input("hello"))).toBeNull();

    state.current = state.settings({ defaultModelConfigId: null });
    expect(await routeTurn(input("hello"))).toBeNull();

    state.current = state.settings({ decisionModelConfigId: null });
    expect(await routeTurn(input("hello"))).toBeNull();
  });

  it("matches a pattern first and makes no scoring call", async () => {
    state.current = state.settings({
      patterns: [
        {
          id: "code",
          pattern: "\\brefactor\\b",
          scope: "latest_user_message",
          targetModelConfigId: "large",
        },
      ],
    });
    const score = scorer({ "complex-reasoning": 0.1 });

    const result = await routeTurn(input("Refactor this module", { scorer: score }));

    expect(score).not.toHaveBeenCalled();
    expect(result?.decision).toMatchObject({
      modelConfigId: "large",
      ruleFired: "pattern",
      score: null,
      matchedRuleId: "code",
      decisionModelConfigId: "decision",
    });
    expect(result?.decision.reason).toContain("code");
    expect(result?.modelConfig.id).toBe("large");
  });

  it("last matching pattern wins and branch-scoped patterns read the branch", async () => {
    state.current = state.settings({
      patterns: [
        { id: "first", pattern: "deploy", targetModelConfigId: "small" },
        {
          id: "second",
          pattern: "rollback",
          scope: "conversation_branch",
          targetModelConfigId: "large",
        },
      ],
    });

    const result = await routeTurn(
      input("what happened?", {
        branch: [
          { role: "user", content: "start the deploy" },
          { role: "assistant", content: "done" },
          { role: "user", content: "did the rollback work?" },
        ],
        latestUserMessage: { role: "user", content: "what happened?" },
        scorer: scorer({ "complex-reasoning": 0.1 }),
      }),
    );

    expect(result?.decision.matchedRuleId).toBe("second");
    expect(result?.decision.modelConfigId).toBe("large");
    expect(result?.decision.reason).toContain("conversation branch");
  });

  it("falls back to the default when a pattern target is unavailable", async () => {
    state.current = state.settings({
      patterns: [
        { id: "broken", pattern: "hello", targetModelConfigId: "image" },
      ],
    });

    const result = await routeTurn(input("hello", { scorer: scorer({}) }));

    expect(result?.decision).toMatchObject({
      modelConfigId: "small",
      ruleFired: "default",
      score: null,
      matchedRuleId: null,
    });
    expect(result?.decision.reason).toContain("broken");
  });

  it("scores every condition once and fires the first qualifying condition", async () => {
    state.current = state.settings({
      conditions: [
        { id: "a", text: "a", threshold: 0.5, targetModelConfigId: "large" },
        { id: "b", text: "b", threshold: 0.6, targetModelConfigId: "plain" },
        { id: "c", text: "c", threshold: 0.9, targetModelConfigId: "large" },
      ],
    });
    const score = scorer(
      { a: 0.5, b: 0.7, c: 0.2 },
      { a: "first enough" },
    );

    const result = await routeTurn(input("design a schema", { scorer: score }));

    expect(score).toHaveBeenCalledTimes(1);
    expect(score.mock.calls[0][0].conditions).toHaveLength(3);
    expect(result?.decision).toMatchObject({
      modelConfigId: "large",
      ruleFired: "condition",
      score: 0.5,
      matchedRuleId: "a",
      latencyMs: 12,
    });
    expect(result?.decision.reason).toContain("0.500");
    expect(result?.decision.reason).toContain("first enough");
  });

  it("keeps the earlier condition when qualifying scores tie", async () => {
    state.current = state.settings({
      conditions: [
        { id: "first", text: "a", threshold: 0.4, targetModelConfigId: "large" },
        { id: "second", text: "b", threshold: 0.4, targetModelConfigId: "small" },
      ],
    });

    const result = await routeTurn(
      input("hi", { scorer: scorer({ first: 0.8, second: 0.8 }) }),
    );

    expect(result?.decision.matchedRuleId).toBe("first");
    expect(result?.decision.modelConfigId).toBe("large");
  });

  it("fires inclusively when a score equals the threshold", async () => {
    state.current = state.settings({
      conditions: [{ id: "edge", text: "x", threshold: 0.4, targetModelConfigId: "large" }],
    });

    const result = await routeTurn(
      input("hi", { scorer: scorer({ edge: 0.4 }) }),
    );

    expect(result?.decision.ruleFired).toBe("condition");
    expect(result?.decision.modelConfigId).toBe("large");
    expect(result?.decision.score).toBe(0.4);
  });

  it("uses the general threshold when a condition has none", async () => {
    state.current = state.settings({
      threshold: 0.3,
      conditions: [{ id: "generic", text: "x", targetModelConfigId: "large" }],
    });

    const low = await routeTurn(input("hi", { scorer: scorer({ generic: 0.2 }) }));
    expect(low?.decision.ruleFired).toBe("default");
    expect(low?.decision.score).toBe(0.2);

    const high = await routeTurn(input("hi", { scorer: scorer({ generic: 0.3001 }) }));
    expect(high?.decision.ruleFired).toBe("condition");
    expect(high?.decision.modelConfigId).toBe("large");
    expect(high?.decision.reason).toContain("0.300");
  });

  it("uses the default model when every condition stays below threshold", async () => {
    state.current = state.settings({
      conditions: [
        { id: "a", text: "a", threshold: 0.5, targetModelConfigId: "large" },
      ],
    });

    const result = await routeTurn(input("hi", { scorer: scorer({ a: 0.4 }) }));

    expect(result?.decision).toMatchObject({
      modelConfigId: "small",
      ruleFired: "default",
      score: 0.4,
      matchedRuleId: null,
    });
    expect(result?.decision.reason).toContain("No condition reached");
  });

  it("falls back to the default with the score when a winning condition target is unavailable", async () => {
    state.current = state.settings({
      conditions: [{ id: "a", text: "a", threshold: 0.2, targetModelConfigId: "image" }],
    });

    const result = await routeTurn(
      input("hi", { scorer: scorer({ a: 0.9 }) }),
    );

    expect(result?.decision).toMatchObject({
      modelConfigId: "small",
      ruleFired: "default",
      score: 0.9,
      matchedRuleId: null,
    });
    expect(result?.decision.reason).toContain("missing or unavailable");
  });

  it("falls back to the default when a condition names no target", async () => {
    state.current = state.settings({
      conditions: [
        { id: "a", text: "a", threshold: 0.2, targetModelConfigId: null },
      ],
    });

    const result = await routeTurn(
      input("hi", { scorer: scorer({ a: 0.9 }) }),
    );

    expect(result?.decision.modelConfigId).toBe("small");
    expect(result?.decision.ruleFired).toBe("default");
    expect(result?.decision.score).toBe(0.9);
  });

  it("falls back to the default when scoring fails", async () => {
    state.current = state.settings({
      conditions: [{ id: "a", text: "a", threshold: 0.2, targetModelConfigId: "large" }],
    });

    const result = await routeTurn(
      input("hi", { scorer: scorer(null) }),
    );

    expect(result?.decision).toMatchObject({
      modelConfigId: "small",
      ruleFired: "default",
      score: null,
      matchedRuleId: null,
    });
    expect(result?.decision.reason).toContain("scoring failed");
  });

  it("falls back to the default when scoring returns no usable scores", async () => {
    state.current = state.settings({
      conditions: [{ id: "a", text: "a", threshold: 0.2, targetModelConfigId: "large" }],
    });

    const result = await routeTurn(
      input("hi", { scorer: scorer({ other: 0.9 }) }),
    );

    expect(result?.decision.modelConfigId).toBe("small");
    expect(result?.decision.reason).toContain("no scores");
  });

  it("makes no scoring call and uses the default when no condition matches", async () => {
    state.current = state.settings({ conditions: [], patterns: [] });
    const score = scorer({ a: 1 });

    const result = await routeTurn(input("hi", { scorer: score }));

    expect(score).not.toHaveBeenCalled();
    expect(result?.decision).toMatchObject({
      modelConfigId: "small",
      ruleFired: "default",
      score: null,
      matchedRuleId: null,
    });
  });

  it("checks tools, vision, and context needs against targets and the default", async () => {
    state.current = state.settings({
      defaultModelConfigId: "plain",
      conditions: [{ id: "a", text: "a", threshold: 0.2, targetModelConfigId: "plain" }],
    });

    expect(
      await routeTurn(input("search", { toolsAvailable: true, scorer: scorer({ a: 0.9 }) })),
    ).toBeNull();

    state.current = state.settings({
      defaultModelConfigId: "plain",
      patterns: [{ id: "p", pattern: "search", targetModelConfigId: "large" }],
    });

    const toolsResult = await routeTurn(input("search", { toolsAvailable: true }));
    expect(toolsResult?.decision.modelConfigId).toBe("large");

    state.current = state.settings({ defaultModelConfigId: "small" });
    expect(
      await routeTurn(
        input("see this", {
          images: 1,
          scorer: scorer({ "complex-reasoning": 0.1 }),
        }),
      ),
    ).toBeNull();

    state.current = state.settings({ defaultModelConfigId: "vision" });
    const visionResult = await routeTurn(
      input("see this", {
        images: 1,
        scorer: scorer({ "complex-reasoning": 0.1 }),
      }),
    );
    expect(visionResult?.decision.modelConfigId).toBe("vision");

    state.current = state.settings({
      defaultModelConfigId: "tiny",
      conditions: [{ id: "a", text: "a", threshold: 0.2, targetModelConfigId: "tiny" }],
    });
    const bigContext = "x".repeat(120_000);
    expect(await routeTurn(input(bigContext, { scorer: scorer({ a: 0.9 }) }))).toBeNull();
  });

  it("never routes to the router row, image model, or per-user model", async () => {
    state.current = state.settings({
      defaultModelConfigId: "router",
      patterns: [
        { id: "p1", pattern: "hello", targetModelConfigId: "router" },
        { id: "p2", pattern: "hello", targetModelConfigId: "image" },
        { id: "p3", pattern: "hello", targetModelConfigId: "per-user" },
      ],
    });

    const result = await routeTurn(input("hello"));
    expect(result).toBeNull();
  });
});
