import { describe, expect, it } from "vitest";
import type { ModelInfo, SessionInfo, SessionMessageInfo } from "@opencode/client";
import {
  openCodeSessionMetadata,
  parseOpenCodeModels,
  parseOpenCodeModes,
  parseOpenCodeStats,
  projectOpenCodeMessages,
} from "./protocol";

const model = {
  id: "gpt-test",
  modelID: "gpt-test",
  providerID: "openai",
  name: "GPT Test",
  family: "gpt",
  capabilities: { tools: true, input: ["text", "image"], output: ["text"] },
  variants: [{ id: "default" }, { id: "high" }],
  time: { released: 0 },
  cost: [{ input: 1, output: 2, cache: { read: 0.1, write: 0.2 } }],
  status: "active",
  enabled: true,
  limit: { context: 128_000, output: 16_000 },
} as unknown as ModelInfo;

const user: SessionMessageInfo = {
  id: "msg-user",
  type: "user",
  time: { created: 100 },
  text: "Fix the test",
};

const assistant: SessionMessageInfo = {
  id: "msg-assistant",
  type: "assistant",
  time: { created: 200, completed: 300 },
  agent: "build",
  model: { id: "gpt-test", providerID: "openai" },
  cost: 0.25,
  tokens: { input: 10, output: 5, reasoning: 2, cache: { read: 3, write: 1 } },
  content: [
    { type: "reasoning", text: "Inspecting" },
    { type: "text", text: "Done" },
    {
      type: "tool",
      id: "call-1",
      name: "bash",
      time: { created: 220, ran: 221, completed: 250 },
      state: {
        status: "completed",
        input: { command: "npm test" },
        content: [{ type: "text", text: "passed" }],
      },
    },
  ],
} as unknown as SessionMessageInfo;

const messages: SessionMessageInfo[] = [user, assistant];

describe("OpenCode protocol projection", () => {
  it("maps enabled models and arbitrary variants", () => {
    expect(
      parseOpenCodeModels([model], { providerID: "openai", id: "gpt-test" }, undefined),
    ).toEqual([
      expect.objectContaining({
        provider: "opencode",
        id: "openai/gpt-test",
        isDefault: true,
        input: ["text", "image"],
        contextWindow: 128_000,
        defaultThinkingOptionId: "default",
        thinkingOptions: [
          { id: "default", label: "Default", isDefault: true },
          { id: "high", label: "high" },
        ],
      }),
    ]);
  });

  it("projects streaming content, tools, and durable submission identity", () => {
    const projected = projectOpenCodeMessages(messages.map((message) =>
      message.type === "user"
        ? { ...message, metadata: { overtchatSubmissionId: "client-message-1" } }
        : message,
    ));
    expect(projected).toEqual([
      expect.objectContaining({
        id: "msg-user",
        role: "user",
        overtchatSubmissionId: "client-message-1",
      }),
      expect.objectContaining({
        id: "msg-assistant",
        role: "assistant",
        content: [
          expect.objectContaining({ type: "thinking", thinking: "Inspecting" }),
          expect.objectContaining({ type: "text", text: "Done" }),
          expect.objectContaining({ type: "toolCall", id: "call-1", name: "bash", arguments: { command: "npm test" } }),
        ],
      }),
      expect.objectContaining({
        role: "toolResult",
        toolCallId: "call-1",
        isError: false,
      }),
    ]);
    expect(parseOpenCodeStats(messages, 128_000)).toMatchObject({
      userMessages: 1,
      assistantMessages: 1,
      toolCalls: 1,
      tokens: { input: 10, output: 7, cacheRead: 3, cacheWrite: 1, total: 21 },
      cost: 0.25,
    });
  });

  it("maps agents and persisted sessions", () => {
    expect(
      parseOpenCodeModes([
        { id: "build", name: "Build", mode: "primary", description: "Build things", hidden: false },
        { id: "code-review", name: "code-review", mode: "primary", hidden: false },
        { id: "helper", name: "Helper", mode: "subagent", description: "Hidden helper", hidden: false },
      ] as never),
    ).toEqual([
      // The mode is the agent's ID, which is what OpenCode accepts back.
      { id: "build", label: "Build", description: "Build things" },
      { id: "code-review", label: "Code Review", description: "Use the code-review OpenCode agent." },
    ]);
    const session = {
      id: "ses-1",
      title: "Repair",
      time: { created: 100, updated: 300 },
      model: { providerID: "openai", id: "gpt-test", variant: "high" },
      agent: "build",
    } as SessionInfo;
    expect(openCodeSessionMetadata(session)).toEqual({
      providerSessionId: "ses-1",
      providerSessionPath: "ses-1",
      name: "Repair",
      firstMessage: null,
      messageCount: 0,
      createdAt: new Date(100),
      modifiedAt: new Date(300),
      launchConfig: {
        model: "openai/gpt-test",
        thinkingOptionId: "high",
        modeId: "build",
      },
    });
  });

  it("resets current context at a compaction and picks it back up after", () => {
    const empty = {
      ...assistant,
      id: "next",
      tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    } as unknown as SessionMessageInfo;
    const compaction: SessionMessageInfo = {
      id: "summary",
      type: "compaction",
      status: "completed",
      reason: "manual",
      summary: "…",
      time: { created: 400 },
    } as unknown as SessionMessageInfo;
    expect(parseOpenCodeStats([...messages, empty], 128_000).contextUsage?.tokens).toBe(21);
    expect(
      parseOpenCodeStats([...messages, compaction, empty], 128_000).contextUsage?.tokens,
    ).toBeNull();
    expect(
      parseOpenCodeStats([...messages, compaction, empty, assistant], 128_000).contextUsage
        ?.tokens,
    ).toBe(21);
  });
});
