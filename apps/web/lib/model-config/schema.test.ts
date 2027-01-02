import { describe, expect, it } from "vitest";
import {
  modelSupportsChatReasoningLevel,
  modelSupportsToolCalling,
  type ModelCapabilities,
} from "@overtchat/shared";

import { ModelConfigSchema, ProviderConnectionSchema } from "./schema";

describe("provider configuration", () => {
  it("accepts automatic routing for a registered provider", () => {
    expect(
      ProviderConnectionSchema.safeParse({
        providerId: "bedrock",
        apiFormat: "auto",
        baseUrl: "https://bedrock-mantle.us-east-1.api.aws/v1/",
        apiKey: "secret",
      }),
    ).toMatchObject({
      success: true,
      data: {
        baseUrl: "https://bedrock-mantle.us-east-1.api.aws/v1",
      },
    });
  });

  it.each([
    ["vllm", "http://localhost:8000/v1"],
    ["llamacpp", "http://localhost:8080/v1"],
    ["sglang", "http://localhost:30000/v1"],
  ] as const)(
    "accepts the %s preset without an API key",
    (providerId, baseUrl) => {
      expect(
        ProviderConnectionSchema.safeParse({
          providerId,
          apiFormat: "auto",
          baseUrl,
          apiKey: "",
        }),
      ).toMatchObject({ success: true });
    },
  );

  it("requires custom endpoints to declare an API format", () => {
    const result = ProviderConnectionSchema.safeParse({
      providerId: "custom",
      apiFormat: "auto",
      baseUrl: "http://localhost:11434/v1",
      apiKey: "",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.message).toContain("explicit API format");
    }
  });

  it("accepts the DeepSeek preset with automatic routing and credentials", () => {
    expect(
      ProviderConnectionSchema.safeParse({
        providerId: "deepseek",
        apiFormat: "auto",
        baseUrl: "https://api.deepseek.com",
        apiKey: "secret",
      }),
    ).toMatchObject({ success: true });

    expect(
      ProviderConnectionSchema.safeParse({
        providerId: "deepseek",
        apiFormat: "auto",
        baseUrl: "https://api.deepseek.com",
        apiKey: "",
      }).success,
    ).toBe(false);
  });

  it("lets Synthetic models carry configured thinking levels", () => {
    const config = {
      label: "GLM",
      providerId: "synthetic",
      apiFormat: "auto",
      baseUrl: "https://api.synthetic.new/openai/v1",
      apiKey: "secret",
      model: "hf:zai-org/GLM-5.3",
      reasoningOverride: {
        defaultLevel: "high",
        requests: {
          low: { reasoning_effort: "low" },
          high: { reasoning_effort: "high" },
        },
      },
    };

    expect(ModelConfigSchema.safeParse(config).success).toBe(true);
    expect(
      ModelConfigSchema.safeParse({
        ...config,
        providerId: "openai",
        baseUrl: "https://api.openai.com/v1",
      }).success,
    ).toBe(false);
  });

  it("lets Ollama Cloud models carry configured thinking levels and needs a key", () => {
    const config = {
      label: "gpt-oss",
      providerId: "ollamacloud",
      apiFormat: "auto",
      baseUrl: "https://ollama.com/v1",
      apiKey: "secret",
      model: "gpt-oss:120b",
      reasoningOverride: {
        defaultLevel: "medium",
        requests: {
          low: { reasoning_effort: "low" },
          medium: { reasoning_effort: "medium" },
          high: { reasoning_effort: "high" },
        },
      },
    };

    expect(ModelConfigSchema.safeParse(config).success).toBe(true);
    expect(
      ModelConfigSchema.safeParse({ ...config, apiKey: "" }).success,
    ).toBe(false);
    expect(
      ModelConfigSchema.safeParse({
        ...config,
        providerId: "openai",
        baseUrl: "https://api.openai.com/v1",
      }).success,
    ).toBe(false);
  });

  it("lets MartLLM models carry configured thinking levels and needs a key", () => {
    const config = {
      label: "DeepSeek V4.1 Flash",
      providerId: "martllm",
      apiFormat: "auto",
      baseUrl: "https://api.martllm.com/v1",
      apiKey: "secret",
      model: "deepseek/deepseek-v4.1-flash",
      reasoningOverride: {
        defaultLevel: "high",
        requests: {
          low: { reasoning_effort: "low" },
          high: { reasoning_effort: "high" },
        },
      },
    };

    expect(ModelConfigSchema.safeParse(config).success).toBe(true);
    expect(
      ModelConfigSchema.safeParse({ ...config, apiKey: "" }).success,
    ).toBe(false);
  });

  it("rejects protocol overrides for providers that own their routing", () => {
    const result = ProviderConnectionSchema.safeParse({
      providerId: "openai",
      apiFormat: "openai-chat",
      baseUrl: "https://api.openai.com/v1",
      apiKey: "secret",
    });
    expect(result.success).toBe(false);
  });

  it("rejects endpoints that are not absolute HTTP URLs", () => {
    const result = ProviderConnectionSchema.safeParse({
      providerId: "custom",
      apiFormat: "openai-chat",
      baseUrl: "localhost:11434/v1",
      apiKey: "",
    });

    expect(result.success).toBe(false);
  });

  it("normalizes the complete model configuration", () => {
    const result = ModelConfigSchema.parse({
      label: "  Local model  ",
      providerId: "custom",
      apiFormat: "openai-chat",
      baseUrl: "http://localhost:8000/v1///",
      apiKey: "",
      model: "  qwen  ",
      systemPrompt: "  Be concise.  ",
      providerOptions: undefined,
    });
    expect(result).toMatchObject({
      label: "Local model",
      baseUrl: "http://localhost:8000/v1",
      model: "qwen",
      pricing: null,
      contextWindow: null,
      discoveredContextWindow: null,
      discoveredCapabilities: null,
      systemPrompt: "Be concise.",
      providerOptions: null,
      toolCallingEnabled: true,
      enabled: true,
    });
  });

  it("accepts complete nonnegative pricing overrides", () => {
    const base = {
      label: "Local model",
      providerId: "custom",
      apiFormat: "openai-chat",
      baseUrl: "http://localhost:8000/v1",
      apiKey: "",
      model: "local-model",
    };
    const pricing = {
      input: 2,
      output: 8,
      cacheRead: 0,
      cacheWrite: 2.5,
    };

    expect(ModelConfigSchema.parse({ ...base, pricing }).pricing).toEqual(
      pricing,
    );
    expect(
      ModelConfigSchema.safeParse({
        ...base,
        pricing: { ...pricing, output: -1 },
      }).success,
    ).toBe(false);
    expect(
      ModelConfigSchema.safeParse({
        ...base,
        pricing: { input: 2, output: 8 },
      }).success,
    ).toBe(false);
    expect(
      ModelConfigSchema.safeParse({
        ...base,
        pricing: { ...pricing, cacheRead: Number.POSITIVE_INFINITY },
      }).success,
    ).toBe(false);
  });

  it("validates reported model capabilities without treating omissions as false", () => {
    const result = ModelConfigSchema.parse({
      label: "Local model",
      providerId: "custom",
      apiFormat: "openai-chat",
      baseUrl: "http://localhost:8000/v1",
      apiKey: "",
      model: "local-model",
      discoveredCapabilities: {
        maxOutputTokens: 8192,
        inputModalities: ["text", "image"],
        toolCalling: false,
        reasoningControls: {
          toggle: true,
          defaultLevel: "xhigh",
          efforts: ["low", "medium", "xhigh"],
        },
      },
    });

    expect(result.discoveredCapabilities).toEqual({
      maxOutputTokens: 8192,
      inputModalities: ["text", "image"],
      toolCalling: false,
      reasoningControls: {
        toggle: true,
        defaultLevel: "xhigh",
        efforts: ["low", "medium", "xhigh"],
      },
    });
    expect(
      ModelConfigSchema.safeParse({
        ...result,
        discoveredCapabilities: { maxOutputTokens: -1 },
      }).success,
    ).toBe(false);
    expect(
      ModelConfigSchema.safeParse({
        ...result,
        discoveredCapabilities: {
          reasoningControls: {
            toggle: true,
            defaultLevel: "on",
            efforts: ["ultra"],
          },
        },
      }).success,
    ).toBe(false);
  });

  it("accepts only positive integer override and discovered limits", () => {
    const base = {
      label: "Local model",
      providerId: "custom",
      apiFormat: "openai-chat",
      baseUrl: "http://localhost:8000/v1",
      apiKey: "",
      model: "local-model",
    };

    expect(
      ModelConfigSchema.parse({ ...base, contextWindow: 32_768 }).contextWindow,
    ).toBe(32_768);
    expect(
      ModelConfigSchema.safeParse({ ...base, contextWindow: 0 }).success,
    ).toBe(false);
    expect(
      ModelConfigSchema.safeParse({ ...base, contextWindow: 32_768.5 }).success,
    ).toBe(false);
    expect(
      ModelConfigSchema.parse({
        ...base,
        discoveredContextWindow: 131_072,
      }).discoveredContextWindow,
    ).toBe(131_072);
    expect(
      ModelConfigSchema.safeParse({
        ...base,
        discoveredContextWindow: -1,
      }).success,
    ).toBe(false);
  });

  it("preserves an explicit tool-calling capability override", () => {
    const result = ModelConfigSchema.parse({
      label: "Text only",
      providerId: "custom",
      apiFormat: "openai-chat",
      baseUrl: "http://localhost:8000/v1",
      apiKey: "",
      model: "text-only",
      toolCallingEnabled: false,
    });

    expect(result.toolCallingEnabled).toBe(false);
  });

  it("treats disabled models as tool-incompatible without breaking old DTOs", () => {
    expect(modelSupportsToolCalling({ toolCallingEnabled: false })).toBe(false);
    expect(modelSupportsToolCalling({})).toBe(true);
    expect(modelSupportsToolCalling(null)).toBe(false);
  });

  it("accepts only reasoning levels discovered for a model", () => {
    const capabilities: ModelCapabilities = {
      reasoningControls: {
        toggle: true,
        defaultLevel: "xhigh",
        efforts: ["low", "xhigh"],
      },
    };
    expect(modelSupportsChatReasoningLevel(capabilities, "default")).toBe(true);
    expect(modelSupportsChatReasoningLevel(capabilities, "on")).toBe(true);
    expect(modelSupportsChatReasoningLevel(capabilities, "off")).toBe(true);
    expect(modelSupportsChatReasoningLevel(capabilities, "xhigh")).toBe(true);
    expect(modelSupportsChatReasoningLevel(capabilities, "medium")).toBe(false);
  });
});

