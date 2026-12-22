import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { ModelRouterConfig } from "@overtchat/shared/admin-settings";
import {
  ROUTER_PATTERNS_TIMEOUT_MS,
  resolveRoute,
  type RouterMessage,
} from "./resolve";

const router: ModelRouterConfig = {
  patterns: [
    { pattern: "^/code\\b", modelConfigId: "coder" },
    { pattern: "translate", modelConfigId: "translator" },
  ],
  conditions: [
    { condition: "needs careful reasoning", modelConfigId: "thinker" },
    { condition: "is small talk", modelConfigId: "small" },
  ],
  defaultModelConfigId: "default",
  scoring: { modelConfigId: "scorer", threshold: 0.5 },
};

const user = (text: string): RouterMessage => ({ role: "user", text });
const everything = () => true;

function resolve(
  conversation: RouterMessage[],
  options: {
    router?: ModelRouterConfig;
    scores?: number[] | null;
    exists?: (id: string) => boolean;
    fits?: (id: string) => boolean;
  } = {},
) {
  const score = vi.fn(async () =>
    options.scores === undefined ? null : options.scores,
  );
  return {
    score,
    choice: resolveRoute({
      router: options.router ?? router,
      conversation,
      exists: options.exists ?? everything,
      fits: options.fits ?? options.exists ?? everything,
      score,
    }),
  };
}

describe("patterns", () => {
  it("sends the turn to the first pattern that matches, without scoring", async () => {
    const { choice, score } = resolve([user("/code and translate this")]);
    await expect(choice).resolves.toEqual({
      modelConfigId: "coder",
      rule: "pattern",
    });
    expect(score).not.toHaveBeenCalled();
  });

  it("ignores case and reads every message of the conversation", async () => {
    const { choice } = resolve([
      user("Please TRANSLATE this letter"),
      { role: "assistant", text: "Here it is." },
      user("thanks, and the next one"),
    ]);
    await expect(choice).resolves.toEqual({
      modelConfigId: "translator",
      rule: "pattern",
    });
  });

  it("skips a pattern that is not a valid expression", async () => {
    const { choice } = resolve([user("anything (")], {
      router: {
        ...router,
        patterns: [{ pattern: "(", modelConfigId: "coder" }],
        conditions: [],
        scoring: null,
      },
    });
    await expect(choice).resolves.toEqual({
      modelConfigId: "default",
      rule: "default",
    });
  });

  it("gives up on patterns that would hold the server, and routes without them", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const started = performance.now();
    const { choice, score } = resolve([user(`${"a".repeat(64)}!`)], {
      router: {
        ...router,
        patterns: [
          { pattern: "(a+)+$", modelConfigId: "coder" },
          { pattern: "a", modelConfigId: "translator" },
        ],
      },
      scores: [0.9, 0.1],
    });

    await expect(choice).resolves.toEqual({
      modelConfigId: "thinker",
      rule: "condition",
    });
    expect(score).toHaveBeenCalledTimes(1);
    expect(performance.now() - started).toBeLessThan(
      ROUTER_PATTERNS_TIMEOUT_MS * 8,
    );
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();

    // The next turn's patterns match as before.
    await expect(
      resolve([user("/code a parser")]).choice,
    ).resolves.toMatchObject({ modelConfigId: "coder" });
  });
});

describe("conditions", () => {
  it("scores every condition in one call and takes the likeliest", async () => {
    const { choice, score } = resolve([user("hello there")], {
      scores: [0.2, 0.9],
    });
    await expect(choice).resolves.toEqual({
      modelConfigId: "small",
      rule: "condition",
    });
    expect(score).toHaveBeenCalledTimes(1);
    expect(score).toHaveBeenCalledWith([
      "needs careful reasoning",
      "is small talk",
    ]);
  });

  it("gives a tie to the condition listed higher", async () => {
    const { choice } = resolve([user("hello")], { scores: [0.7, 0.7] });
    await expect(choice).resolves.toMatchObject({ modelConfigId: "thinker" });
  });

  it("wins at the threshold and loses just below it", async () => {
    await expect(
      resolve([user("hello")], { scores: [0.5, 0.1] }).choice,
    ).resolves.toEqual({ modelConfigId: "thinker", rule: "condition" });
    await expect(
      resolve([user("hello")], { scores: [0.49, 0.1] }).choice,
    ).resolves.toEqual({ modelConfigId: "default", rule: "default" });
  });

  it("falls back to the default model when scoring fails", async () => {
    const { choice, score } = resolve([user("hello")], { scores: null });
    await expect(choice).resolves.toEqual({
      modelConfigId: "default",
      rule: "default",
    });
    expect(score).toHaveBeenCalledTimes(1);
  });

  it("does not score a router that has no conditions", async () => {
    const { choice, score } = resolve([user("hello")], {
      router: { ...router, conditions: [], scoring: null },
    });
    await expect(choice).resolves.toEqual({
      modelConfigId: "default",
      rule: "default",
    });
    expect(score).not.toHaveBeenCalled();
  });
});

describe("models that cannot take the turn", () => {
  it("gives a choice that does not fit to the default model", async () => {
    const { choice } = resolve([user("/code this")], {
      fits: (id) => id !== "coder",
    });
    await expect(choice).resolves.toEqual({
      modelConfigId: "default",
      rule: "default",
    });
  });

  it("looks through the router's other models when the default does not fit either", async () => {
    const { choice } = resolve([user("/code this")], {
      fits: (id) => id === "small",
    });
    await expect(choice).resolves.toEqual({
      modelConfigId: "small",
      rule: "default",
    });
  });

  it("keeps its choice when no model fits, so the turn runs as if picked by hand", async () => {
    const { choice } = resolve([user("/code this")], { fits: () => false });
    await expect(choice).resolves.toEqual({
      modelConfigId: "coder",
      rule: "pattern",
    });
  });

  it("uses the default model when the chosen one is gone", async () => {
    const { choice } = resolve([user("/code this")], {
      exists: (id) => id !== "coder",
      fits: () => false,
    });
    await expect(choice).resolves.toEqual({
      modelConfigId: "default",
      rule: "default",
    });
  });

  it("has nothing to offer when neither the choice nor the default is left", async () => {
    const { choice } = resolve([user("hello")], {
      scores: [0.1, 0.1],
      exists: (id) => id === "coder",
      fits: () => false,
    });
    await expect(choice).resolves.toBeNull();
  });
});
