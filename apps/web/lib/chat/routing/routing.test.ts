import { describe, expect, it } from "vitest";
import {
  defaultRoutingSettings,
  modelSelectionOf,
  parseRoutingSettings,
  readTierHint,
  routingChipLabel,
  routingConfigured,
  routingMissingParts,
  ROUTER_MODEL_CONFIG_ID,
  DEFAULT_ROUTING_SETTINGS,
  DEFAULT_ROUTER_CONDITION_THRESHOLD,
  DEFAULT_ROUTER_SCORING_TEMPERATURE,
  DEFAULT_ROUTER_THRESHOLD,
} from "@overtchat/shared";

describe("routing settings", () => {
  it("ships with one scored condition and off by default", () => {
    const settings = defaultRoutingSettings();
    expect(settings.enabled).toBe(false);
    expect(settings.patterns).toEqual([]);
    expect(settings.conditions).toHaveLength(1);
    expect(settings.conditions[0]).toMatchObject({
      id: "complex-reasoning",
      threshold: DEFAULT_ROUTER_CONDITION_THRESHOLD,
      targetModelConfigId: null,
    });
    expect(settings.threshold).toBe(DEFAULT_ROUTER_THRESHOLD);
    expect(settings.scoringTemperature).toBe(DEFAULT_ROUTER_SCORING_TEMPERATURE);
    expect(settings.advancedModelEnabled).toBe(false);
    expect(settings.advancedModelConfigId).toBeNull();
  });

  it("requires a scoring model and a default model before Auto runs", () => {
    const settings = defaultRoutingSettings();
    expect(routingConfigured(settings)).toBe(false);
    expect(routingMissingParts(settings)).toEqual([
      "scoring model",
      "default model",
    ]);
    expect(
      routingConfigured({
        ...settings,
        decisionModelConfigId: "decision",
        defaultModelConfigId: "default",
      }),
    ).toBe(true);
    expect(
      routingMissingParts({
        decisionModelConfigId: "decision",
        defaultModelConfigId: "default",
      }),
    ).toEqual([]);
  });

  it("reads older stored settings without losing defaults", () => {
    const parsed = parseRoutingSettings({
      enabled: true,
      decisionModelConfigId: "decision",
      defaultModelConfigId: "default",
    });
    expect(parsed.enabled).toBe(true);
    expect(parsed.threshold).toBe(DEFAULT_ROUTING_SETTINGS.threshold);
    expect(parsed.conditions).toHaveLength(1);
    expect(parsed.scoringSeed).toBe(DEFAULT_ROUTING_SETTINGS.scoringSeed);
    expect(parsed.scoringTemperature).toBe(
      DEFAULT_ROUTING_SETTINGS.scoringTemperature,
    );
    expect(parsed.advancedModelEnabled).toBe(false);
    expect(parsed.advancedModelConfigId).toBeNull();
  });

  it("clears conditions with a missing threshold rather than rejecting them", () => {
    const parsed = parseRoutingSettings({
      conditions: [{ id: "x", text: "hard?", targetModelConfigId: null }],
    });
    expect(parsed.conditions[0].threshold).toBeUndefined();
  });
});

describe("selection and labels", () => {
  it("treats auto as the selection itself", () => {
    expect(modelSelectionOf({ modelSelectionMode: "auto", modelConfigId: "x" })).toEqual({
      mode: "auto",
    });
    expect(modelSelectionOf({ modelSelectionMode: null, modelConfigId: "x" })).toEqual({
      mode: "manual",
      modelConfigId: "x",
    });
  });

  it("names the router row and builds a chip from the rule alone", () => {
    expect(ROUTER_MODEL_CONFIG_ID).toBe("router");
    expect(
      routingChipLabel({
        modelConfigId: "large",
        ruleFired: "condition",
        score: 0.8,
        matchedRuleId: "complex-reasoning",
        reason: "x",
        decisionModelConfigId: "decision",
        latencyMs: 1,
      }),
    ).toBe("Auto · Condition");
  });

  it("still reads a legacy tier hint without using it for routing", () => {
    expect(readTierHint("/hard design this")).toEqual({
      tier: "hard",
      text: "design this",
    });
    expect(readTierHint("/harder")).toBeNull();
  });
});
