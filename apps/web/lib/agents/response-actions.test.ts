import { describe, expect, it } from "vitest";
import { i18n } from "@overtchat/shared/i18n";
import { agentResponseActions, projectAgentTranscript } from "./presentation";

const user = (id: string) => ({ role: "user", id, content: id });
const text = (id: string, extra = {}) => ({
  role: "assistant", id, content: [{ type: "text", text: id }], ...extra,
});
const tool = {
  role: "assistant", id: "tool",
  content: [{ type: "toolCall", id: "call", name: "bash", arguments: {} }],
};
const actions = (messages: unknown[], unsettled = false) =>
  [...agentResponseActions(projectAgentTranscript(messages, i18n.t, "en-US"), unsettled).values()];

describe("agent response actions", () => {
  it("keeps the actions on the answer when an earlier connector recorded a turn-changes row", () => {
    const row = {
      role: "custom", customType: "overtchat_turn_changes", display: false, timestamp: 5,
      changes: {
        base: "a".repeat(40), head: "b".repeat(40),
        files: [{ path: "src/app.ts", additions: 3, deletions: 1 }],
        total: { files: 1, additions: 3, deletions: 1 },
      },
    };
    const projected = projectAgentTranscript([user("u"), text("answer"), row], i18n.t, "en-US");
    // The row is hidden, so the answer is the turn's last item.
    expect(projected.map((item) => item.type)).toEqual(["message", "assistant_text"]);
    expect([...agentResponseActions(projected, false).keys()]).toEqual([projected[1].key]);
  });

  it("assigns actions only to the completed response, not progress updates", () => {
    const messages = [user("u"), text("progress"), tool, text("answer")];
    expect(actions(messages)).toEqual([{ text: "answer", messageId: "answer" }]);
    expect(actions(messages, true)).toEqual([]);
    expect(actions([...messages, user("next"), text("working")], true))
      .toEqual([{ text: "answer", messageId: "answer" }]);
  });

  it("copies and reads all final response blocks once", () => {
    expect(actions([text("response", { content: [
      { type: "text", text: "Checking" },
      ...tool.content,
      { type: "text", text: "Summary" },
      { type: "thinking", thinking: "Check" },
      { type: "text", text: "Details" },
    ] })])).toEqual([{ text: "Summary\n\nDetails", messageId: "response" }]);
  });

  it("gives explicit footers sole ownership even without a fork boundary", () => {
    const messages = [user("u"), text("progress"), text("answer")];
    for (const messageId of ["boundary", null]) {
      const projected = projectAgentTranscript([...messages, {
        role: "turnFooter", content: "Full response", messageId,
      }], i18n.t, "en-US");
      const result = agentResponseActions(projected, true);
      expect([...result.keys()]).toEqual([projected.at(-1)!.key]);
      expect([...result.values()]).toEqual([{ text: "Full response", messageId }]);
    }
  });

  it("does not promote commentary or progress followed by tools to a final response", () => {
    expect(actions([user("u"), text("progress"), tool])).toEqual([]);
    expect(actions([text("progress", {
      content: [{ type: "text", text: "Working", phase: "commentary" }],
    })])).toEqual([]);
  });

  it("respects native turn boundaries and steering within a running turn", () => {
    const native = (id: string, turnId: string) => text(id, { overtchatTurnId: turnId });
    const messages = [native("old", "one"), native("progress", "two"),
      { ...user("steer"), overtchatTurnId: "two" }, native("answer", "two")];
    expect(actions(messages, true)).toEqual([{ text: "old", messageId: "old" }]);
    expect(actions(messages.slice(0, -1), true)).toEqual([{ text: "old", messageId: "old" }]);
    expect(actions(messages)).toEqual([
      { text: "old", messageId: "old" }, { text: "answer", messageId: "answer" },
    ]);
    expect(actions([...messages, {
      role: "turnFooter", overtchatTurnId: "two", content: "Complete", messageId: "boundary",
    }])).toEqual([{ text: "old", messageId: "old" }, { text: "Complete", messageId: "boundary" }]);
    expect(actions([native("old", "one"), native("answer", "two")]))
      .toEqual([{ text: "old", messageId: "old" }, { text: "answer", messageId: "answer" }]);
  });

  it("combines explicit final phases without enabling unsupported forks", () => {
    const messages = ["Summary", "Details"].map((id) => text(id, {
      overtchatTurnBoundaryId: "boundary",
      content: [{ type: "text", text: id, phase: "final_answer" }],
    }));
    expect(actions(messages)).toEqual([{ text: "Summary\n\nDetails", messageId: null }]);
  });
});
