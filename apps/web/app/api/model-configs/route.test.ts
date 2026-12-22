import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  createModelConfig: vi.fn(),
  listModelConfigs: vi.fn(),
  toAdminModelConfig: vi.fn((row) => row),
  resolveModelContextWindow: vi.fn(),
  resolveModelCapabilities: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/server", () => ({
  auth: { api: { getSession: mocks.getSession } },
}));
vi.mock("@/lib/db/modelConfigs", () => ({
  createModelConfig: mocks.createModelConfig,
  listModelConfigs: mocks.listModelConfigs,
  toAdminModelConfig: mocks.toAdminModelConfig,
}));
vi.mock("@/lib/providers/server/model-catalog", () => ({
  resolveModelContextWindow: mocks.resolveModelContextWindow,
  resolveModelCapabilities: mocks.resolveModelCapabilities,
}));

import { GET, POST } from "./route";

function request(input: Record<string, unknown>): Request {
  return new Request("http://server.test/api/model-configs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      label: "Bedrock test",
      providerId: "bedrock",
      apiFormat: "auto",
      baseUrl: "https://bedrock-mantle.us-east-1.api.aws/v1",
      apiKey: "key",
      model: "openai.gpt-5.6-terra",
      pricing: null,
      providerOptions: null,
      systemPrompt: null,
      enabled: true,
      sortOrder: 0,
      ...input,
    }),
  });
}

describe("model config save validation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.resolveModelContextWindow.mockReturnValue(128_000);
    mocks.resolveModelCapabilities.mockReturnValue({
      inputModalities: ["text"],
    });
    mocks.getSession.mockResolvedValue({
      user: { id: "admin", role: "admin" },
    });
  });

  it.each([
    [
      "an unsupported Bedrock model family",
      { model: "future.unknown-model" },
      "Unsupported Bedrock model",
    ],
    [
      "a Bedrock endpoint without the Mantle root",
      { baseUrl: "https://bedrock-mantle.us-east-1.api.aws" },
      "must end with /v1",
    ],
  ])("rejects %s before persistence", async (_name, input, message) => {
    const response = await POST(request(input));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: expect.stringContaining(message),
    });
    expect(mocks.createModelConfig).not.toHaveBeenCalled();
  });

  it("persists administrator pricing overrides", async () => {
    const pricing = {
      input: 2,
      output: 8,
      cacheRead: 0.2,
      cacheWrite: 2.5,
    };
    mocks.createModelConfig.mockImplementation(async (input) => ({
      id: "configured-model",
      createdAt: new Date(),
      updatedAt: new Date(),
      ...input,
    }));

    const response = await POST(request({ pricing }));

    expect(response.status).toBe(201);
    expect(mocks.createModelConfig).toHaveBeenCalledWith(
      expect.objectContaining({ pricing }),
    );
  });
});

describe("per-user models", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.resolveModelContextWindow.mockReturnValue(128_000);
    mocks.resolveModelCapabilities.mockReturnValue({ inputModalities: ["text"] });
  });

  it("saves a per-user model without a key of its own, and never stores the validation placeholder", async () => {
    mocks.getSession.mockResolvedValue({ user: { id: "admin", role: "admin" } });
    mocks.createModelConfig.mockImplementation(async (input) => ({ id: "m", ...input }));

    const response = await POST(
      request({
        providerId: "openai",
        apiFormat: "auto",
        baseUrl: "https://api.openai.com/v1",
        apiKey: null,
        model: "gpt-5.6",
        credentialScope: "user",
      }),
    );

    expect(response.status).toBe(201);
    expect(mocks.createModelConfig).toHaveBeenCalledWith(
      expect.objectContaining({ credentialScope: "user", apiKey: null }),
    );
  });

  it("lists per-user models to everyone, like shared ones", async () => {
    mocks.getSession.mockResolvedValue({ user: { id: "alice", role: "user" } });
    const row = (id: string, credentialScope: string) => ({
      id,
      label: id,
      providerId: "custom",
      apiFormat: "openai-chat",
      baseUrl: "http://localhost:8000/v1",
      apiKey: null,
      model: id,
      enabled: true,
      modelType: "chat",
      credentialScope,
      toolCallingEnabled: true,
      providerOptions: null,
    });
    mocks.listModelConfigs.mockResolvedValue([
      row("shared", "shared"),
      row("personal", "user"),
      { ...row("hidden", "user"), enabled: false },
    ]);

    const response = await GET(new Request("http://server.test/api/model-configs"));
    const json = (await response.json()) as { modelConfigs: { id: string }[] };

    // Anyone without their own key chats on the model's, so nothing is hidden.
    expect(json.modelConfigs.map((m) => m.id)).toEqual(["shared", "personal"]);
  });
});

describe("admin model configs", () => {
  const rows = [
    { id: "router", providerId: "openrouter", apiFormat: "auto" },
    { id: "local", providerId: "vllm", apiFormat: "auto" },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getSession.mockResolvedValue({
      user: { id: "admin", role: "admin" },
    });
    mocks.listModelConfigs.mockResolvedValue(rows);
  });

  it("shows clients without the client header only providers they know", async () => {
    const response = await GET(
      new Request("http://server.test/api/model-configs?admin=1"),
    );

    await expect(response.json()).resolves.toEqual({
      modelConfigs: [
        { id: "router", providerId: "custom", apiFormat: "openai-chat" },
        { id: "local", providerId: "vllm", apiFormat: "auto" },
      ],
    });
  });

  it("returns stored providers to clients that send the header", async () => {
    const response = await GET(
      new Request("http://server.test/api/model-configs?admin=1", {
        headers: { "X-OvertChat-Client": "mobile/1.20.1" },
      }),
    );

    await expect(response.json()).resolves.toEqual({ modelConfigs: rows });
  });
});

