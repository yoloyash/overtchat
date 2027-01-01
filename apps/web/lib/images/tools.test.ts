import { beforeEach, describe, expect, it, vi } from "vitest";
import type { UIMessage } from "ai";
import type { ImageGenerationOutput } from "@overtchat/shared";
const mocks = vi.hoisted(() => ({
  config: vi.fn(),
  read: vi.fn(),
  store: vi.fn(),
  generate: vi.fn(),
}));
vi.mock("server-only", () => ({}));
// A test names one model, or the enabled list with the default first.
vi.mock("@/lib/db/modelConfigs", () => ({
  listImageModelConfigs: () => [mocks.config() ?? []].flat(),
}));
vi.mock("@/lib/db/uploads", () => ({
  readFetchedImage: mocks.read,
  storeFetchedImage: mocks.store,
}));
vi.mock("@/lib/providers/server/image-generation", () => ({
  runImageProvider: mocks.generate,
}));
import { createImageTools, withImageReferences } from "./tools";

const execution = { toolCallId: "call", messages: [], context: {} };
const attached: UIMessage[] = [
  {
    id: "user",
    role: "user",
    parts: [
      {
        type: "file",
        mediaType: "image/png",
        filename: "reference.png",
        url: "/api/uploads/reference",
      },
      { type: "text", text: "Make the sky blue" },
    ],
  },
];
beforeEach(() => {
  vi.resetAllMocks();
  mocks.config.mockReturnValue({
    providerId: "openai",
    baseUrl: "http://images/v1",
    apiKey: null,
    model: "image-model",
  });
  mocks.read.mockResolvedValue({
    data: new Uint8Array([1, 2]),
    mediaType: "image/png",
    filename: "reference.png",
  });
  mocks.store.mockResolvedValue({ uploadUrl: "/api/uploads/generated" });
  mocks.generate.mockResolvedValue({
    data: new Uint8Array([3, 4]),
    mediaType: "image/png",
  });
});

