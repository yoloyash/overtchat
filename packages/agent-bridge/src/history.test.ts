import { describe, expect, it } from "vitest";
import {
  agentPromptWithHistory,
  agentPromptWithoutHistory,
  splitAgentPromptHistory,
} from "./history";
import { agentSessionCommandSchema } from "./agents";

describe("agent history actions", () => {
  it("validates rewind commands and refuses oversized attached history", () => {
    expect(
      agentSessionCommandSchema.safeParse({
        type: "rewind",
        messageId: "u1",
        mode: "both",
      }).success,
    ).toBe(true);
    expect(
      agentSessionCommandSchema.safeParse({
        type: "rewind",
        messageId: "",
        mode: "all",
      }).success,
    ).toBe(false);
    expect(() => agentPromptWithHistory("a".repeat(200_001))).toThrow("limit");
  });

  it("takes a prompt sent with attached history apart again", () => {
    const history =
      "# Context from chat: Login bug\n\n[User] Hi\n\n--- End of prior conversation ---";
    expect(
      splitAgentPromptHistory(agentPromptWithHistory("Fix it\nnow", history)),
    ).toEqual({ history, message: "Fix it\nnow" });
    expect(splitAgentPromptHistory("Just a prompt")).toEqual({
      history: null,
      message: "Just a prompt",
    });
    // Without its closing line, a heading is only what someone typed.
    expect(splitAgentPromptHistory("# Context from chat: notes")).toEqual({
      history: null,
      message: "# Context from chat: notes",
    });
    // The heading attached history carried before it named its source.
    expect(
      splitAgentPromptHistory(
        "# Conversation context\n\n[User] Hi\n\n--- End of prior conversation ---\n\nNext",
      ).message,
    ).toBe("Next");
  });

  it("keeps the history of an earlier prompt inside the attached history", () => {
    const inner = agentPromptWithHistory(
      "First ask",
      "# Context from chat: Login bug\n\n[User] Hi\n\n--- End of prior conversation ---",
    );
    const outer = `# Context from session: Login bug\n\n[User] ${inner}\n\n--- End of prior conversation ---`;
    expect(
      splitAgentPromptHistory(agentPromptWithHistory("Second ask", outer)),
    ).toEqual({ history: outer, message: "Second ask" });
  });

  it("describes a prompt by what was typed, for naming a session", () => {
    const history =
      "# Context from chat: Login bug\n\n[User] Hi\n\n--- End of prior conversation ---";
    expect(agentPromptWithoutHistory(`${history}\n\nFix it`)).toBe("Fix it");
    expect(agentPromptWithoutHistory(history)).toBe(
      "Context from chat: Login bug",
    );
    expect(agentPromptWithoutHistory("Plain")).toBe("Plain");
  });
});
