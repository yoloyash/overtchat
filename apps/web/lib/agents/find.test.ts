import { describe, expect, it } from "vitest";
import { i18n } from "@overtchat/shared/i18n";
import type { AgentHistorySearch } from "@overtchat/agent-bridge";
import {
  agentFindFolds,
  agentFindOccurrenceTotal,
  agentFindRows,
  agentFindSearchCovers,
  collectAgentFindMatches,
  initialAgentFindIndex,
  lastAgentFindIndexBefore,
  predictAgentFindCount,
  resolveAgentFindIndex,
  stepAgentFindIndex,
  unloadedAgentFindMatches,
} from "./find";
import { foldAgentTranscript, projectAgentTranscript } from "./presentation";

const user = (id: string, content: unknown = id) => ({ role: "user", id, content });
const text = (id: string, body = id) => ({
  role: "assistant", id, content: [{ type: "text", text: body }],
});
const thinking = (id: string, body: string) => ({
  role: "assistant", id, content: [{ type: "thinking", thinking: body }],
});
const tool = (id: string) => ({
  role: "assistant", id, content: [{ type: "toolCall", id, name: "bash", arguments: { command: "echo needle" } }],
});
const result = (id: string) => ({ role: "toolResult", toolCallId: id, content: "needle" });
const project = (messages: unknown[]) => projectAgentTranscript(messages, i18n.t, "en-US");
const anchor = (before: number, epoch = "epoch") =>
  JSON.stringify({ epoch, before, id: `message-${before}` });

describe("agent find rows", () => {
  it("reads prompts and reply prose, and leaves reasoning and tools out", () => {
    const rows = agentFindRows(project([
      user("prompt", [
        { type: "text", text: "find the needle" },
        { type: "image", data: "", mimeType: "image/png" },
        { type: "text", text: "in here" },
      ]),
      thinking("thought", "needle in thought"),
      text("progress", "Looking for the needle"),
      tool("cmd"),
      result("cmd"),
      text("answer", "The **needle** is found"),
    ]));
    expect(rows.map(({ kind, text }) => ({ kind, text }))).toEqual([
      { kind: "prompt", text: "find the needle\nin here" },
      { kind: "reply", text: "Looking for the needle" },
      { kind: "reply", text: "The **needle** is found" },
    ]);
  });

  it("searches what was typed, not the history attached ahead of it", () => {
    const rows = agentFindRows(project([
      user("prompt", [
        {
          type: "text",
          text: "# Context from chat: Needles\n\n[User] a needle\n\n--- End of prior conversation ---\n\nfind it",
        },
      ]),
    ]));
    expect(rows.map(({ kind, text }) => ({ kind, text }))).toEqual([
      { kind: "prompt", text: "find it" },
    ]);
  });

  it("leaves out the reply that is still streaming", () => {
    const items = project([user("prompt"), text("answer", "needle so far")]);
    const live = items.find((item) => item.type === "assistant_text")!;
    expect(agentFindRows(items, live.key).map((row) => row.kind)).toEqual(["prompt"]);
    expect(agentFindRows(items).map((row) => row.kind)).toEqual(["prompt", "reply"]);
  });
});

