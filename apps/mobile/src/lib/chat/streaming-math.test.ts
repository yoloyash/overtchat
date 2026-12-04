import { describe, expect, it } from "vitest";
import { holdTrailingDollar } from "./streaming-math";

describe("holdTrailingDollar", () => {
  it("drops a dollar the text ends on", () => {
    expect(holdTrailingDollar("costs $5 and a textbook $")).toBe("costs $5 and a textbook ");
    expect(holdTrailingDollar("the root is $x^2$")).toBe("the root is $x^2");
    expect(holdTrailingDollar("$$\nx^2\n$$")).toBe("$$\nx^2\n");
  });

  it("leaves other text as it is", () => {
    expect(holdTrailingDollar("costs $5 and $10")).toBe("costs $5 and $10");
    expect(holdTrailingDollar("the root is $x^2$.")).toBe("the root is $x^2$.");
    expect(holdTrailingDollar("")).toBe("");
  });
});
