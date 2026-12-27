import { generateText } from "ai";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { PROVIDER_IDS } from "@/lib/providers/catalog";
import { ProviderConfigurationError } from "@/lib/providers/server/errors";
import {
  createConfiguredLanguageModel,
  discoverProviderModels,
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

  it.each([
    {
      name: "the model's own limit when the SDK does not know the model",
      config: { model: "claude-haiku-5-5", maxOutputTokens: 128_000 },
      expected: 128_000,
    },
    {
      name: "a configured max_tokens over the model's limit",
      config: {
        model: "claude-haiku-5-5",
        maxOutputTokens: 128_000,
        providerOptions: { max_tokens: 32_000 },
      },
      expected: 32_000,
    },
    {
      name: "the limit as the whole reply when thinking has a fixed budget",
      config: {
        model: "claude-3-7-sonnet-latest",
        maxOutputTokens: 64_000,
        providerOptions: {
          thinking: { type: "enabled", budgetTokens: 10_000 },
        },
      },
      expected: 64_000,
    },
    {
      name: "a caller's limit over both",
      config: {
        model: "claude-haiku-5-5",
        maxOutputTokens: 128_000,
        providerOptions: { max_tokens: 32_000 },
      },
      callLimit: 64,
      expected: 64,
    },
    {
      name: "a configured max_tokens on a custom Messages endpoint",
      config: {
        providerId: "custom" as const,
        apiFormat: "anthropic-messages" as const,
        model: "other-model",
        providerOptions: { max_tokens: 20_000 },
      },
      expected: 20_000,
    },
  ])("sends $name as the Messages output limit", async (testCase) => {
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
      providerId: "anthropic",
      ...testCase.config,
    });

    await expect(
      generateText({
        model: configured.model,
        prompt: "Hello",
        providerOptions: configured.providerOptions,
        maxOutputTokens: testCase.callLimit,
        maxRetries: 0,
      }),
    ).rejects.toThrow();

    expect(requestBody?.max_tokens).toBe(testCase.expected);
  });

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

  it("sends Synthetic chats with its key and configured thinking request", async () => {
    const requests: { url: string; auth: string | null; body: Record<string, unknown> }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        requests.push({
          url: String(input),
          auth: new Headers(init?.headers).get("authorization"),
          body: JSON.parse(String(init?.body)) as Record<string, unknown>,
        });
        return Response.json(
          { error: { message: "intentional test response" } },
          { status: 400 },
        );
      }),
    );
    for (const [reasoningLevel, reasoningRequest] of [
      ["high", { reasoning_effort: "high" }],
      ["default", undefined],
    ] as const) {
      const configured = createConfiguredLanguageModel({
        ...baseConfig,
        providerId: "synthetic",
        baseUrl: "https://api.synthetic.new/openai/v1",
        apiKey: "synthetic-key",
        model: "hf:zai-org/GLM-5.3",
        reasoningLevel,
        reasoningRequest,
      });
      expect(configured.providerOptionsKey).toBe("synthetic");
      expect(configured.promptCacheStrategy).toBeUndefined();
      await expect(
        generateText({ model: configured.model, prompt: "Hello" }),
      ).rejects.toThrow("intentional test response");
    }

    expect(requests.map(({ url, auth }) => [url, auth])).toEqual([
      ["https://api.synthetic.new/openai/v1/chat/completions", "Bearer synthetic-key"],
      ["https://api.synthetic.new/openai/v1/chat/completions", "Bearer synthetic-key"],
    ]);
    expect(requests[0]?.body).toMatchObject({
      model: "hf:zai-org/GLM-5.3",
      reasoning_effort: "high",
    });
    expect(requests[0]?.body).not.toHaveProperty("chat_template_kwargs");
    expect(requests[1]?.body).not.toHaveProperty("reasoning_effort");
  });

  it("lists Synthetic models with their context window and modalities", async () => {
    const fetchMock = vi.fn<typeof fetch>(() =>
      Promise.resolve(
        Response.json({
          data: [
            {
              id: "hf:zai-org/GLM-5.3",
              context_length: 524288,
              input_modalities: ["text", "image"],
              output_modalities: ["text"],
            },
          ],
        }),
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const models = await getProviderAdapter("synthetic").listModels({
      providerId: "synthetic",
      apiFormat: "auto",
      baseUrl: "https://api.synthetic.new/openai/v1",
      apiKey: "synthetic-key",
    });

    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "https://api.synthetic.new/openai/v1/models",
    );
    expect(models).toEqual([
      expect.objectContaining({
        id: "hf:zai-org/GLM-5.3",
        contextWindow: 524288,
        capabilities: expect.objectContaining({
          inputModalities: ["text", "image"],
          outputModalities: ["text"],
        }),
      }),
    ]);
  });

  it("sends TrustedRouter's reasoning effort for detected levels", async () => {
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
    const send = async (
      level: "high" | "off" | "on" | "default",
      reasoningRequest?: { reasoning_effort: string },
    ) => {
      const configured = createConfiguredLanguageModel({
        ...baseConfig,
        providerId: "trustedrouter",
        baseUrl: "https://api.trustedrouter.com/v1",
        model: "vendor/model",
        reasoningLevel: level,
        reasoningRequest,
      });
      expect(configured.providerOptionsKey).toBe("trustedrouter");
      await expect(
        generateText({ model: configured.model, prompt: "Hello" }),
      ).rejects.toThrow("intentional test response");
    };
    await send("high");
    await send("off");
    await send("high", { reasoning_effort: "max" });
    await send("on");
    await send("default");

    expect(bodies.map((body) => body.reasoning_effort)).toEqual([
      "high",
      "none",
      "max",
      undefined,
      undefined,
    ]);
    for (const body of bodies) {
      expect(body).not.toHaveProperty("reasoning");
      expect(body).not.toHaveProperty("chat_template_kwargs");
    }
  });

  it("lists TrustedRouter's chat models with their capabilities", async () => {
    const fetchMock = vi.fn<typeof fetch>(() =>
      Promise.resolve(
        Response.json({
          data: [
            {
              id: "vendor/chat",
              context_length: 400000,
              architecture: {
                input_modalities: ["text", "image"],
                output_modalities: ["text"],
              },
              supported_parameters: ["tools", "reasoning"],
              reasoning: {
                mandatory: false,
                default_enabled: true,
                supported_efforts: ["high", "low", "none"],
                default_effort: "low",
              },
            },
            {
              id: "vendor/video",
              architecture: {
                input_modalities: ["text"],
                output_modalities: ["video"],
              },
            },
            { id: "vendor/unlabelled" },
          ],
        }),
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const models = await getProviderAdapter("trustedrouter").listModels({
      providerId: "trustedrouter",
      apiFormat: "auto",
      baseUrl: "https://api.trustedrouter.com/v1",
      apiKey: "router-key",
    });

    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "https://api.trustedrouter.com/v1/models",
    );
    expect(models.map(({ id }) => id)).toEqual([
      "vendor/chat",
      "vendor/unlabelled",
    ]);
    expect(models[0]).toMatchObject({
      contextWindow: 400000,
      capabilities: {
        inputModalities: ["text", "image"],
        toolCalling: true,
        reasoningControls: {
          toggle: true,
          defaultLevel: "low",
          efforts: ["low", "high"],
        },
      },
    });
  });

  it("sends Ollama Cloud chats with its key and configured thinking request", async () => {
    const requests: { url: string; auth: string | null; body: Record<string, unknown> }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        requests.push({
          url: String(input),
          auth: new Headers(init?.headers).get("authorization"),
          body: JSON.parse(String(init?.body)) as Record<string, unknown>,
        });
        return Response.json(
          { error: { message: "intentional test response" } },
          { status: 400 },
        );
      }),
    );
    for (const [reasoningLevel, reasoningRequest] of [
      ["off", { reasoning_effort: "none" }],
      ["default", undefined],
    ] as const) {
      const configured = createConfiguredLanguageModel({
        ...baseConfig,
        providerId: "ollamacloud",
        baseUrl: "https://ollama.com/v1",
        apiKey: "ollama-key",
        model: "gpt-oss:120b",
        reasoningLevel,
        reasoningRequest,
      });
      expect(configured.providerOptionsKey).toBe("ollamacloud");
      expect(configured.promptCacheStrategy).toBeUndefined();
      await expect(
        generateText({ model: configured.model, prompt: "Hello" }),
      ).rejects.toThrow("intentional test response");
    }

    expect(requests.map(({ url, auth }) => [url, auth])).toEqual([
      ["https://ollama.com/v1/chat/completions", "Bearer ollama-key"],
      ["https://ollama.com/v1/chat/completions", "Bearer ollama-key"],
    ]);
    expect(requests[0]?.body).toMatchObject({
      model: "gpt-oss:120b",
      reasoning_effort: "none",
    });
    expect(requests[0]?.body).not.toHaveProperty("chat_template_kwargs");
    expect(requests[1]?.body).not.toHaveProperty("reasoning_effort");
  });

  it("lists Ollama Cloud models with its key", async () => {
    const fetchMock = vi.fn<typeof fetch>(() =>
      Promise.resolve(
        Response.json({
          object: "list",
          data: [{ id: "gpt-oss:120b", object: "model", owned_by: "ollama" }],
        }),
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const models = await getProviderAdapter("ollamacloud").listModels({
      providerId: "ollamacloud",
      apiFormat: "auto",
      baseUrl: "https://ollama.com/v1",
      apiKey: "ollama-key",
    });

    expect(fetchMock.mock.calls[0]?.[0]).toBe("https://ollama.com/v1/models");
    expect(
      new Headers(fetchMock.mock.calls[0]?.[1]?.headers).get("authorization"),
    ).toBe("Bearer ollama-key");
    expect(models).toEqual([expect.objectContaining({ id: "gpt-oss:120b" })]);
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
    expect(() =>
      validateProviderConnection({
        ...baseConfig,
        providerId: "synthetic",
        apiKey: "",
      }),
    ).toThrow("Synthetic requires an API key");
    expect(() =>
      validateProviderConnection({
        ...baseConfig,
        providerId: "ollamacloud",
        apiKey: "",
      }),
    ).toThrow("Ollama Cloud requires an API key");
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

describe("model discovery", () => {
  const typed = {
    providerId: "custom" as const,
    apiFormat: "openai-chat" as const,
    baseUrl: "http://192.168.1.5:8080",
    apiKey: null,
  };
  const modelList = () => Response.json({ data: [{ id: "local-model" }] });

  /** A model server that answers `GET` on the listed paths and 404s elsewhere. */
  function stubServer(routes: Record<string, () => Response>) {
    const fetchMock = vi.fn<typeof fetch>((input) => {
      const { pathname } = new URL(String(input));
      const route = routes[pathname];
      return Promise.resolve(
        route ? route() : new Response("404 page not found", { status: 404 }),
      );
    });
    vi.stubGlobal("fetch", fetchMock);
    return () => fetchMock.mock.calls.map(([url]) => String(url));
  }

  it.each(["openai-chat", "openai-responses", "anthropic-messages"] as const)(
    "uses /v1 for a bare %s endpoint whose server lists models at both paths",
    async (apiFormat) => {
      const requests = stubServer({ "/models": modelList, "/v1/models": modelList });
      await expect(
        discoverProviderModels({ ...typed, apiFormat }),
      ).resolves.toEqual({
        models: [{ id: "local-model" }],
        baseUrl: "http://192.168.1.5:8080/v1",
      });
      expect(requests().map((url) => new URL(url).pathname)).toEqual([
        "/v1/models",
      ]);
    },
  );

  it("uses /v1 for a local runtime that answers nowhere else", async () => {
    stubServer({ "/v1/models": modelList });
    await expect(
      discoverProviderModels({
        ...typed,
        providerId: "vllm",
        apiFormat: "auto",
        baseUrl: "http://192.168.1.5:8000/",
      }),
    ).resolves.toEqual({
      models: [{ id: "local-model" }],
      baseUrl: "http://192.168.1.5:8000/v1",
    });
  });

  it.each([
    ["nothing", undefined],
    ["a page", () => new Response("<!doctype html>")],
    ["no models", () => Response.json({ error: "Unexpected endpoint" })],
  ])("keeps the endpoint as entered when /v1 answers with %s", async (_, v1) => {
    const requests = stubServer({
      "/models": modelList,
      ...(v1 ? { "/v1/models": v1 } : {}),
    });
    await expect(discoverProviderModels(typed)).resolves.toEqual({
      models: [{ id: "local-model" }],
    });
    expect(requests()).toEqual([
      "http://192.168.1.5:8080/v1/models",
      "http://192.168.1.5:8080/models",
    ]);
  });

  it.each([
    { ...typed, baseUrl: "http://192.168.1.5:8080/v1" },
    { ...typed, baseUrl: "https://gateway.example.test/v1beta/openai" },
    { ...typed, baseUrl: "http://192.168.1.5:3000/api" },
    { ...typed, baseUrl: "http://192.168.1.5:8080/?tenant=a" },
    {
      providerId: "deepseek" as const,
      apiFormat: "auto" as const,
      baseUrl: "https://api.deepseek.com",
      apiKey: "secret",
    },
  ])("asks $providerId at $baseUrl only where it was pointed", async (connection) => {
    const fetchMock = vi.fn<typeof fetch>(() => Promise.resolve(modelList()));
    vi.stubGlobal("fetch", fetchMock);
    await expect(discoverProviderModels(connection)).resolves.toEqual({
      models: [{ id: "local-model" }],
    });
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
      expect.stringContaining(
        `${new URL(connection.baseUrl).pathname.replace(/\/$/, "")}/models`,
      ),
    ]);
  });

  it("reports an unreachable server once", async () => {
    const fetchMock = vi.fn<typeof fetch>(() =>
      Promise.reject(new TypeError("fetch failed")),
    );
    vi.stubGlobal("fetch", fetchMock);
    await expect(discoverProviderModels(typed)).rejects.toThrow("fetch failed");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("reports the entered endpoint's error when neither path lists models", async () => {
    stubServer({});
    await expect(discoverProviderModels(typed)).rejects.toThrow(
      "Upstream 404",
    );
  });
});
