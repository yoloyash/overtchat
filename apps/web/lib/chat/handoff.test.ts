import { describe, expect, it } from "vitest";
import type { UIMessage } from "ai";
import { buildChatHandoffContext } from "@overtchat/shared";

function userMessage(id: string, text: string): UIMessage {
  return { id, role: "user", parts: [{ type: "text", text }] };
}

function assistantMessage(id: string, text: string): UIMessage {
  return { id, role: "assistant", parts: [{ type: "text", text }] };
}

function textOf(result: ReturnType<typeof buildChatHandoffContext>): string {
  if (!result.ok) throw new Error(`unexpected failure: ${result.reason}`);
  return result.text;
}

describe("buildChatHandoffContext", () => {
  it("includes messages up to and including the selected reply", () => {
    const messages = [
      userMessage("u1", "There's a bug in the login form."),
      assistantMessage("a1", "Which browser does it happen in?"),
      userMessage("u2", "Chrome, always."),
      assistantMessage("a2", "It's a missing null check in auth.ts."),
      userMessage("u3", "Thanks, what else should I check?"),
      assistantMessage("a3", "Should not appear."),
    ];
    const context = textOf(buildChatHandoffContext(messages, "a2"));
    expect(context).toContain("[User] There's a bug in the login form.");
    expect(context).toContain("[Assistant] It's a missing null check in auth.ts.");
    expect(context).not.toContain("Should not appear.");
    expect(context).toContain("--- End of prior conversation ---");
  });

  it("includes the chat title when given", () => {
    const context = textOf(
      buildChatHandoffContext([assistantMessage("a1", "Reply")], "a1", "Login bug"),
    );
    expect(context).toContain("# Context from chat: Login bug");
    expect(context).not.toContain("# Conversation context");
  });

  it("returns the chat title for naming the agent session", () => {
    const messages = [assistantMessage("a1", "Reply")];
    expect(buildChatHandoffContext(messages, "a1", "  Login bug ")).toMatchObject({
      ok: true,
      title: "Login bug",
    });
    expect(buildChatHandoffContext(messages, "a1")).not.toHaveProperty("title");
    const long = buildChatHandoffContext(messages, "a1", "x".repeat(300));
    expect(long.ok && long.title?.length).toBe(120);
  });

  it("reports a missing or non-assistant message", () => {
    const messages = [userMessage("u1", "Hi")];
    expect(buildChatHandoffContext(messages, "missing")).toEqual({
      ok: false,
      reason: "message-missing",
    });
    expect(buildChatHandoffContext(messages, "u1")).toEqual({
      ok: false,
      reason: "message-missing",
    });
  });

  it("keeps the newest messages of a chat too long to attach", () => {
    const messages = Array.from({ length: 300 }, (_, index) =>
      index % 2 === 0
        ? userMessage(`u${index}`, `Question ${index} ${"x".repeat(1_000)}`)
        : assistantMessage(`a${index}`, `Answer ${index} ${"x".repeat(1_000)}`),
    );
    const context = textOf(buildChatHandoffContext(messages, "a299", "Long"));
    expect(context.length).toBeLessThanOrEqual(100_000);
    expect(context.startsWith("# Context from chat: Long")).toBe(true);
    expect(context).toContain("[Earlier messages omitted]\n\n[");
    expect(context).toContain("[Assistant] Answer 299 ");
    expect(context).toContain("[User] Question 298 ");
    expect(context).not.toContain("Question 0 ");
    expect(context.endsWith("--- End of prior conversation ---")).toBe(true);
    // Whole messages only, in their original order.
    const kept = [...context.matchAll(/\] (?:Question|Answer) (\d+) /g)].map(
      (match) => Number(match[1]),
    );
    expect(kept.length).toBeGreaterThan(80);
    expect(kept).toEqual(kept.map((_, index) => kept[0]! + index));
    expect(kept.at(-1)).toBe(299);
  });

  it("cuts the middle out of a single reply too long to attach", () => {
    const messages = [
      userMessage("u1", "Earlier question"),
      assistantMessage("a1", `START ${"x".repeat(200_000)} END`),
    ];
    const context = textOf(buildChatHandoffContext(messages, "a1"));
    expect(context.length).toBeLessThanOrEqual(100_000);
    expect(context.length).toBeGreaterThan(99_000);
    expect(context).toContain("[Earlier messages omitted]");
    expect(context).toContain("[Assistant] START ");
    expect(context).toContain("[Message truncated]");
    expect(context).toContain(" END\n\n--- End of prior conversation ---");
    expect(context).not.toContain("Earlier question");
  });

  it("strips citation markers an agent cannot render", () => {
    const messages = [
      assistantMessage("a1", "Answer\uE202<citation turn=\"1\" index=\"1\">1</citation>"),
    ];
    expect(textOf(buildChatHandoffContext(messages, "a1"))).toContain(
      "[Assistant] Answer",
    );
  });

  it("lists each tool call as one line where it happened", () => {
    const messages = [
      userMessage("u1", "What changed in v2?"),
      {
        id: "a1",
        role: "assistant",
        parts: [
          { type: "step-start" },
          { type: "text", text: "Let me look." },
          {
            type: "tool-web_search",
            toolCallId: "t1",
            state: "output-available",
            input: { query: "v2\nchangelog" },
            output: { results: ["SECRET RESULT"] },
          },
          {
            type: "dynamic-tool",
            toolName: "mcp__docs__read",
            toolCallId: "t2",
            state: "output-available",
            input: { path: "x".repeat(400) },
            output: "SECRET RESULT",
          },
          { type: "text", text: "It added streaming." },
        ],
      } as UIMessage,
    ];
    const context = textOf(buildChatHandoffContext(messages, "a1"));
    expect(context).toContain(
      '[Assistant] Let me look.\n[Tool: web_search] {"query":"v2\\nchangelog"}\n[Tool: mcp__docs__read] {"path":"xxx',
    );
    expect(context).toContain("…\nIt added streaming.");
    expect(context).not.toContain("SECRET RESULT");
    const line = context.split("\n").find((text) => text.startsWith("[Tool: mcp"))!;
    expect(line.length).toBe("[Tool: mcp__docs__read] ".length + 200);
  });

  it("skips messages without readable text", () => {
    const messages = [
      userMessage("u1", "Hello"),
      { id: "a1", role: "assistant", parts: [] } as UIMessage,
    ];
    const context = textOf(buildChatHandoffContext(messages, "a1"));
    expect(context).toContain("[User] Hello");
    expect(context).not.toContain("[Assistant]");
  });
});