describe("image tools", () => {
  it("resolves references through owner-scoped storage and applies explicit user settings", async () => {
    const tools = createImageTools({
      userId: "alice",
      messages: attached,
      supportsImageInput: false,
      options: { size: "1024x1536", quality: "low" },
    });
    const output = (await tools.edit_image!.execute!(
      { prompt: "Blue sky", image_ids: ["reference"], quality: "high" },
      execution,
    )) as ImageGenerationOutput;
    expect(mocks.read).toHaveBeenCalledWith("/api/uploads/reference", "alice");
    expect(mocks.generate).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        references: [new Uint8Array([1, 2])],
        size: "1024x1536",
        quality: "low",
      }),
      undefined,
    );
    expect(mocks.store).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "alice" }),
    );
    expect(output.referenceImageIds).toEqual(["reference"]);
    expect(output.images[0].url).toBe("/api/uploads/generated");
  });

  it("rejects references outside the conversation and another user's uploads", async () => {
    const tools = createImageTools({
      userId: "alice",
      messages: attached,
      supportsImageInput: false,
    });
    await expect(
      tools.edit_image!.execute!(
        { prompt: "Edit", image_ids: ["unrelated"] },
        execution,
      ),
    ).rejects.toThrow("not attached");
    mocks.read.mockResolvedValue(null);
    await expect(
      tools.edit_image!.execute!(
        { prompt: "Edit", image_ids: ["reference"] },
        execution,
      ),
    ).rejects.toThrow("unavailable");
    expect(mocks.generate).not.toHaveBeenCalled();
  });

  it("keeps image IDs available to text-only models without sending image bytes", () => {
    const converted = withImageReferences(attached, false);
    expect(converted[0].parts.every((part) => part.type !== "file")).toBe(true);
    expect(JSON.stringify(converted)).toContain("reference.png");
    expect(withImageReferences(attached, true)[0].parts[0].type).toBe("file");
    expect(attached[0].parts[0].type).toBe("file");
  });

  it("shows new results to vision models, and only retains IDs in later turns", async () => {
    const tools = createImageTools({
      userId: "alice",
      messages: [],
      supportsImageInput: true,
    });
    const output = (await tools.generate_image.execute!(
      { prompt: "A kite" },
      execution,
    )) as ImageGenerationOutput;
    const toModel = { toolCallId: "call", input: { prompt: "A kite" }, output };
    const current = await tools.generate_image.toModelOutput!(toModel);
    expect(JSON.stringify(current)).toContain('"type":"file"');
    const history: UIMessage[] = [
      {
        id: "assistant",
        role: "assistant",
        parts: [
          {
            type: "tool-generate_image",
            toolCallId: "call",
            state: "output-available",
            input: toModel.input,
            output,
          },
        ],
      },
    ];
    const next = createImageTools({
      userId: "alice",
      messages: history,
      supportsImageInput: true,
    });
    const replay = await next.generate_image.toModelOutput!(toModel);
    expect(JSON.stringify(replay)).not.toContain('"type":"file"');
    await next.edit_image!.execute!(
      { prompt: "Make it blue", image_ids: ["generated"] },
      execution,
    );
    expect(mocks.read).toHaveBeenLastCalledWith(
      "/api/uploads/generated",
      "alice",
    );
  });

  it("passes cancellation to the provider and does not store failed results", async () => {
    const controller = new AbortController();
    mocks.generate.mockRejectedValue(new Error("Image generation stopped."));
    const tools = createImageTools({
      userId: "alice",
      messages: [],
      supportsImageInput: false,
    });
    await expect(
      tools.generate_image.execute!(
        { prompt: "A kite" },
        { ...execution, abortSignal: controller.signal },
      ),
    ).rejects.toThrow("stopped");
    expect(mocks.generate).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      controller.signal,
    );
    expect(mocks.store).not.toHaveBeenCalled();
  });

  it("reports each provider charge at the image model's rates, even if storing fails", async () => {
    mocks.config.mockReturnValue({
      providerId: "google",
      baseUrl: "http://images/v1beta",
      apiKey: null,
      model: "google/gemini-nano-banana-2.1",
      pricing: { input: 1.5, output: 30, cacheRead: 0, cacheWrite: 0 },
    });
    mocks.generate.mockResolvedValue({
      data: new Uint8Array([3, 4]),
      mediaType: "image/png",
      usage: { inputTokens: 10, outputTokens: 1_290, totalTokens: 1_300 },
    });
    mocks.store.mockRejectedValue(new Error("disk full"));
    const onUsage = vi.fn();
    const tools = createImageTools({
      userId: "alice",
      messages: [],
      supportsImageInput: false,
      onUsage,
    });
    await expect(
      tools.generate_image.execute!(
        { prompt: "A kite" },
        { ...execution, toolCallId: "kite" },
      ),
    ).rejects.toThrow("disk full");
    expect(onUsage).toHaveBeenCalledExactlyOnceWith({
      toolCallId: "kite",
      occurredAt: expect.any(Date),
      providerId: "google",
      model: "google/gemini-nano-banana-2.1",
      inputTokens: 10,
      outputTokens: 1_290,
      totalTokens: 1_300,
      costSource: "model_config",
      inputCostNanoUsd: 15_000,
      outputCostNanoUsd: 38_700_000,
      cacheReadCostNanoUsd: 0,
      cacheWriteCostNanoUsd: 0,
      totalCostNanoUsd: 38_715_000,
    });
  });

  it("reports unpriced usage without tokens and nothing for failed requests", async () => {
    const onUsage = vi.fn();
    const tools = createImageTools({
      userId: "alice",
      messages: [],
      supportsImageInput: false,
      onUsage,
    });
    await tools.generate_image.execute!({ prompt: "A kite" }, execution);
    expect(onUsage).toHaveBeenCalledExactlyOnceWith({
      toolCallId: "call",
      occurredAt: expect.any(Date),
      providerId: "openai",
      model: "image-model",
      inputTokens: undefined,
      outputTokens: undefined,
      totalTokens: undefined,
    });
    mocks.generate.mockRejectedValue(new Error("rate limited"));
    await expect(
      tools.generate_image.execute!({ prompt: "A kite" }, execution),
    ).rejects.toThrow("rate limited");
    expect(onUsage).toHaveBeenCalledOnce();
  });
});

it("does not call an image provider after the active image model is disabled", async () => {
  mocks.config.mockReturnValue(null);
  const tools = createImageTools({
    userId: "alice",
    messages: [],
    supportsImageInput: false,
  });
  await expect(
    tools.generate_image.execute!({ prompt: "A kite" }, execution),
  ).rejects.toThrow("Settings → Models");
  expect(mocks.generate).not.toHaveBeenCalled();
});
it("uses Gemini defaults for quality instead of claiming OpenAI quality was applied", async () => {
  mocks.config.mockReturnValue({
    providerId: "google",
    baseUrl: "http://images/v1",
    apiKey: "key",
    model: "gemini-3.1-flash-image",
  });
  const tools = createImageTools({
    userId: "alice",
    messages: [],
    supportsImageInput: false,
    options: { size: "1536x1024", quality: "high" },
  });
  const result = await tools.generate_image.execute!(
    { prompt: "A kite" },
    execution,
  );
  expect(result).toMatchObject({ quality: "auto", size: "1536x1024" });
});

