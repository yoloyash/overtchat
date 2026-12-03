import { renderToStaticMarkup } from "react-dom/server";
import { Streamdown } from "streamdown";
import { describe, expect, it } from "vitest";
import { MODEL_TEXT_REMARK_PLUGINS, STREAMDOWN_PLUGINS } from "./markdown";
import { holdTrailingDollar } from "./math-delimiters";

/** The source of each formula the text renders, display ones marked `D:`. */
function formulas(markdown: string, mode: "static" | "streaming" = "static") {
  const html = renderToStaticMarkup(
    <Streamdown
      plugins={STREAMDOWN_PLUGINS}
      remarkPlugins={MODEL_TEXT_REMARK_PLUGINS}
      mode={mode}
    >
      {markdown}
    </Streamdown>,
  );
  return [...html.matchAll(/<span class="katex(-display)?">[\s\S]*?<annotation encoding="application\/x-tex">([\s\S]*?)<\/annotation>/g)].map(
    (match) =>
      `${match[1] ? "D:" : ""}${match[2].replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#x27;/g, "'").replace(/&amp;/g, "&")}`,
  );
}

function text(markdown: string) {
  return renderToStaticMarkup(
    <Streamdown
      plugins={STREAMDOWN_PLUGINS}
      remarkPlugins={MODEL_TEXT_REMARK_PLUGINS}
      mode="static"
    >
      {markdown}
    </Streamdown>,
  )
    .replace(/<[^>]+>/g, "")
    .replace(/&#x27;/g, "'")
    .trim();
}

describe("dollar math", () => {
  it("renders inline formulas", () => {
    expect(formulas("Given $f'(\\xi)=0$, with $x_1<x_2$ in $(a,b)$.")).toEqual([
      "f'(\\xi)=0",
      "x_1<x_2",
      "(a,b)",
    ]);
    expect(formulas("Given $f'(\\xi)=0$, with $x_1<x_2$ in $(a,b)$.", "streaming")).toHaveLength(3);
    expect(formulas("the $n$th term, $k$-means and $\\sqrt{d_k}$")).toEqual(["n", "k", "\\sqrt{d_k}"]);
    expect(formulas("| a | b |\n|---|---|\n| $\\alpha$ | $5 |")).toEqual(["\\alpha"]);
  });

  it("leaves prices as text", () => {
    for (const prose of [
      "It costs $5 and $10 total.",
      "Revenue went from $2bn to at least $4bn.",
      "Range $100-$200, about $5.",
      "Pay $5 (or $10) now",
      "$1,500–$2,000 or $10k hardware over $20k",
      "(~$750) for more. That's worse $/perf than $483.",
      "A lone $5 here.",
      "$5/$10 per unit",
    ]) {
      expect(formulas(prose), prose).toEqual([]);
      expect(text(prose), prose).toBe(prose);
    }
  });

  it("finds the formula beside a price", () => {
    expect(formulas("costs $20, and $E=mc^2$ holds")).toEqual(["E=mc^2"]);
    expect(formulas("set $PATH, then $x$ is math")).toEqual(["x"]);
    expect(formulas("under $20,000$ miles")).toEqual(["20,000"]);
  });

  it("keeps an escaped dollar inside the formula", () => {
    expect(formulas("$\\$97.85 \\div 450 = \\$0.2174$")).toEqual(["\\$97.85 \\div 450 = \\$0.2174"]);
  });

  it("needs balanced braces and one line", () => {
    expect(formulas("$\\frac{1}{2$ and $x}$")).toEqual([]);
    expect(formulas("$a\nb$")).toEqual([]);
  });

  it("leaves code alone", () => {
    expect(formulas("`$x$` and ``\\(y\\)``\n\n```\n$z$ \\[w\\]\n```")).toEqual([]);
    expect(formulas("run `echo $HOME` then $x$")).toEqual(["x"]);
  });

  it("still reads double dollars through the math plugin", () => {
    expect(formulas("Inline $$x^2$$.\n\n$$\n\\frac{1}{2}\n$$")).toEqual(["x^2", "D:\\frac{1}{2}"]);
  });
});

describe("bracket math", () => {
  it("renders \\(...\\) inline and \\[...\\] as display", () => {
    expect(formulas("Inline \\(x^2\\) and \\[\\frac{1}{2}\\] here")).toEqual(["x^2", "D:\\frac{1}{2}"]);
    expect(text("Before \\[\\frac{1}{2}\\] after").replace(/\s+/g, " ")).toMatch(/^Before .* after$/);
    expect(formulas("\\[\nx = \\frac{-b \\pm \\sqrt{b^2-4ac}}{2a}\n\\]")).toEqual([
      "D:x = \\frac{-b \\pm \\sqrt{b^2-4ac}}{2a}",
    ]);
    expect(formulas("so \\(a +\nb\\) holds")).toEqual(["a +\nb"]);
  });

  it("keeps commands and escapes that are part of the formula", () => {
    expect(formulas("\\[\\left[ a \\right] \\\\ b\\]")).toEqual(["D:\\left[ a \\right] \\\\ b"]);
    expect(formulas("\\(\\text{a\\_b}\\)")).toEqual(["\\text{a\\_b}"]);
  });

  it("leaves empty and unclosed brackets as text", () => {
    expect(formulas("- \\[ \\] a task")).toEqual([]);
    expect(text("- \\[ \\] a task")).toBe("[ ] a task");
    expect(formulas("an escaped \\(paren and \\[bracket")).toEqual([]);
    expect(text("an escaped \\(paren and \\[bracket")).toBe("an escaped (paren and [bracket");
    expect(formulas("\\\\(x\\\\)")).toEqual([]);
  });
});

describe("holdTrailingDollar", () => {
  it("drops a dollar the text ends on", () => {
    expect(holdTrailingDollar("the range is $100–$")).toBe("the range is $100–");
    expect(holdTrailingDollar("the root is $x^2$")).toBe("the root is $x^2");
    expect(holdTrailingDollar("$$\nx^2\n$$")).toBe("$$\nx^2\n");
  });

  it("leaves other text as it is", () => {
    expect(holdTrailingDollar("costs $5 and $10")).toBe("costs $5 and $10");
    expect(holdTrailingDollar("the root is $x^2$.")).toBe("the root is $x^2$.");
  });
});
