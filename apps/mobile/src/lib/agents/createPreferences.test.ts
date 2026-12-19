import { beforeEach, describe, expect, it, vi } from "vitest";

const storage = vi.hoisted(() => new Map<string, string>());
vi.mock("expo-secure-store", () => ({
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => storage.set(key, value),
}));

import {
  mergeAgentProviderPreferences,
  parseAgentCreatePreferences,
  readAgentProviderPreferences,
  rememberAgentProviderPreferences,
} from "./createPreferences";

beforeEach(() => storage.clear());

describe("agent create preferences", () => {
  it("keeps model-specific reasoning choices when another model changes", () => {
    const first = mergeAgentProviderPreferences({
      preferences: {},
      provider: "omp",
      updates: {
        model: "openai/gpt-5",
        thinkingByModel: { "openai/gpt-5": "high" },
      },
    });
    expect(
      mergeAgentProviderPreferences({
        preferences: first,
        provider: "omp",
        updates: {
          model: "anthropic/claude",
          thinkingByModel: { "anthropic/claude": "medium" },
        },
      }),
    ).toEqual({
      providerPreferences: {
        omp: {
          model: "anthropic/claude",
          thinkingByModel: {
            "openai/gpt-5": "high",
            "anthropic/claude": "medium",
          },
        },
      },
    });
  });

  it("accepts what the web stores and rejects malformed payloads", () => {
    const preferences = {
      providerPreferences: {
        opencode: {
          model: "anthropic/claude-sonnet-4-5",
          mode: "build",
          thinkingByModel: { "anthropic/claude-sonnet-4-5": "max-reasoning" },
        },
        hermes: { model: "openrouter:test/model", mode: "default" },
      },
    };
    expect(parseAgentCreatePreferences(preferences)).toEqual(preferences);
    for (const malformed of [
      null,
      [],
      "claude",
      { providerPreferences: { omp: { mode: 42 } } },
      { providerPreferences: { omp: { thinkingByModel: { a: 1 } } } },
      { providerPreferences: { omp: { thinkingByModel: [] } } },
      { providerPreferences: { omp: { model: "a", extra: true } } },
      { providerPreferences: { unknown: { model: "a" } } },
      { providerPreferences: [] },
      { other: {} },
    ])
      expect(parseAgentCreatePreferences(malformed)).toEqual({});
  });

  it("remembers choices per agent on the device", () => {
    expect(readAgentProviderPreferences("codex")).toBeUndefined();
    rememberAgentProviderPreferences("codex", {
      model: "gpt-5",
      thinkingByModel: { "gpt-5": "high" },
    });
    rememberAgentProviderPreferences("codex", { mode: "safe" });
    rememberAgentProviderPreferences("claude", { model: "haiku" });
    expect(readAgentProviderPreferences("codex")).toEqual({
      model: "gpt-5",
      mode: "safe",
      thinkingByModel: { "gpt-5": "high" },
    });
    expect(readAgentProviderPreferences("claude")).toEqual({ model: "haiku" });
  });

  it("starts over when the stored value is unreadable", () => {
    storage.set("overtchat.agentCreatePreferences", "{not json");
    expect(readAgentProviderPreferences("codex")).toBeUndefined();
    rememberAgentProviderPreferences("codex", { model: "gpt-5" });
    expect(readAgentProviderPreferences("codex")).toEqual({ model: "gpt-5" });
  });
});