describe("routers in the model lists", () => {
  const chat = (id: string, extra: Record<string, unknown> = {}) => ({
    id,
    label: id,
    modelType: "chat",
    providerId: "custom",
    apiFormat: "openai-chat",
    baseUrl: "http://localhost:8000/v1",
    apiKey: null,
    model: id,
    pricing: null,
    contextWindow: null,
    discoveredContextWindow: null,
    discoveredCapabilities: null,
    systemPrompt: null,
    providerOptions: null,
    toolCallingEnabled: true,
    enabled: true,
    ...extra,
  });
  const router = (id: string, extra: Record<string, unknown> = {}) =>
    chat(id, {
      label: "Auto",
      baseUrl: "",
      model: "router",
      router: {
        patterns: [{ pattern: "^/code", modelConfigId: "tools" }],
        conditions: [],
        defaultModelConfigId: "text-only",
        scoring: null,
      },
      ...extra,
    });

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.resolveModelContextWindow.mockReturnValue(128_000);
    mocks.resolveModelCapabilities.mockReturnValue({
      inputModalities: ["text"],
    });
    mocks.listModelConfigs.mockResolvedValue([
      chat("text-only", { toolCallingEnabled: false }),
      router("router"),
      chat("tools", { enabled: false }),
      router("plain", {
        router: {
          patterns: [],
          conditions: [],
          defaultModelConfigId: "text-only",
          scoring: null,
        },
      }),
      router("off", { enabled: false }),
    ]);
  });

  it("lists an enabled router to everyone as an entry like a model", async () => {
    mocks.getSession.mockResolvedValue({ user: { id: "user", role: "user" } });

    const { modelConfigs } = await (
      await GET(new Request("http://server.test/api/model-configs"))
    ).json();

    expect(
      modelConfigs.map((model: { id: string }) => model.id),
    ).toEqual(["text-only", "router", "plain"]);
    // It offers tools when a model behind it does, hidden or not.
    expect(modelConfigs[1]).toEqual({
      id: "router",
      label: "Auto",
      displayProvider: "Router",
      model: "router",
      hasProviderOptions: false,
      toolCallingEnabled: true,
      isRouter: true,
    });
    expect(modelConfigs[2]).toMatchObject({
      id: "plain",
      toolCallingEnabled: false,
      isRouter: true,
    });
    expect(modelConfigs[0]).not.toHaveProperty("isRouter");
  });

  it("keeps routers from a settings screen that does not ask for them", async () => {
    mocks.getSession.mockResolvedValue({
      user: { id: "admin", role: "admin" },
    });
    const ids = async (query: string) =>
      (
        await (
          await GET(
            new Request(`http://server.test/api/model-configs?${query}`, {
              headers: { "X-OvertChat-Client": "mobile/1.32.0" },
            }),
          )
        ).json()
      ).modelConfigs.map((model: { id: string }) => model.id);

    expect(await ids("admin=1")).toEqual(["text-only", "tools"]);
    expect(await ids("admin=1&routers=1")).toEqual([
      "text-only",
      "router",
      "tools",
      "plain",
      "off",
    ]);
  });
});

describe("public model configs", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.resolveModelContextWindow.mockReturnValue(128_000);
    mocks.resolveModelCapabilities.mockReturnValue({
      inputModalities: ["text"],
    });
    mocks.getSession.mockResolvedValue({
      user: { id: "user", role: "user" },
    });
  });

  it("exposes whether the selected model supports tool calling", async () => {
    mocks.listModelConfigs.mockResolvedValue([
      {
        id: "text-only",
        label: "Text only",
        providerId: "custom",
        apiFormat: "openai-chat",
        baseUrl: "http://localhost:8000/v1",
        apiKey: null,
        model: "text-only",
        pricing: {
          input: 2,
          output: 8,
          cacheRead: 0,
          cacheWrite: 0,
        },
        contextWindow: null,
        discoveredContextWindow: null,
        discoveredCapabilities: null,
        systemPrompt: null,
        providerOptions: null,
        toolCallingEnabled: false,
        enabled: true,
        sortOrder: 0,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ]);

    const response = await GET(
      new Request("http://server.test/api/model-configs"),
    );

    expect(response.status).toBe(200);
    expect(mocks.resolveModelContextWindow).toHaveBeenCalledWith(
      null,
      null,
      "custom",
      "text-only",
    );
    expect(mocks.resolveModelCapabilities).toHaveBeenCalledWith(
      null,
      "custom",
      "text-only",
      undefined,
    );
    const body = await response.json();
    expect(body).toMatchObject({
      modelConfigs: [
        {
          id: "text-only",
          contextWindow: 128_000,
          capabilities: { inputModalities: ["text"] },
          toolCallingEnabled: false,
        },
      ],
    });
    expect(body.modelConfigs[0]).not.toHaveProperty("pricing");
  });
});