describe("agent find matches", () => {
  const rows = agentFindRows(project([
    user("first", "Needle one\nand needle two"),
    text("reply", "A `needle` in code and a [needle](https://example.com/needle)."),
    user("second", "nothing here"),
    text("last", "needle"),
  ]));

  it("predicts a prompt as written and a reply as it renders", () => {
    expect(rows.map((row) => predictAgentFindCount(row, "needle"))).toEqual([2, 2, 0, 1]);
    // A phrase reads across a prompt's line break as it does on screen.
    expect(predictAgentFindCount(rows[0], "one and")).toBe(1);
  });

  it("lists every occurrence in reading order", () => {
    const matches = collectAgentFindMatches(rows, "needle");
    expect(matches.map(({ row, occurrence }) => [row, occurrence])).toEqual([
      [0, 0], [0, 1], [1, 0], [1, 1], [3, 0],
    ]);
    expect(collectAgentFindMatches(rows, "")).toEqual([]);
  });

  it("takes a rendered count over the predicted one", () => {
    const matches = collectAgentFindMatches(rows, "needle", (row) =>
      row.key === rows[1].key ? 3 : row.key === rows[3].key ? 0 : undefined,
    );
    expect(matches.map(({ row, occurrence }) => [row, occurrence])).toEqual([
      [0, 0], [0, 1], [1, 0], [1, 1], [1, 2],
    ]);
  });

  it("keeps the selected occurrence, or the nearest one when it is gone", () => {
    const matches = collectAgentFindMatches(rows, "needle");
    const select = (row: number, occurrence: number, direction: 1 | -1 = 1) =>
      resolveAgentFindIndex(matches, rows, { key: rows[row].key, occurrence, direction });
    expect(select(1, 1)).toBe(3);
    // The row rendered fewer occurrences than predicted.
    expect(select(1, 4)).toBe(3);
    // The row holds none: the next match in the reader's direction stands in.
    expect(select(2, 0, 1)).toBe(4);
    expect(select(2, 0, -1)).toBe(3);
    expect(resolveAgentFindIndex(matches, rows, { key: "gone", occurrence: 0, direction: 1 })).toBe(-1);
    expect(resolveAgentFindIndex([], rows, { key: rows[2].key, occurrence: 0, direction: -1 })).toBe(-1);
  });

  it("steps from a selected occurrence, whatever its row holds now", () => {
    const matches = collectAgentFindMatches(rows, "needle");
    const step = (row: number, occurrence: number, direction: 1 | -1) =>
      stepAgentFindIndex(matches, rows, { key: rows[row].key, occurrence }, direction);
    expect(step(1, 0, 1)).toBe(3);
    expect(step(1, 0, -1)).toBe(1);
    // The row holds none: the step is to the match on that side of it.
    expect(step(2, 0, 1)).toBe(4);
    expect(step(2, 0, -1)).toBe(3);
    // Nothing lies that way.
    expect(step(0, 0, -1)).toBe(-1);
    expect(step(3, 0, 1)).toBe(-1);
    expect(stepAgentFindIndex(matches, rows, { key: "gone", occurrence: 0 }, 1)).toBeNull();
  });

  it("starts at the viewport, else at the closest match above it", () => {
    const matches = collectAgentFindMatches(rows, "needle");
    expect(initialAgentFindIndex(matches, 0)).toBe(0);
    expect(initialAgentFindIndex(matches, 2)).toBe(4);
    expect(initialAgentFindIndex(matches.slice(0, 4), 2)).toBe(3);
    expect(initialAgentFindIndex([], 0)).toBe(-1);
    expect(lastAgentFindIndexBefore(matches, 1)).toBe(1);
    expect(lastAgentFindIndexBefore(matches, 0)).toBe(-1);
  });
});

describe("agent find over unloaded history", () => {
  const search = (matches: AgentHistorySearch["matches"], before = 40): AgentHistorySearch => ({
    sessionId: "session",
    cursor: { epoch: "epoch", sequence: 1 },
    anchor: anchor(before),
    matches,
    truncated: false,
  });

  it("keeps a search while older pages load, and drops it for another transcript", () => {
    expect(agentFindSearchCovers(anchor(40), anchor(40))).toBe(true);
    expect(agentFindSearchCovers(anchor(40), anchor(20))).toBe(true);
    // The window shrank back, so messages between the two were not searched.
    expect(agentFindSearchCovers(anchor(20), anchor(40))).toBe(false);
    expect(agentFindSearchCovers(anchor(40), anchor(40, "rewound"))).toBe(false);
    expect(agentFindSearchCovers(anchor(40), null)).toBe(false);
    expect(agentFindSearchCovers(undefined, anchor(40))).toBe(false);
    expect(agentFindSearchCovers("not a cursor", anchor(40))).toBe(false);
  });

  it("counts only the matches that are still unloaded", () => {
    const found = search([{ index: 3, count: 2 }, { index: 18, count: 1 }, { index: 31, count: 4 }]);
    expect(unloadedAgentFindMatches(found, anchor(40))).toEqual(found.matches);
    expect(unloadedAgentFindMatches(found, anchor(20))).toEqual(found.matches.slice(0, 2));
    expect(unloadedAgentFindMatches(found, anchor(3))).toEqual([]);
    expect(unloadedAgentFindMatches(found, anchor(60))).toEqual([]);
    expect(unloadedAgentFindMatches(null, anchor(40))).toEqual([]);
    expect(agentFindOccurrenceTotal(found.matches)).toBe(7);
    expect(agentFindOccurrenceTotal([])).toBe(0);
  });
});

describe("agent find folds", () => {
  const turn = [user("request"), text("progress", "needle progress"), tool("cmd"), result("cmd"), text("answer")];
  const fold = (expanded = new Set<string>()) =>
    foldAgentTranscript(project([...turn, user("next"), text("plain")]), {
      unsettled: false, expanded, retainFolded: true,
    });

  it("names the fold over each hidden row", () => {
    const transcript = fold();
    const summary = transcript.find((item) => item.type === "work_summary")!;
    const hidden = transcript.filter((item) => item.folded);
    expect(hidden.length).toBe(2);
    expect([...agentFindFolds(transcript)]).toEqual(
      hidden.map((item) => [item.key, summary.key]),
    );
  });

  it("names none once the fold is open", () => {
    const summary = fold().find((item) => item.type === "work_summary")!;
    expect(agentFindFolds(fold(new Set([summary.key]))).size).toBe(0);
  });
});
