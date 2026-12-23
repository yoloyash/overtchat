import { beforeEach, describe, expect, it, vi } from "vitest";
import type { UIMessage } from "ai";
import type { ModelRouterConfig } from "@overtchat/shared/admin-settings";
import type { ModelConfigRow } from "@/lib/db/modelConfigs";

const mocks = vi.hoisted(() => ({
  listModelConfigs: vi.fn(),
  modelConfigForUser: vi.fn(),
  resolveModelCapabilities: vi.fn(),
  scoreConditions: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db/modelConfigs", () => ({
  listModelConfigs: mocks.listModelConfigs,
  modelConfigForUser: mocks.modelConfigForUser,
}));
vi.mock("@/lib/providers/server/model-catalog", () => ({
  resolveModelCapabilities: mocks.resolveModelCapabilities,
}));
vi.mock("./score", () => ({ scoreConditions: mocks.scoreConditions }));

import { routeTurn } from "./route";

function row(id: string, extra: Record<string, unknown> = {}): ModelConfigRow {
  return {
    id,
    label: `Label of ${id}`,
    modelType: "chat",
    providerId: "custom",
    model: id,
    toolCallingEnabled: true,
    enabled: true,
    router: null,
    discoveredCapabilities: null,
    reasoningOverride: null,
    ...extra,
  } as unknown as ModelConfigRow;
}

const config: ModelRouterConfig = {
  patterns: [{ pattern: "^/code\\b", modelConfigId: "coder" }],
  conditions: [
    { condition: "needs careful reasoning", modelConfigId: "thinker" },
    { condition: "is small talk", modelConfigId: "small" },
  ],
  defaultModelConfigId: "default",
  scoring: { modelConfigId: "scorer", threshold: 0.5 },
};
const router = row("router", { label: "Auto", router: config });

function message(
  role: "user" | "assistant",
  text: string,
  extra: Partial<UIMessage> = {},
): UIMessage {
  return {
    id: `${role}-${text}`,
    role,
    parts: [{ type: "text", text }],
    ...extra,
  } as UIMessage;
}

const scoringUsage = { model: "scorer", totalTokens: 40 };

