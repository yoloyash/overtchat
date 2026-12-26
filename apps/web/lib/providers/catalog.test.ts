import { describe, expect, it } from "vitest";
import {
  API_FORMATS,
  getProvider,
  modelIconForModel,
  PROVIDER_IDS,
  PROVIDERS,
} from "./catalog";

describe("provider catalog", () => {
  it("defines complete metadata for every provider", () => {
    expect(Object.keys(PROVIDERS)).toEqual(PROVIDER_IDS);
    for (const providerId of PROVIDER_IDS) {
      expect(getProvider(providerId).id).toBe(providerId);
      expect(getProvider(providerId).label).not.toBe("");
    }
  });

  it("keeps API formats separate from provider identity", () => {
    expect(PROVIDERS.openai.defaultApiFormat).toBe("auto");
    expect(PROVIDERS.bedrock.defaultApiFormat).toBe("auto");
    expect(PROVIDERS.deepseek).toMatchObject({
      iconId: "deepseek",
      defaultApiFormat: "auto",
      defaultBaseUrl: "https://api.deepseek.com",
      modelPlaceholder: "deepseek-v4-flash",
      requiresApiKey: true,
    });
    expect(PROVIDERS.synthetic).toMatchObject({
      iconId: null,
      defaultApiFormat: "auto",
      defaultBaseUrl: "https://api.synthetic.new/openai/v1",
      requiresApiKey: true,
    });
    expect(PROVIDERS.vllm).toMatchObject({
      defaultApiFormat: "auto",
      defaultBaseUrl: "http://localhost:8000/v1",
      requiresApiKey: false,
      localRuntime: true,
    });
    expect(PROVIDERS.llamacpp).toMatchObject({
      iconId: "llamacpp",
      defaultApiFormat: "auto",
      defaultBaseUrl: "http://localhost:8080/v1",
      requiresApiKey: false,
      localRuntime: true,
    });
    expect(PROVIDERS.sglang).toMatchObject({
      iconId: "sglang",
      defaultApiFormat: "auto",
      defaultBaseUrl: "http://localhost:30000/v1",
      requiresApiKey: false,
      localRuntime: true,
    });
    expect(PROVIDERS.ollamacloud).toMatchObject({
      label: "Ollama Cloud",
      iconId: "ollama",
      defaultApiFormat: "auto",
      defaultBaseUrl: "https://ollama.com/v1",
      requiresApiKey: true,
    });
    expect(PROVIDERS.ollamacloud).not.toHaveProperty("localRuntime");
    expect(PROVIDERS.martllm).toMatchObject({
      label: "MartLLM",
      iconId: null,
      defaultApiFormat: "auto",
      defaultBaseUrl: "https://api.martllm.com/v1",
      requiresApiKey: true,
    });
    expect(PROVIDERS.martllm).not.toHaveProperty("localRuntime");
    expect(PROVIDERS.custom.defaultApiFormat).toBe("openai-chat");
    expect(API_FORMATS["anthropic-messages"].label).toBe(
      "Anthropic Messages",
    );
  });

  it.each([
    ["claude-sonnet-4-5", "claude"],
    ["gemini-2.5-flash", "gemini"],
    ["google/gemma-4-31b-it", "gemma"],
    ["deepseek-r1", "deepseek"],
    ["qwen3-coder", "qwen"],
    ["xiaomi/mimo-v2.5", "xiaomimimo"],
    ["z-ai/glm-5.2", "zai"],
    ["nvidia/nemotron-3-ultra-550b-a55b:free", "nvidia"],
    ["moonshotai/kimi-k3", "kimi"],
    ["poolside/laguna-m.1:free", "poolside"],
    ["x-ai/grok-4.5", "grok"],
    ["tencent/hy3", "hunyuan"],
    ["stepfun/step-3.7-flash", "stepfun"],
    ["cohere/north-mini-code:free", "cohere"],
    ["ibm-granite/granite-4.0-h-micro", "ibm"],
    ["amazon/nova-micro-v1", "nova"],
    ["mixtral-8x7b", "mistral"],
    ["minimax-m1", "minimax"],
    ["llama-3.3-70b", "meta"],
    ["meta/muse-spark-1.1", "meta"],
    ["sambanova/llama-3.3-70b", "meta"],
    ["gpt-4o-mini", "openai"],
    ["text-embedding-3-small", "openai"],
    ["openai/whisper-large-v3", "openai"],
    ["o3-deep-research", "openai"],
    ["google/lyria-3-pro-preview", "gemini"],
    ["deep-research-preview-04-2026", "gemini"],
    ["glm5.3-flash", "zai"],
    ["k3.1-pro-highspeed", "kimi"],
    ["step-3.7-flash:free", "stepfun"],
    ["hy4-flash", "hunyuan"],
    ["amazon/ergo-1.0", "nova"],
    ["ministral-14b-latest", "mistral"],
    ["devstral-2512", "mistral"],
    ["muse-spark-1.2-contributor", "meta"],
    ["doubao-seed-1-8-251215", "bytedance"],
    ["bytedance-seed/seed-2.0-mini", "bytedance"],
    ["perplexity/sonar-pro", "perplexity"],
    ["microsoft/phi-4", "microsoft"],
    ["inclusionAI/Ling-flash-2.0", "ling"],
    ["sakana/fugu-max", "sakana"],
    ["upstage/solar-pro4", "upstage"],
    ["liquid/lfm-2.5-24b-a2b", "liquid"],
    ["longcat-2.5-free", "longcat"],
  ] as const)("maps %s to %s", (model, iconId) => {
    expect(modelIconForModel(model)).toBe(iconId);
  });

  it.each([
    "custom-step-model",
    "renovation-model",
    "multistep-model",
    "google/text-embedding-005",
    "LLM360/K2-Think",
    "k2-think",
    "faster-whisper-large-v3",
    "kblab/kb-whisper-large",
    "darling-7b",
    "tuxedo-sonarqube",
  ])(
    "does not infer a brand from incidental text in %s",
    (model) => {
      expect(modelIconForModel(model)).toBeNull();
    },
  );
});
