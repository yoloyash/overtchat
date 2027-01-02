import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ModelConfigRow } from "@/lib/db/modelConfigs";

const mocks = vi.hoisted(() => ({
  createConfiguredLanguageModel: vi.fn(),
  generateObject: vi.fn(),
  generateText: vi.fn(),
  resolveModelCapabilities: vi.fn(),
  estimateGenerationCost: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("ai", async (importOriginal) => ({
  NoObjectGeneratedError: (await importOriginal<typeof import("ai")>())
    .NoObjectGeneratedError,
  generateObject: mocks.generateObject,
  generateText: mocks.generateText,
}));
vi.mock("@/lib/providers/server/registry", () => ({
  createConfiguredLanguageModel: mocks.createConfiguredLanguageModel,
}));
vi.mock("@/lib/providers/server/model-catalog", () => ({
  resolveModelCapabilities: mocks.resolveModelCapabilities,
}));
vi.mock("@/lib/providers/server/model-cost", () => ({
  estimateGenerationCost: mocks.estimateGenerationCost,
}));

import { NoObjectGeneratedError } from "ai";
import {
  ROUTER_SCORING_TIMEOUT_MS,
  middleTruncate,
  readScores,
  readScoresFromText,
  scoreConditions,
  scoringPrompt,
} from "./score";

const modelConfig = {
  id: "scorer",
  providerId: "custom",
  apiFormat: "openai-chat",
  baseUrl: "http://example.test/v1",
  apiKey: null,
  headers: null,
  model: "small-model",
  pricing: null,
  providerOptions: { temperature: 0 },
  discoveredCapabilities: null,
  reasoningOverride: null,
} as unknown as ModelConfigRow;

const usage = {
  inputTokens: 120,
  inputTokenDetails: {
    noCacheTokens: 100,
    cacheReadTokens: 20,
    cacheWriteTokens: 0,
  },
  outputTokens: 12,
  totalTokens: 132,
};

const conversation = [
  { role: "user" as const, text: "Prove this theorem step by step" },
];
const conditions = ["needs careful reasoning", "is small talk"];

function score(signal?: AbortSignal) {
  return scoreConditions({
    modelConfig,
    conversation,
    conditions,
    chatId: "chat",
    signal,
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.createConfiguredLanguageModel.mockReturnValue({
    model: "language-model",
    providerOptions: { custom: { temperature: 0 } },
  });
  mocks.resolveModelCapabilities.mockReturnValue(undefined);
  mocks.estimateGenerationCost.mockReturnValue(null);
});

describe("scoring prompt", () => {
  it("asks one question per condition about the latest messages", () => {
    const prompt = JSON.parse(
      scoringPrompt(
        [
          ...Array.from({ length: 5 }, (_, index) => ({
            role: "user" as const,
            text: `old ${index}`,
          })),
          { role: "assistant" as const, text: "An answer" },
          { role: "user" as const, text: "The latest question" },
        ],
        conditions,
      ),
    );
    expect(prompt.questions).toEqual([
      { name: "condition_1", instructions: "Condition:\nneeds careful reasoning" },
      { name: "condition_2", instructions: "Condition:\nis small talk" },
    ]);
    // Only the last six messages are read.
    expect(prompt.input).not.toContain("old 0");
    expect(prompt.input).toContain(
      "USER: old 1\nUSER: old 2\nUSER: old 3\nUSER: old 4\nASSISTANT: An answer\nUSER: The latest question",
    );
  });

  it("keeps both ends of a long message", () => {
    const text = `${"a".repeat(3000)}${"b".repeat(3000)}`;
    const cut = middleTruncate(text, 2000);
    expect(cut).toHaveLength(2000);
    expect(cut.startsWith("aaa")).toBe(true);
    expect(cut.endsWith("bbb")).toBe(true);
    expect(cut).toContain("…");
    expect(middleTruncate("short", 2000)).toBe("short");
    expect(scoringPrompt([{ role: "user", text }], ["x"])).not.toContain(
      "a".repeat(1001),
    );
  });
});

describe("reading scores", () => {
  it("returns one number per condition, in order", () => {
    expect(readScores({ condition_2: 1, condition_1: 0 }, 2)).toEqual([0, 1]);
  });

  it.each([
    ["a missing condition", { condition_1: 0.4 }],
    ["a number above 1", { condition_1: 0.4, condition_2: 1.2 }],
    ["a number below 0", { condition_1: -0.1, condition_2: 0.2 }],
    ["a string", { condition_1: "0.4", condition_2: 0.2 }],
    ["NaN", { condition_1: Number.NaN, condition_2: 0.2 }],
    ["no object", null],
  ])("scores nothing for %s", (_name, value) => {
    expect(readScores(value, 2)).toBeNull();
  });

  it("finds the JSON inside prose or a code fence", () => {
    expect(
      readScoresFromText(
        'Here you go:\n```json\n{"condition_1": 0.9, "condition_2": 0.05}\n```',
        2,
      ),
    ).toEqual([0.9, 0.05]);
    expect(readScoresFromText("I cannot say.", 2)).toBeNull();
    expect(readScoresFromText("{not json}", 2)).toBeNull();
  });
});

describe("scoring call", () => {
  it("asks a model without known structured output for JSON in plain text", async () => {
    mocks.generateText.mockResolvedValue({
      text: '{"condition_1": 0.8, "condition_2": 0.1}',
      usage,
      finishReason: "stop",
    });

    const result = await score();

    expect(result.scores).toEqual([0.8, 0.1]);
    expect(mocks.generateObject).not.toHaveBeenCalled();
    expect(mocks.createConfiguredLanguageModel).toHaveBeenCalledWith(
      expect.objectContaining({
        model: "small-model",
        apiKey: null,
        providerOptions: { temperature: 0 },
        supportsStructuredOutput: false,
      }),
    );
    const call = mocks.generateText.mock.calls[0][0];
    expect(call).toMatchObject({
      model: "language-model",
      providerOptions: { custom: { temperature: 0 } },
      maxRetries: 0,
    });
    expect(call.prompt).toContain("condition_1, condition_2");
    // Nothing a strict endpoint might refuse is added to the request.
    for (const key of ["temperature", "seed", "maxOutputTokens", "system"]) {
      expect(call).not.toHaveProperty(key);
    }
    expect(result.usage).toMatchObject({
      providerId: "custom",
      model: "small-model",
      inputTokens: 120,
      uncachedInputTokens: 100,
      cacheReadTokens: 20,
      outputTokens: 12,
      totalTokens: 132,
      finishReason: "stop",
    });
  });

  it("gives a model with structured output a schema of one number per condition", async () => {
    mocks.resolveModelCapabilities.mockReturnValue({ structuredOutput: true });
    mocks.generateObject.mockResolvedValue({
      object: { condition_1: 0.3, condition_2: 0.6 },
      usage,
      finishReason: "stop",
    });
    mocks.estimateGenerationCost.mockReturnValue({
      costSource: "model_config",
      totalCostNanoUsd: 100_000,
    });

    const result = await score();

    expect(result.scores).toEqual([0.3, 0.6]);
    expect(mocks.generateText).not.toHaveBeenCalled();
    expect(mocks.createConfiguredLanguageModel).toHaveBeenCalledWith(
      expect.objectContaining({ supportsStructuredOutput: true }),
    );
    const { schema } = mocks.generateObject.mock.calls[0][0];
    expect(schema.safeParse({ condition_1: 0.3, condition_2: 0.6 }).success)
      .toBe(true);
    expect(schema.safeParse({ condition_1: 0.3 }).success).toBe(false);
    expect(result.usage).toMatchObject({
      costSource: "model_config",
      totalCostNanoUsd: 100_000,
    });
  });

  it("keeps the spend of a reply it could not read", async () => {
    mocks.generateText.mockResolvedValue({
      text: "Probably the first one.",
      usage,
      finishReason: "stop",
    });

    const result = await score();

    expect(result.scores).toBeNull();
    expect(result.usage).toMatchObject({ totalTokens: 132 });
  });

  it("keeps the spend of a structured reply that did not fit the schema", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    mocks.resolveModelCapabilities.mockReturnValue({ structuredOutput: true });
    mocks.generateObject.mockRejectedValue(
      new NoObjectGeneratedError({
        message: "No object generated: could not parse the response.",
        text: "not json",
        response: { id: "r", timestamp: new Date(0), modelId: "small-model" },
        usage: usage as never,
        finishReason: "stop",
      }),
    );

    const result = await score();

    expect(result.scores).toBeNull();
    expect(result.usage).toMatchObject({
      model: "small-model",
      totalTokens: 132,
      finishReason: "stop",
    });
    warn.mockRestore();
  });

  it("scores nothing when the call fails, without throwing", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    mocks.generateText.mockRejectedValue(new Error("connection refused"));

    await expect(score()).resolves.toEqual({ scores: null, usage: null });
    warn.mockRestore();
  });

  it("scores nothing when the model cannot be built", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    mocks.createConfiguredLanguageModel.mockImplementation(() => {
      throw new Error("unsupported endpoint");
    });

    await expect(score()).resolves.toEqual({ scores: null, usage: null });
    expect(mocks.generateText).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it("stops with the turn and gives up on a model that hangs", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    // The platform's timeout signal does not run on fake timers.
    const hang = new AbortController();
    const timeout = vi
      .spyOn(AbortSignal, "timeout")
      .mockReturnValue(hang.signal);
    mocks.generateText.mockImplementation(
      ({ abortSignal }: { abortSignal: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          abortSignal.addEventListener("abort", () =>
            reject(abortSignal.reason),
          );
        }),
    );

    const turn = new AbortController();
    const stopped = score(turn.signal);
    turn.abort();
    await expect(stopped).resolves.toEqual({ scores: null, usage: null });

    const hung = score();
    expect(timeout).toHaveBeenLastCalledWith(ROUTER_SCORING_TIMEOUT_MS);
    hang.abort();
    await expect(hung).resolves.toEqual({ scores: null, usage: null });

    timeout.mockRestore();
    warn.mockRestore();
  });
});
