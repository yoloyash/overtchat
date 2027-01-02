import { describe, expect, it } from "vitest";
import { ModelRouterInputSchema } from "./router";

const base = {
  label: "Auto",
  router: {
    patterns: [],
    conditions: [],
    defaultModelConfigId: "default",
    scoring: null,
  },
};

describe("router input", () => {
  it("accepts a router with only a default model, on by default", () => {
    expect(ModelRouterInputSchema.parse(base)).toEqual({
      label: "Auto",
      enabled: true,
      router: {
        patterns: [],
        conditions: [],
        defaultModelConfigId: "default",
        scoring: null,
      },
    });
  });

  it("requires a name and a default model", () => {
    expect(ModelRouterInputSchema.safeParse({ ...base, label: " " }).success)
      .toBe(false);
    expect(
      ModelRouterInputSchema.safeParse({
        ...base,
        router: { ...base.router, defaultModelConfigId: "" },
      }).success,
    ).toBe(false);
  });

  it("rejects a pattern that is not a regular expression", () => {
    const result = ModelRouterInputSchema.safeParse({
      ...base,
      router: {
        ...base.router,
        patterns: [{ pattern: "(", modelConfigId: "coder" }],
      },
    });
    expect(result.success).toBe(false);
  });

  it("needs a scoring model once there are conditions, and defaults its threshold", () => {
    const conditions = [
      { condition: "needs careful reasoning", modelConfigId: "thinker" },
    ];
    expect(
      ModelRouterInputSchema.safeParse({
        ...base,
        router: { ...base.router, conditions },
      }).success,
    ).toBe(false);
    expect(
      ModelRouterInputSchema.parse({
        ...base,
        router: {
          ...base.router,
          conditions,
          scoring: { modelConfigId: "scorer" },
        },
      }).router.scoring,
    ).toEqual({ modelConfigId: "scorer", threshold: 0.5 });
  });

  it.each([-0.1, 1.1])("rejects a threshold of %s", (threshold) => {
    expect(
      ModelRouterInputSchema.safeParse({
        ...base,
        router: {
          ...base.router,
          conditions: [{ condition: "x", modelConfigId: "thinker" }],
          scoring: { modelConfigId: "scorer", threshold },
        },
      }).success,
    ).toBe(false);
  });

  it("drops a scoring model that has no conditions to score", () => {
    expect(
      ModelRouterInputSchema.parse({
        ...base,
        router: {
          ...base.router,
          scoring: { modelConfigId: "scorer", threshold: 0.8 },
        },
      }).router.scoring,
    ).toBeNull();
  });
});
