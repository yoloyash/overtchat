import { describe, expect, it } from "vitest";
import { heuristicClassification, stabilizeTier } from "./heuristic";
import { ROUTING_PROMPTS } from "./prompts.fixture";
import type { RoutingFacts } from "./types";

function facts(prompt: (typeof ROUTING_PROMPTS)[number]): RoutingFacts {
  return {
    text: prompt.text,
    previousText: prompt.continuation ? "An earlier answer." : null,
    images: 0,
    files: prompt.files ?? 0,
    toolsAvailable: prompt.toolsAvailable ?? false,
    continuation: prompt.continuation ?? false,
    historyMessages: 2,
    estimatedInputTokens: 100,
  };
}

describe("routing fixture", () => {
  it("holds forty prompts across every tier", () => {
    // The fixture is the yardstick for the classifier: too few prompts per tier
    // makes a routing change look safe when it only re-reads the same case.
    expect(ROUTING_PROMPTS).toHaveLength(40);
    for (const tier of ["easy", "medium", "hard"] as const) {
      expect(
        ROUTING_PROMPTS.filter((prompt) => prompt.tier === tier).length,
      ).toBeGreaterThanOrEqual(10);
    }
  });

  it("keeps the fallback heuristic on the fixture's own answer", () => {
    for (const prompt of ROUTING_PROMPTS) {
      expect(
        heuristicClassification(facts(prompt)).tier,
        prompt.text,
      ).toBe(prompt.heuristicTier);
    }
  });

  it("never falls back below medium for a long message", () => {
    const long = { ...ROUTING_PROMPTS[0], text: "hi ".repeat(300), files: 0 };
    expect(heuristicClassification(facts(long)).tier).toBe("hard");
  });

  it("treats a short follow-up as medium rather than easy", () => {
    // "thanks!" alone is easy, but the same words continuing a conversation
    // could be answering a hard question, and the router cannot see that.
    const follow = ROUTING_PROMPTS.find((prompt) => prompt.text === "thanks!")!;
    expect(
      heuristicClassification({ ...facts(follow), continuation: true }).tier,
    ).toBe("medium");
  });
});

describe("tier stability", () => {
  it("moves one step at a time when it is unsure", () => {
    expect(stabilizeTier("hard", "easy", 0.4)).toEqual({
      tier: "medium",
      stepped: true,
    });
    expect(stabilizeTier("easy", "hard", 0.4)).toEqual({
      tier: "medium",
      stepped: true,
    });
  });

  it("trusts a confident jump", () => {
    expect(stabilizeTier("hard", "easy", 0.9)).toEqual({
      tier: "hard",
      stepped: false,
    });
  });

  it("leaves a first turn and a same-tier turn alone", () => {
    expect(stabilizeTier("hard", null, 0.2)).toEqual({
      tier: "hard",
      stepped: false,
    });
    expect(stabilizeTier("medium", "medium", 0.2)).toEqual({
      tier: "medium",
      stepped: false,
    });
  });
});
