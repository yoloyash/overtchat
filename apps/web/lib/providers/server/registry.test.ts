import { generateText } from "ai";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { PROVIDER_IDS, PROVIDERS } from "@/lib/providers/catalog";
import { ProviderConfigurationError } from "@/lib/providers/server/errors";
import {
  createConfiguredLanguageModel,
  getProviderAdapter,
  validateProviderConnection,
  validateProviderModelConfig,
} from "./registry";

const baseConfig = {
  apiFormat: "auto" as const,
  baseUrl: "https://api.example.test/v1",
  apiKey: "secret",
  model: "test-model",
  providerOptions: null,
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("provider registry", () => {
  it.each(["vllm", "llamacpp"] as const)("isolates %s assistant prefill options from normal requests", (providerId) => {
    const configured = createConfiguredLanguageModel({ ...baseConfig, providerId, providerOptions: { max_tokens: 32 } });
    expect(configured.providerOptions).toEqual({ [providerId]: { max_tokens: 32 } });
    expect(configured.assistantContinuationOptions).toEqual({ [providerId]: {
      max_tokens: 32, continue_final_message: true, add_generation_prompt: false,
    } });
  });
  it("lists OpenRouter image models apart from its chat models", async () => {
    const fetchMock = vi.fn<typeof fetch>(() =>
      Promise.resolve(Response.json({ data: [{ id: "a-model" }] })),
    );
    vi.stubGlobal("fetch", fetchMock);
    const connection = {
      providerId: "openrouter" as const,
      apiFormat: "auto" as const,
      baseUrl: "https://openrouter.ai/api/v1",
      apiKey: "router-key",
    };
    const adapter = getProviderAdapter("openrouter");
    await adapter.listModels(connection, { modelType: "image" });
    await adapter.listModels(connection, { modelType: "chat" });
    await adapter.listModels(connection);
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "https://openrouter.ai/api/v1/images/models",
      "https://openrouter.ai/api/v1/models",
      "https://openrouter.ai/api/v1/models",
    ]);
  });
  it("maps every catalog provider to its matching adapter", () => {
    for (const providerId of PROVIDER_IDS) {
      expect(getProviderAdapter(providerId).id).toBe(providerId);
    }
  });

  it("mounts provider options under the transport SDK identity", () => {
    const configured = createConfiguredLanguageModel({
      ...baseConfig,
      providerId: "bedrock",
      model: "openai.gpt-5.6-terra",
      providerOptions: { reasoningEffort: "high" },
    });

    expect(configured.providerOptions).toEqual({
      openai: { forceReasoning: true, reasoningEffort: "high" },
    });
    expect(configured.providerOptionsKey).toBe("openai");
    expect(configured.promptCacheStrategy).toEqual({ kind: "openai" });
  });

  it("lets adapters declare prompt-cache behavior without chat-route inference", () => {
    expect(
      createConfiguredLanguageModel({
        ...baseConfig,
        providerId: "openai",
      }).promptCacheStrategy,
    ).toEqual({ kind: "openai" });
    expect(
      createConfiguredLanguageModel({
        ...baseConfig,
        providerId: "anthropic",
        providerOptions: {
          cacheControl: { type: "ephemeral", ttl: "1h" },
        },
      }).promptCacheStrategy,
    ).toEqual({
      kind: "anthropic",
      cacheControl: { type: "ephemeral", ttl: "1h" },
    });
    expect(
      createConfiguredLanguageModel({
        ...baseConfig,
        providerId: "bedrock",
        model: "anthropic.claude-sonnet-5",
      }).promptCacheStrategy,
    ).toEqual({
      kind: "anthropic",
      cacheControl: { type: "ephemeral" },
    });
    expect(
      createConfiguredLanguageModel({
        ...baseConfig,
        providerId: "custom",
        apiFormat: "anthropic-messages",
      }).promptCacheStrategy,
    ).toEqual({
      kind: "anthropic",
      cacheControl: { type: "ephemeral" },
    });
    expect(
      createConfiguredLanguageModel({
        ...baseConfig,
        providerId: "google",
      }).promptCacheStrategy,
    ).toBeUndefined();
    expect(
      createConfiguredLanguageModel({
        ...baseConfig,
        providerId: "custom",
        apiFormat: "openai-responses",
      }).promptCacheStrategy,
    ).toBeUndefined();
    expect(
      createConfiguredLanguageModel({
        ...baseConfig,
        providerId: "custom",
        apiFormat: "openai-chat",
      }).promptCacheStrategy,
    ).toBeUndefined();
    expect(
      createConfiguredLanguageModel({
        ...baseConfig,
        providerId: "bedrock",
        model: "qwen.qwen3-coder-next",
      }).promptCacheStrategy,
    ).toBeUndefined();
  });

  it("serializes namespaced Bedrock GPT models as reasoning models", async () => {
    let requestBody: Record<string, unknown> | undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return new Response(
          JSON.stringify({
            error: {
              message: "intentional test response",
              type: "invalid_request_error",
              param: null,
              code: null,
            },
          }),
          {
            status: 400,
            headers: { "content-type": "application/json" },
          },
        );
      }),
    );
    const configured = createConfiguredLanguageModel({
      ...baseConfig,
      providerId: "bedrock",
      model: "openai.gpt-5.6-terra",
      providerOptions: { reasoningEffort: "high" },
    });

    await expect(
      generateText({
        model: configured.model,
        system: "Stable system instructions",
        prompt: "Hello",
        providerOptions: configured.providerOptions,
      }),
    ).rejects.toThrow("intentional test response");

    expect(requestBody).toMatchObject({
      reasoning: { effort: "high", summary: "detailed" },
      input: [
        expect.objectContaining({ role: "developer" }),
        expect.objectContaining({ role: "user" }),
      ],
    });
  });

  it.each([
    {
      name: "a field saved under the API's name",
      providerId: "custom" as const,
      apiFormat: "openai-chat" as const,
      providerOptions: { reasoning_effort: "off", verbosity: "low" },
      expectedBody: { reasoning_effort: "off", verbosity: "low" },
    },
    {
      name: "the SDK option over the same field under the API's name",
      providerId: "custom" as const,
      apiFormat: "openai-chat" as const,
      providerOptions: { reasoning_effort: "off", reasoningEffort: "low" },
      expectedBody: { reasoning_effort: "low" },
    },
    {
      name: "a field saved under the API's name for a local server",
      providerId: "vllm" as const,
      apiFormat: "auto" as const,
      providerOptions: { reasoning_effort: "high" },
      expectedBody: { reasoning_effort: "high" },
    },
    {
      name: "the selected thinking level over a saved field",
      providerId: "custom" as const,
      apiFormat: "openai-chat" as const,
      providerOptions: { reasoning_effort: "low" },
      reasoningLevel: "high" as const,
      expectedBody: { reasoning_effort: "high" },
    },
  ])(
    "sends $name on Chat Completions",
    async ({ name: _name, expectedBody, ...config }) => {
      void _name;
      let requestBody: Record<string, unknown> | undefined;
      vi.stubGlobal(
        "fetch",
        vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
          requestBody = JSON.parse(String(init?.body)) as Record<
            string,
            unknown
          >;
          return Response.json(
            { error: { message: "intentional test response" } },
            { status: 400 },
          );
        }),
      );
      const configured = createConfiguredLanguageModel({
        ...baseConfig,
        ...config,
      });

      await expect(
        generateText({
          model: configured.model,
          prompt: "Hello",
          providerOptions: configured.providerOptions,
        }),
      ).rejects.toThrow();

      expect(requestBody).toMatchObject(expectedBody);
    },
  );

  it.each([[75], [null], [true]])(
    "still sends the request when reasoning_effort is saved as %j",
    async (value) => {
      let requestBody: Record<string, unknown> | undefined;
      vi.stubGlobal(
        "fetch",
        vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
          requestBody = JSON.parse(String(init?.body)) as Record<
            string,
            unknown
          >;
          return Response.json(
            { error: { message: "intentional test response" } },
            { status: 400 },
          );
        }),
      );
      const configured = createConfiguredLanguageModel({
        ...baseConfig,
        providerId: "custom",
        apiFormat: "openai-chat",
        providerOptions: { reasoning_effort: value },
      });

      await expect(
        generateText({
          model: configured.model,
          prompt: "Hello",
          providerOptions: configured.providerOptions,
        }),
      ).rejects.toThrow("intentional test response");

      expect(requestBody).not.toHaveProperty("reasoning_effort");
    },
  );

  it("merges native provider defaults with saved options", () => {
    const configured = createConfiguredLanguageModel({
      ...baseConfig,
      providerId: "google",
      providerOptions: { thinkingConfig: { includeThoughts: false } },
    });

    expect(configured.providerOptions).toEqual({
      google: { thinkingConfig: { includeThoughts: false } },
    });
  });

  it("does not permit auto-detection for a custom endpoint", () => {
    expect(() =>
      createConfiguredLanguageModel({
        ...baseConfig,
        providerId: "custom",
      }),
    ).toThrow("require an explicit API format");
  });

  it("does not permit protocol overrides for a registered provider", () => {
    expect(() =>
      createConfiguredLanguageModel({
        ...baseConfig,
        providerId: "openai",
        apiFormat: "openai-chat",
      }),
    ).toThrow("manages its API format automatically");
  });

  it("rejects reasoning levels in adapters that do not consume them", () => {
    expect(() =>
      createConfiguredLanguageModel({
        ...baseConfig,
        providerId: "custom",
        apiFormat: "openai-responses",
        reasoningLevel: "low",
      }),
    ).toThrow("Custom thinking controls require the Chat Completions API");
  });

  it.each([
    {
      providerId: "openai" as const,
      model: "gpt-5.4",
      reasoningLevel: "xhigh" as const,
      providerOptions: { reasoningEffort: "low", reasoningSummary: "auto" },
      expectedBody: { reasoning: { effort: "xhigh", summary: "auto" } },
    },
    {
      providerId: "anthropic" as const,
      model: "claude-opus-4-7",
      reasoningLevel: "max" as const,
      providerOptions: {
        effort: "low",
        thinking: { type: "enabled", budgetTokens: 4096 },
      },
      expectedBody: {
        thinking: { type: "adaptive" },
        output_config: { effort: "max" },
      },
    },
    {
      providerId: "google" as const,
      model: "gemini-3.1-pro-preview",
      reasoningLevel: "high" as const,
      providerOptions: {
        thinkingConfig: { thinkingBudget: 4096, includeThoughts: false },
      },
      expectedBody: {
        generationConfig: {
          thinkingConfig: {
            thinkingLevel: "high",
            includeThoughts: false,
          },
        },
      },
    },
    {
      providerId: "deepseek" as const,
      model: "deepseek-v4-flash",
      reasoningLevel: "max" as const,
      providerOptions: { reasoningEffort: "low", custom: true },
      expectedBody: {
        reasoning_effort: "max",
        thinking: { type: "enabled" },
        custom: true,
      },
    },
  ])(
    "serializes an explicit $providerId selection over saved reasoning params",
    async ({
      providerId,
      model,
      reasoningLevel,
      providerOptions,
      expectedBody,
    }) => {
      let requestBody: Record<string, unknown> | undefined;
      vi.stubGlobal(
        "fetch",
        vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
          requestBody = JSON.parse(String(init?.body)) as Record<
            string,
            unknown
          >;
          return Response.json(
            { error: { message: "intentional test response" } },
            { status: 400 },
          );
        }),
      );
      const configured = createConfiguredLanguageModel({
        ...baseConfig,
        providerId,
        model,
        reasoningLevel,
        providerOptions,
      });

      await expect(
        generateText({
          model: configured.model,
          prompt: "Hello",
          providerOptions: configured.providerOptions,
        }),
      ).rejects.toThrow();

      expect(requestBody).toMatchObject(expectedBody);
    },
  );

  it.each(["vllm", "llamacpp", "sglang"] as const)(
    "uses the shared OpenAI-compatible transport for %s without requiring a key",
    (providerId) => {
      const configured = createConfiguredLanguageModel({
        ...baseConfig,
        providerId,
        apiKey: "",
      });

      expect(configured.providerOptionsKey).toBe(providerId);
      expect(configured.promptCacheStrategy).toBeUndefined();
      expect(() =>
        validateProviderConnection({
          ...baseConfig,
          providerId,
          apiKey: "",
        }),
      ).not.toThrow();
    },
  );

  it.each(["vllm", "llamacpp"] as const)(
    "serializes a per-chat effort for %s while preserving other params",
    async (providerId) => {
      let requestBody: Record<string, unknown> | undefined;
      vi.stubGlobal(
        "fetch",
        vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
          requestBody = JSON.parse(String(init?.body)) as Record<
            string,
            unknown
          >;
          return Response.json(
            { error: { message: "intentional test response" } },
            { status: 400 },
          );
        }),
      );
      const configured = createConfiguredLanguageModel({
        ...baseConfig,
        providerId,
        reasoningLevel: "xhigh",
        providerOptions: {
          min_p: 0.1,
          chat_template_kwargs: { custom: "value" },
        },
      });

      await expect(
        generateText({
          model: configured.model,
          prompt: "Hello",
          providerOptions: configured.providerOptions,
        }),
      ).rejects.toThrow("intentional test response");

      expect(requestBody).toMatchObject({
        min_p: 0.1,
        reasoning_effort: "xhigh",
        chat_template_kwargs: {
          custom: "value",
          enable_thinking: true,
        },
      });
    },
  );

  it("requests and preserves live activity fields from llama.cpp", async () => {
    let requestBody: Record<string, unknown> | undefined;
    const progressChunk = {
      id: "chatcmpl-test",
      choices: [
        { delta: { role: "assistant", content: null }, finish_reason: null },
      ],
      timings: {
        cache_n: 0,
        prompt_n: 7,
        prompt_ms: 167.085,
        predicted_n: 0,
        predicted_ms: 0,
      },
      prompt_progress: {
        total: 11,
        cache: 0,
        processed: 7,
        time_ms: 168,
      },
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return new Response(
          [
            `data: ${JSON.stringify(progressChunk)}`,
            'data: {"id":"chatcmpl-test","choices":[{"delta":{"content":"ok"},"finish_reason":null}]}',
            'data: {"id":"chatcmpl-test","choices":[{"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":1,"completion_tokens":1,"total_tokens":2}}',
            "data: [DONE]",
            "",
          ].join("\n\n"),
          { headers: { "content-type": "text/event-stream" } },
        );
      }),
    );
    const configured = createConfiguredLanguageModel({
      ...baseConfig,
      providerId: "llamacpp",
    });

    const result = await configured.model.doStream({
      includeRawChunks: true,
      prompt: [
        {
          role: "user",
          content: [{ type: "text", text: "Hello" }],
        },
      ],
    });
    const rawChunks: unknown[] = [];
    await result.stream.pipeTo(
      new WritableStream({
        write(part) {
          if (part.type === "raw") rawChunks.push(part.rawValue);
        },
      }),
    );

    expect(requestBody).toMatchObject({
      stream: true,
      return_progress: true,
      timings_per_token: true,
    });
    expect(rawChunks).toContainEqual(progressChunk);
  });

  it("uses the shared OpenAI-compatible transport for DeepSeek", () => {
    const configured = createConfiguredLanguageModel({
      ...baseConfig,
      providerId: "deepseek",
      baseUrl: "https://api.deepseek.com",
      model: "deepseek-v4-flash",
    });

    expect(configured.providerOptionsKey).toBe("deepseek");
    expect(configured.promptCacheStrategy).toBeUndefined();
  });

  it("sends OpenRouter's configured thinking request with saved options", async () => {
    let requestBody: Record<string, unknown> | undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return Response.json(
          { error: { message: "intentional test response" } },
          { status: 400 },
        );
      }),
    );
    const configured = createConfiguredLanguageModel({
      ...baseConfig,
      providerId: "openrouter",
      baseUrl: "https://openrouter.ai/api/v1",
      model: "vendor/model",
      providerOptions: { provider: { sort: "price" } },
      reasoningLevel: "high",
      reasoningRequest: { reasoning: { effort: "high" } },
    });

    expect(configured.providerOptionsKey).toBe("openrouter");
    expect(configured.promptCacheStrategy).toBeUndefined();
    await expect(
      generateText({
        model: configured.model,
        prompt: "Hello",
        providerOptions: configured.providerOptions,
      }),
    ).rejects.toThrow("intentional test response");

    expect(requestBody).toMatchObject({
      model: "vendor/model",
      provider: { sort: "price" },
      reasoning: { effort: "high" },
    });
  });

  it("sends OpenRouter's unified reasoning parameter for detected levels", async () => {
    const bodies: Record<string, unknown>[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        return Response.json(
          { error: { message: "intentional test response" } },
          { status: 400 },
        );
      }),
    );
    for (const reasoningLevel of ["high", "off", "default"] as const) {
      const configured = createConfiguredLanguageModel({
        ...baseConfig,
        providerId: "openrouter",
        baseUrl: "https://openrouter.ai/api/v1",
        model: "vendor/model",
        reasoningLevel,
      });
      await expect(
        generateText({ model: configured.model, prompt: "Hello" }),
      ).rejects.toThrow("intentional test response");
    }

    expect(bodies[0]).toMatchObject({ reasoning: { effort: "high" } });
    expect(bodies[1]).toMatchObject({ reasoning: { effort: "none" } });
    expect(bodies[2]).not.toHaveProperty("reasoning");
    for (const body of bodies) {
      expect(body).not.toHaveProperty("reasoning_effort");
      expect(body).not.toHaveProperty("chat_template_kwargs");
    }
  });

  it("lists Opper models with their context length and modalities", async () => {
    const fetchMock = vi.fn<typeof fetch>(() =>
      Promise.resolve(
        Response.json({
          data: [
            {
              id: "gpt-5-mini",
              context_length: 400_000,
              architecture: {
                input_modalities: ["text", "image"],
                output_modalities: ["text"],
              },
              opper: { kind: "pool", max_output_tokens: 128_000 },
            },
          ],
        }),
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      getProviderAdapter("opper").listModels({
        providerId: "opper",
        apiFormat: "auto",
        baseUrl: PROVIDERS.opper.defaultBaseUrl,
        apiKey: "opper-key",
      }),
    ).resolves.toEqual([
      {
        id: "gpt-5-mini",
        contextWindow: 400_000,
        capabilities: {
          inputModalities: ["text", "image"],
          outputModalities: ["text"],
        },
      },
    ]);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.opper.ai/v3/compat/models",
      expect.objectContaining({
        headers: { Authorization: "Bearer opper-key" },
      }),
    );
  });

  it("sends Opper's configured thinking request with saved options", async () => {
    let requestUrl: string | undefined;
    let requestBody: Record<string, unknown> | undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        requestUrl = String(input);
        requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return Response.json(
          { error: { message: "intentional test response" } },
          { status: 400 },
        );
      }),
    );
    const configured = createConfiguredLanguageModel({
      ...baseConfig,
      providerId: "opper",
      baseUrl: PROVIDERS.opper.defaultBaseUrl,
      model: "gpt-5-mini",
      providerOptions: { models: ["claude-sonnet-4-6"] },
      reasoningLevel: "high",
      reasoningRequest: { reasoning_effort: "high" },
    });

    expect(configured.providerOptionsKey).toBe("opper");
    expect(configured.promptCacheStrategy).toBeUndefined();
    await expect(
      generateText({
        model: configured.model,
        prompt: "Hello",
        providerOptions: configured.providerOptions,
      }),
    ).rejects.toThrow("intentional test response");

    expect(requestUrl).toBe("https://api.opper.ai/v3/compat/chat/completions");
    expect(requestBody).toMatchObject({
      model: "gpt-5-mini",
      models: ["claude-sonnet-4-6"],
      reasoning_effort: "high",
    });
    expect(requestBody).not.toHaveProperty("chat_template_kwargs");
  });

  it("rejects malformed endpoints and missing registered-provider credentials", () => {
    expect(() =>
      validateProviderConnection({
        ...baseConfig,
        providerId: "openai",
        baseUrl: "not a URL",
      }),
    ).toThrow("absolute HTTP or HTTPS URL");
    expect(() =>
      validateProviderConnection({
        ...baseConfig,
        providerId: "anthropic",
        apiKey: "",
      }),
    ).toThrow("requires an API key");
    expect(() =>
      validateProviderConnection({
        ...baseConfig,
        providerId: "deepseek",
        apiKey: "",
      }),
    ).toThrow("DeepSeek requires an API key");
  });

  it("runs Bedrock endpoint and model-family validation before construction", () => {
    expect(() =>
      validateProviderModelConfig({
        ...baseConfig,
        providerId: "bedrock",
        baseUrl: "https://bedrock-mantle.us-east-1.api.aws",
        model: "openai.gpt-5.6-terra",
      }),
    ).toThrow("must end with /v1");
    expect(() =>
      validateProviderModelConfig({
        ...baseConfig,
        providerId: "bedrock",
        baseUrl: "https://bedrock-mantle.us-east-1.api.aws/v1",
        model: "future.unknown-model",
      }),
    ).toThrow('Unsupported Bedrock model "future.unknown-model"');
  });

  it("fails malformed persisted provider identities with a typed error", () => {
    let error: unknown;
    try {
      validateProviderModelConfig({
        ...baseConfig,
        providerId: "corrupt-provider" as never,
      });
    } catch (caught) {
      error = caught;
    }

    expect(error).toBeInstanceOf(ProviderConfigurationError);
    expect(error).toMatchObject({
      message: 'Unsupported model provider "corrupt-provider".',
    });
  });
});
