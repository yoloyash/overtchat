import { describe, expect, it } from "vitest";
import type { UIMessage } from "ai";
import { buildChatEscalationContext } from "./escalate";

function userMessage(id: string, text: string): UIMessage {
  return { id, role: "user", parts: [{ type: "text", text }] };
}

function assistantMessage(id: string, text: string): UIMessage {
  return { id, role: "assistant", parts: [{ type: "text", text }] };
}

function textOf(result: ReturnType<typeof buildChatEscalationContext>): string {
  if (!result.ok) throw new Error(`unexpected failure: ${result.reason}`);
  return result.text;
}

describe("buildChatEscalationContext", () => {
  it("includes messages up to and including the selected reply", () => {
    const messages = [
      userMessage("u1", "There's a bug in the login form."),
      assistantMessage("a1", "Which browser does it happen in?"),
      userMessage("u2", "Chrome, always."),
      assistantMessage("a2", "It's a missing null check in auth.ts."),
      userMessage("u3", "Thanks, what else should I check?"),
      assistantMessage("a3", "Should not appear."),
    ];
    const context = textOf(buildChatEscalationContext(messages, "a2"));
    expect(context).toContain("[User] There's a bug in the login form.");
    expect(context).toContain("[Assistant] It's a missing null check in auth.ts.");
    expect(context).not.toContain("Should not appear.");
    expect(context).toContain("--- End of prior conversation ---");
  });

  it("includes the chat title when given", () => {
    const context = textOf(
      buildChatEscalationContext([assistantMessage("a1", "Reply")], "a1", "Login bug"),
    );
    expect(context).toContain("# Context from chat: Login bug");
    expect(context).not.toContain("# Conversation context");
  });

  it("returns the chat title for naming the agent session", () => {
    const messages = [assistantMessage("a1", "Reply")];
    expect(buildChatEscalationContext(messages, "a1", "  Login bug ")).toMatchObject({
      ok: true,
      title: "Login bug",
    });
    expect(buildChatEscalationContext(messages, "a1")).not.toHaveProperty("title");
    const long = buildChatEscalationContext(messages, "a1", "x".repeat(300));
    expect(long.ok && long.title?.length).toBe(120);
  });

  it("reports a missing or non-assistant message", () => {
    const messages = [userMessage("u1", "Hi")];
    expect(buildChatEscalationContext(messages, "missing")).toEqual({
      ok: false,
      reason: "message-missing",
    });
    expect(buildChatEscalationContext(messages, "u1")).toEqual({
      ok: false,
      reason: "message-missing",
    });
  });

  it("reports a context that is too large", () => {
    const messages = [assistantMessage("a1", "x".repeat(200_000))];
    expect(buildChatEscalationContext(messages, "a1")).toEqual({
      ok: false,
      reason: "too-large",
    });
  });

  it("strips citation markers an agent cannot render", () => {
    const messages = [
      assistantMessage("a1", "Answer\uE202<citation turn=\"1\" index=\"1\">1</citation>"),
    ];
    expect(textOf(buildChatEscalationContext(messages, "a1"))).toContain(
      "[Assistant] Answer",
    );
  });

  it("skips messages without readable text", () => {
    const messages = [
      userMessage("u1", "Hello"),
      { id: "a1", role: "assistant", parts: [] } as UIMessage,
    ];
    const context = textOf(buildChatEscalationContext(messages, "a1"));
    expect(context).toContain("[User] Hello");
    expect(context).not.toContain("[Assistant]");
  });
});