it("keeps custom provider settings authoritative and omits unsupported editing", async () => {
  mocks.config.mockReturnValue({
    providerId: "custom",
    baseUrl: "http://images/v1",
    apiKey: null,
    model: "flux2-klein-4b",
    providerOptions: { size: "512x512", extraBody: { seed: 7 } },
  });
  const tools = createImageTools({
    userId: "alice",
    messages: [],
    supportsImageInput: false,
    options: { size: "1536x1024", quality: "low" },
  });
  expect(tools).not.toHaveProperty("edit_image");
  const result = await tools.generate_image.execute!(
    { prompt: "A kite", size: "1024x1024", quality: "high" },
    execution,
  );
  expect(mocks.generate).toHaveBeenCalledWith(
    expect.objectContaining({
      providerOptions: { size: "512x512", extraBody: { seed: 7 } },
    }),
    expect.objectContaining({ size: "auto", quality: "auto" }),
    undefined,
  );
  expect(result).toMatchObject({
    providerSize: "512x512",
    quality: "auto",
    size: "auto",
  });
  expect(mocks.store).toHaveBeenCalledWith(
    expect.objectContaining({ userId: "alice" }),
  );
});

describe("several image models", () => {
  const openai = {
    id: "openai-images",
    providerId: "openai",
    baseUrl: "http://openai/v1",
    apiKey: null,
    model: "gpt-image",
  };
  const local = {
    id: "local-images",
    providerId: "custom",
    baseUrl: "http://local/v1",
    apiKey: null,
    model: "flux",
    providerOptions: { size: "512x512" },
    pricing: { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 },
  };
  const tools = (
    modelId?: string,
    onUsage = vi.fn(),
    preferredModelId?: string,
  ) =>
    createImageTools({
      userId: "alice",
      messages: attached,
      supportsImageInput: false,
      modelId,
      preferredModelId,
      onUsage,
    });
  const calledModels = () =>
    mocks.generate.mock.calls.map(([connection]) => connection.model);

  it("creates with the model picked for the chat, and with the default otherwise", async () => {
    mocks.config.mockReturnValue([openai, local]);
    const onUsage = vi.fn();
    const result = await tools("local-images", onUsage).generate_image.execute!(
      { prompt: "A kite" },
      execution,
    );
    // The picked model's own settings and rates apply, not the default's.
    expect(result).toMatchObject({ model: "flux", providerSize: "512x512" });
    expect(onUsage).toHaveBeenCalledWith(
      expect.objectContaining({ providerId: "custom", model: "flux" }),
    );

    await tools().generate_image.execute!({ prompt: "A kite" }, execution);
    // A pick that is no longer offered is not an error.
    await tools("deleted-model").generate_image.execute!(
      { prompt: "A kite" },
      execution,
    );
    expect(calledModels()).toEqual(["flux", "gpt-image", "gpt-image"]);
  });

  it("creates with the chat model's image model until the chat picks another", async () => {
    mocks.config.mockReturnValue([openai, local]);
    const create = (picked?: string, preferred?: string) =>
      tools(picked, undefined, preferred).generate_image.execute!(
        { prompt: "A kite" },
        execution,
      );
    await create(undefined, "local-images");
    await create("openai-images", "local-images");
    // A pick that is gone falls to the preference before the default.
    await create("deleted-model", "local-images");
    await create(undefined, "deleted-model");
    expect(calledModels()).toEqual(["flux", "gpt-image", "flux", "gpt-image"]);
  });

  it("edits with the first model that can when the chosen one cannot", async () => {
    mocks.config.mockReturnValue([local, openai]);
    const chosen = tools();
    await chosen.edit_image!.execute!(
      { prompt: "Blue sky", image_ids: ["reference"] },
      execution,
    );
    await chosen.generate_image.execute!({ prompt: "A kite" }, execution);
    expect(calledModels()).toEqual(["gpt-image", "flux"]);

    mocks.config.mockReturnValue([local]);
    expect(tools()).not.toHaveProperty("edit_image");
  });
});

