import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  discoverProviderModels: vi.fn(),
  catalogContextWindowFor: vi.fn(),
  catalogCapabilitiesFor: vi.fn(),
  catalogImagePricingFor: vi.fn(),
  catalogPricingFor: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/server", () => ({
  auth: { api: { getSession: mocks.getSession } },
}));
vi.mock("@/lib/providers/server/registry", () => ({
  discoverProviderModels: mocks.discoverProviderModels,
}));
vi.mock("@/lib/providers/server/model-catalog", () => ({
  catalogContextWindowFor: mocks.catalogContextWindowFor,
  catalogCapabilitiesFor: mocks.catalogCapabilitiesFor,
  catalogImagePricingFor: mocks.catalogImagePricingFor,
  catalogPricingFor: mocks.catalogPricingFor,
}));

import { POST } from "./route";

describe("model discovery route", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.getSession.mockResolvedValue({
      user: { id: "admin", role: "admin" },
    });
    mocks.discoverProviderModels.mockResolvedValue({
      models: [
        { id: "runtime-model", contextWindow: 32_768 },
        { id: "catalog-model" },
        { id: "unknown-model" },
      ],
    });
    mocks.catalogContextWindowFor.mockImplementation(
      (_providerId: string, model: string) =>
        model === "runtime-model"
          ? 65_536
          : model === "catalog-model"
            ? 128_000
            : undefined,
    );
    mocks.catalogCapabilitiesFor.mockImplementation(
      (_providerId: string, model: string) =>
        model === "runtime-model"
          ? { toolCalling: true, inputModalities: ["text", "image"] }
          : model === "catalog-model"
            ? { reasoning: true }
            : undefined,
    );
    mocks.catalogPricingFor.mockImplementation(
      (_providerId: string, model: string) =>
        model === "catalog-model"
          ? {
              input: 2,
              output: 8,
              cacheRead: 0.2,
              cacheWrite: 2.5,
              tiered: true,
            }
          : undefined,
    );
  });

  it("offers image rates when discovering image models", async () => {
    mocks.catalogImagePricingFor.mockReturnValue({
      input: 5,
      output: 30,
      cacheRead: 0,
      cacheWrite: 0,
      tiered: false,
    });
    const res = await POST(
      new Request("http://server.test/api/models", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          providerId: "openrouter",
          apiFormat: "auto",
          baseUrl: "https://openrouter.ai/api/v1",
          apiKey: "router-key",
          modelType: "image",
        }),
      }),
    );

    expect(res.status).toBe(200);
    const { models } = (await res.json()) as {
      models: { catalogPricing?: { output: number } }[];
    };
    expect(models[0]?.catalogPricing?.output).toBe(30);
    expect(mocks.catalogPricingFor).not.toHaveBeenCalled();
  });

  it("forwards the model type to discovery without storing it on the connection", async () => {
    const discover = (body: Record<string, unknown>) =>
      POST(
        new Request("http://server.test/api/models", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }),
      );
    const connection = {
      providerId: "openrouter",
      apiFormat: "auto",
      baseUrl: "https://openrouter.ai/api/v1",
      apiKey: "router-key",
    };
    expect((await discover({ ...connection, modelType: "image" })).status).toBe(
      200,
    );
    expect(mocks.discoverProviderModels).toHaveBeenLastCalledWith(
      { ...connection, apiKey: "router-key" },
      { modelType: "image" },
    );
    expect((await discover(connection)).status).toBe(200);
    expect(mocks.discoverProviderModels).toHaveBeenLastCalledWith(
      { ...connection, apiKey: "router-key" },
      { modelType: undefined },
    );
    expect((await discover({ ...connection, modelType: "video" })).status).toBe(
      400,
    );
  });

  it("returns runtime limits separately from exact catalog fallbacks", async () => {
    const response = await POST(
      new Request("http://server.test/api/models", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          providerId: "openai",
          apiFormat: "auto",
          baseUrl: "https://api.openai.test/v1",
          apiKey: "secret",
        }),
      }),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      models: [
        {
          id: "runtime-model",
          contextWindow: 32_768,
          catalogCapabilities: {
            toolCalling: true,
            inputModalities: ["text", "image"],
          },
          catalogContextWindow: 65_536,
        },
        {
          id: "catalog-model",
          catalogContextWindow: 128_000,
          catalogCapabilities: { reasoning: true },
          catalogPricing: {
            input: 2,
            output: 8,
            cacheRead: 0.2,
            cacheWrite: 2.5,
            tiered: true,
          },
        },
        { id: "unknown-model" },
      ],
    });
  });

  it("returns the endpoint the models were found at when it was corrected", async () => {
    mocks.discoverProviderModels.mockResolvedValue({
      models: [{ id: "unknown-model" }],
      baseUrl: "http://192.168.1.5:8080/v1",
    });
    const response = await POST(
      new Request("http://server.test/api/models", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          providerId: "custom",
          apiFormat: "openai-chat",
          baseUrl: "http://192.168.1.5:8080",
        }),
      }),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      models: [{ id: "unknown-model" }],
      baseUrl: "http://192.168.1.5:8080/v1",
    });
  });
});