function route(
  messages: UIMessage[],
  extra: Partial<Parameters<typeof routeTurn>[0]> = {},
) {
  return routeTurn({
    router,
    userId: "user",
    chatId: "chat",
    messages,
    needsTools: false,
    ...extra,
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.listModelConfigs.mockResolvedValue([
    router,
    row("coder"),
    row("thinker"),
    row("small", { enabled: false }),
    row("default"),
    row("scorer"),
  ]);
  mocks.modelConfigForUser.mockImplementation(
    (model: ModelConfigRow, userId: string) => ({ ...model, forUser: userId }),
  );
  mocks.resolveModelCapabilities.mockReturnValue(undefined);
  mocks.scoreConditions.mockResolvedValue({
    scores: [0.1, 0.9],
    usage: scoringUsage,
  });
});

describe("routing a turn", () => {
  it("answers a pattern match on that model, on the user's own connection, without scoring", async () => {
    const routed = await route([message("user", "/code a parser")]);

    expect(routed).toEqual({
      modelConfig: expect.objectContaining({ id: "coder", forUser: "user" }),
      routing: {
        modelConfigId: "coder",
        modelLabel: "Label of coder",
        rule: "pattern",
      },
      usage: null,
    });
    expect(mocks.scoreConditions).not.toHaveBeenCalled();
  });

  it("scores the conversation's text on the scoring model and reports what it spent", async () => {
    const signal = new AbortController().signal;
    const routed = await route(
      [
        message("user", "hi"),
        {
          id: "answer",
          role: "assistant",
          parts: [
            { type: "reasoning", text: "thinking it over" },
            { type: "text", text: "Hello!" },
          ],
        } as UIMessage,
        message("user", "how are you?"),
      ],
      { signal },
    );

    // A model hidden from the chat picker can still be routed to.
    expect(routed).toMatchObject({
      routing: { modelConfigId: "small", rule: "condition" },
      usage: scoringUsage,
    });
    expect(mocks.scoreConditions).toHaveBeenCalledWith({
      modelConfig: expect.objectContaining({ id: "scorer", forUser: "user" }),
      conversation: [
        { role: "user", text: "hi" },
        { role: "assistant", text: "Hello!" },
        { role: "user", text: "how are you?" },
      ],
      conditions: ["needs careful reasoning", "is small talk"],
      chatId: "chat",
      signal,
    });
  });

  it("uses the default model when scoring fails or the scoring model is gone", async () => {
    mocks.scoreConditions.mockResolvedValue({ scores: null, usage: null });
    await expect(route([message("user", "hello")])).resolves.toMatchObject({
      routing: { modelConfigId: "default", rule: "default" },
      usage: null,
    });

    mocks.listModelConfigs.mockResolvedValue([router, row("default")]);
    mocks.scoreConditions.mockClear();
    await expect(route([message("user", "hello")])).resolves.toMatchObject({
      routing: { modelConfigId: "default", rule: "default" },
    });
    expect(mocks.scoreConditions).not.toHaveBeenCalled();
  });

  it("goes straight to the default model for work that is not a question", async () => {
    await expect(
      route([message("user", "/code a parser")], { defaultOnly: true }),
    ).resolves.toMatchObject({
      routing: { modelConfigId: "default", rule: "default" },
      usage: null,
    });
    expect(mocks.scoreConditions).not.toHaveBeenCalled();
  });

  it("stays on the model that began a reply being continued", async () => {
    const routed = await route([message("user", "/code a parser")], {
      keep: {
        modelConfigId: "thinker",
        modelLabel: "An older name",
        rule: "condition",
      },
    });

    expect(routed).toMatchObject({
      modelConfig: { id: "thinker" },
      routing: {
        modelConfigId: "thinker",
        modelLabel: "Label of thinker",
        rule: "condition",
      },
      usage: null,
    });
    expect(mocks.scoreConditions).not.toHaveBeenCalled();
  });

  it("routes afresh when the model that began the reply is gone", async () => {
    const routed = await route([message("user", "/code a parser")], {
      keep: { modelConfigId: "deleted", modelLabel: "Gone", rule: "default" },
    });
    expect(routed).toMatchObject({ routing: { modelConfigId: "coder" } });
  });

  it("does not stay on a model this router does not answer with", async () => {
    // A chat that is not kept sends its own messages, so a reply can claim
    // any model: one of another router, or the one that only scores.
    mocks.listModelConfigs.mockResolvedValue([
      router,
      row("coder"),
      row("default"),
      row("scorer"),
      row("elsewhere", { enabled: false }),
    ]);
    for (const modelConfigId of ["elsewhere", "scorer", "router"]) {
      const routed = await route([message("user", "/code a parser")], {
        keep: { modelConfigId, modelLabel: "Claimed", rule: "pattern" },
      });
      expect(routed).toMatchObject({ routing: { modelConfigId: "coder" } });
    }
  });
});

describe("models that cannot take the turn", () => {
  it("moves a turn that needs tools off a model without tool calling", async () => {
    mocks.listModelConfigs.mockResolvedValue([
      router,
      row("coder", { toolCallingEnabled: false }),
      row("default"),
    ]);
    const messages = [message("user", "/code a parser")];

    await expect(route(messages)).resolves.toMatchObject({
      routing: { modelConfigId: "coder", rule: "pattern" },
    });
    await expect(route(messages, { needsTools: true })).resolves.toMatchObject({
      routing: { modelConfigId: "default", rule: "default" },
    });
  });

  it("moves a message with an image off a text-only model", async () => {
    mocks.resolveModelCapabilities.mockImplementation(
      (_discovered: unknown, _provider: unknown, model: string) =>
        model === "coder" ? { inputModalities: ["text"] } : undefined,
    );
    const withImage = message("user", "/code what is in this picture", {
      parts: [
        { type: "text", text: "/code what is in this picture" },
        { type: "file", mediaType: "image/png", url: "upload-id" },
      ],
    } as Partial<UIMessage>);

    await expect(route([withImage])).resolves.toMatchObject({
      routing: { modelConfigId: "default", rule: "default" },
    });
    // An image further back does not hold the next question to that model.
    await expect(
      route([
        withImage,
        message("assistant", "A cat."),
        message("user", "/code now a parser"),
      ]),
    ).resolves.toMatchObject({ routing: { modelConfigId: "coder" } });
  });

  it("never sends a turn to another router or to an image model", async () => {
    mocks.listModelConfigs.mockResolvedValue([
      router,
      row("coder", { router: config }),
      row("default", { modelType: "image" }),
    ]);

    await expect(route([message("user", "/code a parser")])).resolves.toBeNull();
  });

  it("is nothing for a row that is not a router", async () => {
    await expect(
      route([message("user", "hello")], { router: row("default") }),
    ).resolves.toBeNull();
    expect(mocks.listModelConfigs).not.toHaveBeenCalled();
  });
});
