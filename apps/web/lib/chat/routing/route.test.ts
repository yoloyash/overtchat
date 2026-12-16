import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RoutingSettings } from "@overtchat/shared";
import type { Classification } from "./types";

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
    ...overrides,
  });

  const rows = [
    row({ id: "decision", label: "Decision" }),
    row({ id: "small", label: "Small" }),
    row({ id: "large", label: "Large" }),
    row({ id: "plain", label: "Plain", toolCallingEnabled: false }),
  ];

  const settings = (overrides: Partial<RoutingSettings> = {}): RoutingSettings => ({
    enabled: true,
    decisionModelConfigId: "decision",
    decisionTimeoutMs: 500,
    tiers: {
      easy: { modelConfigId: "small", fallbackModelConfigIds: [] },
      medium: { modelConfigId: "small", fallbackModelConfigIds: [] },
      hard: { modelConfigId: "large", fallbackModelConfigIds: [] },
    },
    ...overrides,
  });

  return {
    rows,
    settings,
    current: settings(),
  };
});

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db/modelConfigs", () => ({
  getModelConfig: vi.fn(async (id: string) => state.rows.find((r) => r.id === id) ?? null),
  listModelConfigs: vi.fn(async () => state.rows),
  modelConfigForUser: vi.fn((row: unknown) => row),
  getModelUserCredential: vi.fn(() => "user-key"),
}));
vi.mock("@/lib/chat/routing/settings", () => ({
  getRoutingSettings: vi.fn(() => state.current),
  routingSettingsKey: vi.fn(() => "settings-key"),
}));

import { routeTurn } from "./route";
import { resetRoutingCaches } from "./route";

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
    previousTier: null,
    ...extra,
  };
}

function classifier(classification: Classification | null) {
  return vi.fn(async () => classification);
}

describe("routeTurn", () => {
  beforeEach(() => {
    state.current = state.settings();
    resetRoutingCaches();
  });

  it("does nothing when Auto is off", async () => {
    state.current = state.settings({ enabled: false });

    expect(await routeTurn(input("hello"))).toBeNull();
  });

  it("does nothing when no tier names a model", async () => {
    state.current = state.settings({
      tiers: { easy: null, medium: null, hard: null },
    });

    expect(await routeTurn(input("hello"))).toBeNull();
  });

  it("obeys a tier hint without calling the classifier", async () => {
    const classify = classifier({ tier: "hard", confidence: 1, reason: "x" });

    const result = await routeTurn(
      input("a long and complicated request", { hint: "easy", classify }),
    );

    expect(classify).not.toHaveBeenCalled();
    expect(result?.decision.tier).toBe("easy");
    expect(result?.decision.source).toBe("user_hint");
    expect(result?.modelConfig.id).toBe("small");
  });

  it("runs the turn on the tier's model", async () => {
    const result = await routeTurn(
      input("design a schema", {
        classify: classifier({ tier: "hard", confidence: 0.9, reason: "design" }),
      }),
    );

    expect(result?.decision).toMatchObject({
      tier: "hard",
      source: "classifier",
      modelConfigId: "large",
      decisionModelConfigId: "decision",
    });
    expect(result?.modelConfig.id).toBe("large");
  });

  it("falls back to the heuristic when the classifier gives nothing", async () => {
    const result = await routeTurn(
      input("Refactor this module so the database layer is testable", {
        classify: classifier(null),
      }),
    );

    expect(result?.decision.source).toBe("heuristic");
    expect(result?.decision.tier).toBe("hard");
  });

  it("steps to the middle tier rather than jumping on an unsure answer", async () => {
    const result = await routeTurn(
      input("and then?", {
        previousTier: "easy",
        continuation: true,
        classify: classifier({ tier: "hard", confidence: 0.4, reason: "maybe" }),
      }),
    );

    expect(result?.decision.tier).toBe("medium");
    expect(result?.decision.reason).toContain("Kept one step");
  });

  it("takes the tier's fallback when its own model cannot run the turn", async () => {
    state.current = state.settings({
      tiers: {
        easy: { modelConfigId: "small", fallbackModelConfigIds: [] },
        medium: { modelConfigId: "small", fallbackModelConfigIds: [] },
        hard: { modelConfigId: "plain", fallbackModelConfigIds: ["large"] },
      },
    });

    const result = await routeTurn(
      input("search for the current rate", {
        toolsAvailable: true,
        classify: classifier({ tier: "hard", confidence: 0.9, reason: "tools" }),
      }),
    );

    expect(result?.modelConfig.id).toBe("large");
    expect(result?.decision.fallbackFrom).toBe("plain");
  });

  it("climbs to the middle tier when the asked-for tier is unusable", async () => {
    state.current = state.settings({
      tiers: {
        easy: { modelConfigId: "plain", fallbackModelConfigIds: [] },
        medium: { modelConfigId: "small", fallbackModelConfigIds: [] },
        hard: { modelConfigId: "large", fallbackModelConfigIds: [] },
      },
    });

    const result = await routeTurn(
      input("hi", { toolsAvailable: true, hint: "easy" }),
    );

    expect(result?.decision.tier).toBe("easy");
    expect(result?.modelConfig.id).toBe("small");
    expect(result?.decision.fallbackFrom).toBe("plain");
  });

  it("answers on the chat's own model when nothing fits", async () => {
    for (const row of state.rows) row.toolCallingEnabled = false;

    const classify = classifier({ tier: "hard", confidence: 1, reason: "x" });

    expect(
      await routeTurn(input("use the tool", { toolsAvailable: true, classify })),
    ).toBeNull();
    // The decision would be unusable, so it is never asked for.
    expect(classify).not.toHaveBeenCalled();

    for (const row of state.rows) row.toolCallingEnabled = true;
  });
});