describe("image model configuration", () => {
  const image = {
    label: "Pictures",
    modelType: "image",
    providerId: "openai",
    apiFormat: "auto",
    baseUrl: "https://api.openai.com/v1",
    apiKey: "key",
    model: "gpt-image-1",
  };
  it("accepts both image providers and strips chat-only settings", () => {
    expect(
      ModelConfigSchema.parse({
        ...image,
        systemPrompt: "Chat",
        contextWindow: 1000,
        toolCallingEnabled: true,
      }),
    ).toMatchObject({
      modelType: "image",
      systemPrompt: null,
      contextWindow: null,
      toolCallingEnabled: false,
    });
    expect(
      ModelConfigSchema.parse({
        ...image,
        providerId: "google",
        model: "gemini-3.1-flash-image",
      }).providerId,
    ).toBe("google");
    expect(
      ModelConfigSchema.parse({ ...image, modelType: undefined }).modelType,
    ).toBe("chat");
  });
  it("needs no rates for OpenRouter, which reports each image's charge", () => {
    expect(
      ModelConfigSchema.parse({
        ...image,
        providerId: "openrouter",
        baseUrl: "https://openrouter.ai/api/v1",
        model: "qwen/qwen-image-2.1-turbo",
        pricing: { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 },
      }),
    ).toMatchObject({
      modelType: "image",
      providerId: "openrouter",
      apiFormat: "auto",
      pricing: null,
      providerOptions: null,
    });
  });
  it.each([
    { providerId: "anthropic" },
    { model: "" },
    { baseUrl: "invalid" },
    { baseUrl: "https://user:secret@example.com/v1" },
    { baseUrl: "https://example.com/v1?api_key=secret" },
  ])("rejects unsupported or malformed image configuration %j", (patch) => {
    expect(ModelConfigSchema.safeParse({ ...image, ...patch }).success).toBe(
      false,
    );
  });
  it.each(["openai", "google"])(
    "keeps %s image token rates without cache rates",
    (providerId) => {
      expect(
        ModelConfigSchema.parse({
          ...image,
          providerId,
          pricing: { input: 1.5, output: 30, cacheRead: 0.15, cacheWrite: 2 },
        }).pricing,
      ).toEqual({ input: 1.5, output: 30, cacheRead: 0, cacheWrite: 0 });
    },
  );
  it.each(["openai", "google"])(
    "lets the admin assign any model ID to %s image generation",
    (providerId) => {
      for (const model of ["studio-art", "gemini-2.5-flash", "gpt-4o"]) {
        expect(
          ModelConfigSchema.parse({ ...image, providerId, model }),
        ).toMatchObject({ modelType: "image", providerId, model });
      }
    },
  );
});

