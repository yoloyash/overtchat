import { describe, expect, it } from "vitest";
import { i18n } from "@overtchat/shared/i18n";
import {
  overrideFromControls,
  reasoningControlsFromOverride,
  reasoningLevelsFromOverride,
  reasoningOptionsForControls,
  reasoningOverrideIssue,
  supportsReasoningOverride,
  withDefaultReasoningLevel,
} from "./reasoning";

describe("mobile reasoning settings", () => {
  it("offers thinking levels only for providers with request-field overrides", () => {
    expect(supportsReasoningOverride("vllm", "auto")).toBe(true);
    expect(supportsReasoningOverride("llamacpp", "auto")).toBe(true);
    expect(supportsReasoningOverride("sglang", "auto")).toBe(true);
    expect(supportsReasoningOverride("openrouter", "auto")).toBe(true);
    expect(supportsReasoningOverride("custom", "openai-chat")).toBe(true);
    expect(supportsReasoningOverride("custom", "openai-responses")).toBe(false);
    expect(supportsReasoningOverride("openai", "auto")).toBe(false);
  });

  it("orders distinct levels after the on/off toggle", () => {
    expect(
      reasoningOptionsForControls({
        toggle: true,
        defaultLevel: "medium",
        efforts: ["low", "medium", "high"],
      }),
    ).toEqual(["off", "low", "medium", "high"]);
    expect(
      reasoningOptionsForControls({ toggle: true, defaultLevel: "on" }),
    ).toEqual(["on", "off"]);
  });

  it("creates request fields that match the automatic controls", () => {
    const override = overrideFromControls({
      toggle: true,
      defaultLevel: "medium",
      efforts: ["low", "medium", "high"],
    });
    expect(override.defaultLevel).toBe("medium");
    expect(Object.keys(override.requests)).toEqual([
      "off",
      "low",
      "medium",
      "high",
    ]);
    expect(reasoningControlsFromOverride(override)).toMatchObject({
      toggle: true,
      defaultLevel: "medium",
      efforts: ["low", "medium", "high"],
    });
  });

  it("lists configured levels even before a default is chosen", () => {
    expect(
      reasoningLevelsFromOverride({
        requests: {
          low: { reasoning_effort: "low" },
          high: { reasoning_effort: "high" },
        },
      }),
    ).toEqual(["low", "high"]);
  });

  it("changes only the default and keeps custom request fields", () => {
    const override = {
      defaultLevel: "medium" as const,
      requests: {
        low: { thinking: { budget_tokens: 1024 } },
        medium: { thinking: { budget_tokens: 4096 } },
        high: { thinking: { budget_tokens: 8192 } },
      },
    };
    const next = withDefaultReasoningLevel(override, "high");
    expect(next.defaultLevel).toBe("high");
    expect(next.requests).toBe(override.requests);
  });

  it("rejects a missing or unknown default level", () => {
    expect(
      reasoningOverrideIssue(
        {
          requests: {
            on: { chat_template_kwargs: { enable_thinking: true } },
            off: { chat_template_kwargs: { enable_thinking: false } },
          },
        },
        i18n.t,
      ),
    ).toBeTruthy();
    expect(
      reasoningOverrideIssue(
        {
          defaultLevel: "medium",
          requests: { low: { reasoning_effort: "low" } },
        },
        i18n.t,
      ),
    ).toBeTruthy();
    expect(
      reasoningOverrideIssue(
        {
          defaultLevel: "off",
          requests: {
            on: { chat_template_kwargs: { enable_thinking: true } },
            off: { chat_template_kwargs: { enable_thinking: false } },
          },
        },
        i18n.t,
      ),
    ).toBeUndefined();
  });
});