it("prices custom backend usage at administrator rates", async () => {
  mocks.config.mockReturnValue({
    providerId: "custom",
    baseUrl: "http://images/v1",
    apiKey: null,
    model: "flux2-klein-4b",
    providerOptions: {},
    pricing: { input: 5, output: 40, cacheRead: 0, cacheWrite: 0 },
  });
  mocks.generate.mockResolvedValue({
    data: new Uint8Array([3, 4]),
    mediaType: "image/png",
    usage: { inputTokens: 7, outputTokens: 1_000, totalTokens: 1_007 },
  });
  const onUsage = vi.fn();
  const tools = createImageTools({
    userId: "alice",
    messages: [],
    supportsImageInput: false,
    onUsage,
  });
  await tools.generate_image.execute!({ prompt: "A kite" }, execution);
  expect(onUsage).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      providerId: "custom",
      model: "flux2-klein-4b",
      inputTokens: 7,
      outputTokens: 1_000,
      totalTokens: 1_007,
      costSource: "model_config",
      inputCostNanoUsd: 35_000,
      outputCostNanoUsd: 40_000_000,
      totalCostNanoUsd: 40_035_000,
    }),
  );
});

it("records OpenRouter images at the charge the provider reports", async () => {
  mocks.config.mockReturnValue({
    providerId: "openrouter",
    baseUrl: "https://openrouter.ai/api/v1",
    apiKey: "router-key",
    model: "qwen/qwen-image-2.1-turbo",
    pricing: null,
  });
  mocks.generate.mockResolvedValue({
    data: new Uint8Array([3, 4]),
    mediaType: "image/png",
    usage: { inputTokens: 12, outputTokens: 4_175, totalTokens: 4_187 },
    reportedCost: {
      inputCostNanoUsd: 0,
      outputCostNanoUsd: 18_400_000,
      totalCostNanoUsd: 18_400_000,
    },
  });
  const onUsage = vi.fn();
  const tools = createImageTools({
    userId: "alice",
    messages: [],
    supportsImageInput: false,
    onUsage,
  });
  expect(tools.edit_image).toBeDefined();
  await tools.generate_image.execute!(
    { prompt: "A kite", quality: "high" },
    execution,
  );
  expect(mocks.generate).toHaveBeenCalledWith(
    expect.objectContaining({
      providerId: "openrouter",
      headers: expect.objectContaining({ "X-OpenRouter-Title": "OvertChat" }),
    }),
    expect.objectContaining({ size: "auto", quality: "high" }),
    undefined,
  );
  expect(onUsage).toHaveBeenCalledExactlyOnceWith({
    toolCallId: "call",
    occurredAt: expect.any(Date),
    providerId: "openrouter",
    model: "qwen/qwen-image-2.1-turbo",
    inputTokens: 12,
    outputTokens: 4_175,
    totalTokens: 4_187,
    costSource: "provider",
    inputCostNanoUsd: 0,
    outputCostNanoUsd: 18_400_000,
    cacheReadCostNanoUsd: 0,
    cacheWriteCostNanoUsd: 0,
    totalCostNanoUsd: 18_400_000,
  });
});

it("only exposes custom editing when explicitly enabled", () => {
  mocks.config.mockReturnValue({
    providerId: "custom",
    baseUrl: "http://images/v1",
    apiKey: null,
    model: "local",
    providerOptions: { supportsEditing: true },
  });
  expect(
    createImageTools({
      userId: "alice",
      messages: [],
      supportsImageInput: false,
    }).edit_image,
  ).toBeDefined();
});

it.each([
  { editSize: undefined, expectedSize: "1024x1024" },
  { editSize: "512x512", expectedSize: "512x512" },
  { editSize: "auto", expectedSize: "auto" },
])(
  "records the effective custom edit size $editSize in image details",
  async ({ editSize, expectedSize }) => {
    mocks.config.mockReturnValue({
      providerId: "custom",
      baseUrl: "http://images/v1",
      apiKey: null,
      model: "local",
      providerOptions: { size: "1024x1024", supportsEditing: true, editSize },
    });
    const tools = createImageTools({
      userId: "alice",
      messages: attached,
      supportsImageInput: false,
    });
    const generated = await tools.generate_image.execute!(
      { prompt: "A kite" },
      execution,
    );
    expect(generated).toMatchObject({ providerSize: "1024x1024" });
    const edited = await tools.edit_image!.execute!(
      { prompt: "Make it blue", image_ids: ["reference"] },
      execution,
    );
    expect(edited).toMatchObject({
      providerSize: expectedSize,
      referenceImageIds: ["reference"],
    });
  },
);