describe("custom image configuration", () => {
  const custom = {
    modelType: "image",
    label: "Local images",
    providerId: "custom",
    apiFormat: "openai-images",
    baseUrl: "http://192.168.0.30:8731/v1/",
    model: "flux2-klein-4b",
  };
  it("accepts keyless endpoints and normalizes generation-only defaults", () => {
    expect(ModelConfigSchema.parse(custom)).toMatchObject({
      apiKey: null,
      baseUrl: "http://192.168.0.30:8731/v1",
      providerOptions: {
        size: "auto",
        responseFormat: "b64_json",
        supportsEditing: false,
        extraBody: {},
      },
    });
  });
  it("keeps token rates without cache rates for backends that report usage", () => {
    expect(
      ModelConfigSchema.parse({
        ...custom,
        pricing: { input: 1, output: 2, cacheRead: 0.5, cacheWrite: 3 },
      }).pricing,
    ).toEqual({ input: 1, output: 2, cacheRead: 0, cacheWrite: 0 });
    expect(ModelConfigSchema.parse(custom).pricing).toBeNull();
  });
  it("preserves backend settings through save and re-save", () => {
    const parsed = ModelConfigSchema.parse({
      ...custom,
      providerOptions: {
        size: "512x512",
        editSize: "256x256",
        responseFormat: "url",
        supportsEditing: true,
        extraBody: { seed: 7, quality: "standard", nested: { scales: [1, 2] } },
      },
    });
    expect(ModelConfigSchema.parse(parsed)).toEqual(parsed);
    expect(parsed.providerOptions).toMatchObject({
      size: "512x512",
      editSize: "256x256",
      extraBody: { seed: 7 },
    });
  });
  it.each([
    { apiFormat: "openai-chat" },
    { apiFormat: "anthropic-messages" },
    { modelType: "chat" },
    { providerOptions: { responseFormat: "base64" } },
    { providerOptions: { editSize: "" } },
    { providerOptions: { editSize: "   " } },
    { providerOptions: { editSize: "x".repeat(65) } },
    { providerOptions: { editSize: 512 } },
    { providerOptions: { extraBody: [] } },
    { providerOptions: { extraBody: { seed: "x".repeat(17000) } } },
    ...[
      "model",
      "prompt",
      "n",
      "size",
      "response_format",
      "image",
      "mask",
      "stream",
    ].map((key) => ({ providerOptions: { extraBody: { [key]: "override" } } })),
  ])("rejects ambiguous or conflicting configuration %j", (patch) => {
    expect(ModelConfigSchema.safeParse({ ...custom, ...patch }).success).toBe(
      false,
    );
  });
});
