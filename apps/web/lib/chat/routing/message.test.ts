import { describe, expect, it } from "vitest";
import { readMessageRouting } from "@overtchat/shared";

const routing = {
  modelConfigId: "picked",
  modelLabel: "Picked model",
  rule: "condition",
};

describe("reading a reply's routing", () => {
  it("reads the model a router picked", () => {
    expect(readMessageRouting({ metadata: { routing } })).toEqual(routing);
  });

  it("treats a rule it does not know as the default", () => {
    expect(
      readMessageRouting({ metadata: { routing: { ...routing, rule: "random" } } }),
    ).toEqual({ ...routing, rule: "default" });
  });

  it.each([
    ["a reply without metadata", {}],
    ["a reply that was not routed", { metadata: { stats: {} } }],
    ["routing that is not an object", { metadata: { routing: "picked" } }],
    ["a missing model", { metadata: { routing: { ...routing, modelConfigId: "" } } }],
    ["a missing label", { metadata: { routing: { ...routing, modelLabel: 4 } } }],
  ])("reads nothing from %s", (_name, message) => {
    expect(readMessageRouting(message)).toBeNull();
  });
});
