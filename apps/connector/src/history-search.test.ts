import { describe, expect, it } from "vitest";
import { searchAgentHistory } from "./history-search.js";

const user = (content: unknown) => ({ role: "user", content });
const assistant = (...parts: unknown[]) => ({ role: "assistant", content: parts });
const text = (value: string) => ({ type: "text", text: value });

async function counts(messages: unknown[], query: string) {
  return (await searchAgentHistory(messages, query)).matches;
}

describe("agent transcript search", () => {
  it("finds a query in prompts and replies, whatever its case", async () => {
    const messages = [
      user("Why does the Deploy job fail?"),
      assistant(text("The deploy job fails twice: deploy, then DEPLOY again.")),
      user([text("first line"), { type: "image", data: "deploy" }, text("deploy it")]),
      assistant(text("Done.")),
    ];
    expect(await counts(messages, "deploy")).toEqual([
      { index: 0, count: 1 },
      { index: 1, count: 3 },
      { index: 2, count: 1 },
    ]);
    expect(await counts(messages, "  Deploy job ")).toEqual([
      { index: 0, count: 1 },
      { index: 1, count: 1 },
    ]);
    expect(await counts(messages, "   ")).toEqual([]);
  });

  it("reads a reply as it is shown, not as it is written", async () => {
    const reply = assistant(
      text(
        [
          "# Retry **budget**",
          "",
          "The [retry budget](https://example.com/budget-docs) is `three` tries,",
          "soft-wrapped onto a second line.",
          "",
          "| Setting | Value |",
          "| --- | --- |",
          "| retry | budget |",
          "",
          "```ts",
          "const retryBudget = 3; // retry budget",
          "```",
          "",
          "<details>retry budget</details>",
        ].join("\n"),
      ),
    );
    // The heading, the link's label and the code comment; not across two table
    // cells, and not inside raw HTML.
    expect(await counts([reply], "retry budget")).toEqual([{ index: 0, count: 3 }]);
    // Formatting marks and link addresses are not text.
    expect(await counts([reply], "**budget**")).toEqual([]);
    expect(await counts([reply], "budget-docs")).toEqual([]);
    expect(await counts([reply], "`three`")).toEqual([]);
    expect(await counts([reply], "is three tries")).toEqual([{ index: 0, count: 1 }]);
    // A soft line break reads as a space, and code keeps its punctuation.
    expect(await counts([reply], "tries, soft-wrapped")).toEqual([{ index: 0, count: 1 }]);
    expect(await counts([reply], "retryBudget = 3;")).toEqual([{ index: 0, count: 1 }]);
  });

  it("keeps a phrase inside one paragraph, list item or line of a prompt's blocks", async () => {
    expect(
      await counts([assistant(text("- alpha\n- beta\n\nalpha\n\nbeta"))], "alpha beta"),
    ).toEqual([]);
    // A prompt is one block, shown as written.
    expect(await counts([user("alpha\nbeta **gamma**")], "alpha beta **gamma**")).toEqual([
      { index: 0, count: 1 },
    ]);
  });

  it("searches commentary and every text part, and nothing collapsed on screen", async () => {
    const messages = [
      assistant(
        { type: "thinking", thinking: "needle in reasoning" },
        { type: "commentary", text: "Looking for the needle." },
        { type: "toolCall", id: "call", name: "bash", arguments: { command: "grep needle" } },
        text("Found the needle."),
      ),
      { role: "toolResult", toolCallId: "call", content: [text("needle needle")] },
      { role: "custom", content: "needle notice" },
      { role: "turnFooter", content: "needle" },
      assistant(text("   ")),
      null,
      "needle",
    ];
    expect(await counts(messages, "needle")).toEqual([{ index: 0, count: 2 }]);
  });

  it("does not overlap matches and handles text whose case changes its length", async () => {
    expect(await counts([user("aaaa")], "aa")).toEqual([{ index: 0, count: 2 }]);
    // "İ" lower-cases to two code units; such text compares as written.
    expect(await counts([user("İstanbul İSTANBUL")], "İstanbul")).toEqual([
      { index: 0, count: 1 },
    ]);
  });

  it("matches punctuation-only queries and non-Latin text", async () => {
    expect(await counts([assistant(text("a -> b -> c"))], "->")).toEqual([
      { index: 0, count: 2 },
    ]);
    expect(await counts([assistant(text("请检查重试预算。"))], "重试预算")).toEqual([
      { index: 0, count: 1 },
    ]);
  });

  it("finds a word that formatting or a link splits in the source", async () => {
    const found = async (source: string, query: string) =>
      (await counts([assistant(text(source))], query))[0]?.count ?? 0;
    expect(await found("请**检查**重试预算", "检查重试")).toBe(1);
    expect(await found("`Token`s are counted", "Tokens")).toBe(1);
    expect(await found("Two [PR](https://example.com/pr)s", "PRs")).toBe(1);
    expect(await found("Then **re**start it", "restart")).toBe(1);
    // Bold that ends in full-width punctuation, as a client draws it.
    expect(await found("**注意：**请检查配置", "注意：请检查")).toBe(1);
    expect(await found("**注意：**请检查配置", "**")).toBe(0);
  });

  it("reads character references as the characters they show", async () => {
    const found = async (source: string, query: string) =>
      (await counts([assistant(text(source))], query))[0]?.count ?? 0;
    expect(await found("AT&amp;T and R&D", "AT&T")).toBe(1);
    expect(await found("Write &lt;div&gt; here", "<div>")).toBe(1);
    expect(await found("3 &#215; 4", "3 × 4")).toBe(1);
    expect(await found("AT&amp;T", "amp")).toBe(0);
  });

  it("leaves out fences a client draws, and keeps the rest of a code block", async () => {
    const reply = assistant(
      text("```mermaid\ngraph TD; needle-->b\n```\n\n```sh\ngrep needle\n```\n\n    needle indented"),
    );
    expect(await counts([reply], "needle")).toEqual([{ index: 0, count: 2 }]);
  });

  it("reads Markdown that is hostile to a parser without stalling or failing", async () => {
    // Each is under the size and line limits, so each reaches the parser.
    const hostile = [
      "**a_ ".repeat(10_000),
      "aB3_-".repeat(39_000),
      ">".repeat(3_000),
      Array.from({ length: 300 }, (_, depth) => `${" ".repeat(depth * 2)}- item`).join("\n"),
      "[".repeat(20_000),
      "*".repeat(30_000),
      `${"> ".repeat(99)}quoted\n${"<\n".repeat(4_900)}`,
    ];
    for (const source of hostile) {
      expect(source.length).toBeLessThan(200_000);
      expect(source.split("\n").length).toBeLessThan(5_000);
    }
    const messages = hostile.map((source) => assistant(text(source)));
    const started = performance.now();
    await searchAgentHistory(messages, "needle");
    expect(performance.now() - started).toBeLessThan(2_000);
  });

  it("reads a reply of too many lines to be prose as it is written", async () => {
    // Deep quotes followed by this many short lines take a parser seconds.
    // However its lines end.
    const replies = ["\n", "\r", "\r\n"].map((end) =>
      assistant(
        text(`${"> ".repeat(99)}quoted${end}${`<${end}`.repeat(65_000)}**needle**`),
      ),
    );
    const started = performance.now();
    expect(await counts(replies, "**needle**")).toEqual([
      { index: 0, count: 1 },
      { index: 1, count: 1 },
      { index: 2, count: 1 },
    ]);
    expect(performance.now() - started).toBeLessThan(500);
    // A reply of fewer lines is read as Markdown, whichever way they end.
    const prose = Array.from({ length: 4_000 }, () => "a **needle**").join("\r");
    expect(await counts([assistant(text(prose))], "**needle**")).toEqual([]);
    expect(await counts([assistant(text(prose))], "a needle")).toEqual([
      { index: 0, count: 4_000 },
    ]);
  });

  it("reads a reply too long to be prose as it is written", async () => {
    const reply = assistant(text(`${"**needle** ".repeat(20_000)}`));
    expect(await counts([reply], "**needle**")).toEqual([{ index: 0, count: 20_000 }]);
  });

  it("keeps the newest messages when more match than it reports", async () => {
    const messages = Array.from({ length: 6 }, (_, index) => user(`needle ${index}`));
    expect(await searchAgentHistory(messages, "needle", 4)).toEqual({
      matches: [2, 3, 4, 5].map((index) => ({ index, count: 1 })),
      truncated: true,
    });
    expect(await searchAgentHistory(messages, "needle", 6)).toEqual({
      matches: messages.map((_, index) => ({ index, count: 1 })),
      truncated: false,
    });
  });

  it("stays responsive on a long transcript", async () => {
    const paragraph = "Some **formatted** prose with `code`, a [link](https://example.com) and more words.\n\n";
    const messages = Array.from({ length: 4_000 }, (_, index) =>
      index % 2 ? assistant(text(paragraph.repeat(20) + `marker-${index}`)) : user(`prompt ${index}`),
    );
    // The longest the event loop was held, seen by a timer that is always due.
    let longest = 0;
    let last = performance.now();
    const timer = setInterval(() => {
      const now = performance.now();
      longest = Math.max(longest, now - last);
      last = now;
    }, 0);
    const result = await searchAgentHistory(messages, "formatted prose");
    clearInterval(timer);
    expect(result.matches).toHaveLength(2_000);
    expect(result.matches[0]).toEqual({ index: 1, count: 20 });
    // Other work ran throughout: no stretch near the whole scan's length.
    expect(longest).toBeLessThan(250);
  });
});
