import { renderToStaticMarkup } from "react-dom/server";
import { Streamdown } from "streamdown";
import { describe, expect, it } from "vitest";
import { MODEL_TEXT_REMARK_PLUGINS, STREAMDOWN_PLUGINS } from "./markdown";
import { closeOpenDisplayMath, holdTrailingDollar, streamingMathText } from "./math-delimiters";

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

function text(markdown: string, mode: "static" | "streaming" = "static") {
  return renderToStaticMarkup(
    <Streamdown
      plugins={STREAMDOWN_PLUGINS}
      remarkPlugins={MODEL_TEXT_REMARK_PLUGINS}
      mode={mode}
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

  it("leaves a price that goes on in words as text", () => {
    for (const prose of [
      "I have $5 and you have 10$ left.",
      "If it sells near $200, pts/$ is high.",
      "Save $5 with sed s/foo$/bar/",
    ]) {
      expect(formulas(prose), prose).toEqual([]);
      expect(text(prose), prose).toBe(prose);
    }
  });

  it("reads a formula that opens on a number", () => {
    for (const formula of [
      "5 + 2",
      "10 \\times 20",
      "24 / 4",
      "2k + 1",
      "3x + 1",
      "16:9",
      "5!",
      "0.5\\theta",
      "8 \\text{ GPUs} \\times 24 \\text{ GB}",
    ]) {
      expect(formulas(`so $${formula}$ holds`), formula).toEqual([formula]);
    }
  });

  it("leaves shell variables and plain words as text", () => {
    for (const prose of [
      "Check $HOME then foo$",
      "Use $PATH with /^foo$/",
      "the $sign, then some words and another$ sign",
    ]) {
      expect(formulas(prose), prose).toEqual([]);
      expect(text(prose), prose).toBe(prose);
    }
    expect(formulas("so $AB \\parallel CD$ and $NP = P$")).toEqual(["AB \\parallel CD", "NP = P"]);
    expect(formulas("where $x \\text{ is odd and positive}$")).toEqual(["x \\text{ is odd and positive}"]);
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

  it("leaves a citation in escaped brackets as text", () => {
    expect(formulas("See \\[1, 2\\] and \\[3-5\\].")).toEqual([]);
    expect(text("See \\[1, 2\\] and \\[3-5\\].")).toBe("See [1, 2] and [3-5].");
    expect(formulas("- [\\[2026\\] A guide](https://example.com/guide)")).toEqual([]);
    expect(text("- [\\[2026\\] A guide](https://example.com/guide)")).toBe("[2026] A guide");
    expect(formulas("\\[2 + 2\\] and \\(2026\\)")).toEqual(["D:2 + 2", "2026"]);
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

describe("closeOpenDisplayMath", () => {
  it("closes a bracket formula that is still being written", () => {
    expect(closeOpenDisplayMath("Area:\n\n\\[\n\\int_0^1 x")).toBe("Area:\n\n\\[\n\\int_0^1 x\n\\]");
    expect(closeOpenDisplayMath("\\[ a[i\n")).toBe("\\[ a[i\n\n\\]");
    expect(closeOpenDisplayMath("- item \\[ x")).toBe("- item \\[ x\n\\]");
  });

  it("drops a backslash the text ends on, which may be half of the closing bracket", () => {
    expect(closeOpenDisplayMath("\\[ x = 1 \\")).toBe("\\[ x = 1 \n\\]");
  });

  it("leaves out an opening bracket with nothing after it yet", () => {
    expect(closeOpenDisplayMath("Area:\n\n\\[")).toBe("Area:");
    expect(closeOpenDisplayMath("Area: \\[\n  ")).toBe("Area:");
  });

  it("leaves closed formulas, earlier paragraphs and code alone", () => {
    for (const text of [
      "Closed \\[ a+b \\] then more",
      "Earlier \\[ paragraph.\n\nLater text",
      "Earlier \\[ line\n- a list item",
      "Code `\\[ x` and more",
      "```\n\\[ x",
      "```\n\\[ x\n```\nafter",
      "Inline \\(a+b",
      "Escaped \\\\[ x",
      "plain text",
    ]) {
      expect(closeOpenDisplayMath(text)).toBe(text);
    }
  });

  it("draws the formula so far, with no stray text", () => {
    const shown = streamingMathText("Area:\n\n\\[\n\\int_0^1 x");
    expect(formulas(shown, "streaming")).toEqual(["D:\\int_0^1 x"]);
    expect(text(shown, "streaming")).not.toMatch(/\[|incomplete-link/);
    expect(text("Area:\n\n\\[\n\\int_0^1 x", "streaming")).toContain("incomplete-link");
  });
});
