import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { parseConditionScores } from "./prompt";

const conditions = [
  { id: "a", text: "a", targetModelConfigId: "large" },
  { id: "b", text: "b", targetModelConfigId: null },
];

describe("parseConditionScores", () => {
  it("reads scores from fenced JSON with prose around it", () => {
    const parsed = parseConditionScores(
      'Sure.\n```json\n{"scores":[{"conditionId":"a","score":0.8,"reason":"deep"}]}\n```\nDone.',
      conditions,
    );
    expect(parsed).toEqual({ scores: { a: 0.8 }, reasons: { a: "deep" } });
  });

  it("ignores braces inside strings when finding the object end", () => {
    const parsed = parseConditionScores(
      'Result: {"scores":{"a":{"score":0.6,"reason":"braces {like this}"}}} trailing }',
      conditions,
    );
    expect(parsed?.scores.a).toBe(0.6);
    expect(parsed?.reasons?.a).toContain("{like this}");
  });

  it("skips a malformed object before a valid one", () => {
    const parsed = parseConditionScores('{oops} {"a": 0.4, "b": 0.2}', conditions);
    expect(parsed?.scores).toEqual({ a: 0.4, b: 0.2 });
  });

  it("returns null when no object has usable condition scores", () => {
    expect(parseConditionScores("no JSON here", conditions)).toBeNull();
    expect(parseConditionScores('{"other":0.9}', conditions)).toBeNull();
  });
});
