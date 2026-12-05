import { beforeEach, describe, expect, it, vi } from "vitest";
import { note } from "@clack/prompts";
import {
  existingInstallationSummary,
  kokoroGpuVariant,
  promptInstallationConfig,
} from "./prompts.js";
import type { ExistingInstallation, InstallationConfig } from "./types.js";

const promptAnswers = vi.hoisted(() => new Map<string, unknown>());
const selectPrompts = vi.hoisted(
  () =>
    [] as Array<{
      message: string;
      options: Array<{ value: string; label: string; hint?: string }>;
      initialValue?: string;
    }>,
);
const confirmPrompts = vi.hoisted(
  () =>
    [] as Array<{
      message: string;
      active: string;
      inactive: string;
      initialValue: boolean;
    }>,
);

vi.mock("@clack/prompts", () => ({
  cancel: vi.fn(),
  confirm: vi.fn(
    async (prompt: { message: string; active: string; inactive: string; initialValue: boolean }) => {
      confirmPrompts.push(prompt);
      return promptAnswers.has(prompt.message)
        ? promptAnswers.get(prompt.message)
        : prompt.initialValue;
    },
  ),
  intro: vi.fn(),
  isCancel: vi.fn(() => false),
  note: vi.fn(),
  password: vi.fn(async ({ message }: { message: string }) =>
    promptAnswers.get(message),
  ),
  select: vi.fn(
    async (prompt: {
      message: string;
      options: Array<{ value: string; label: string; hint?: string }>;
      initialValue?: string;
    }) => {
      selectPrompts.push(prompt);
      return promptAnswers.get(prompt.message);
    },
  ),
  text: vi.fn(async ({ message }: { message: string }) =>
    promptAnswers.get(message),
  ),
}));

vi.mock("./process.js", () => ({
  commandExists: vi.fn(async () => false),
}));

// The wizard must not reach for the network while it is tested.
vi.mock("./identity-provider.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./identity-provider.js")>()),
  checkIssuer: vi.fn(async () => null),
}));

beforeEach(() => {
  promptAnswers.clear();
  promptAnswers.set("Where do you want to access OvertChat?", "local");
  promptAnswers.set("Customize the port or additional addresses?", false);
  selectPrompts.length = 0;
  confirmPrompts.length = 0;
});

function installation(
  overrides: Partial<ExistingInstallation> = {},
): ExistingInstallation {
  return {
    containerName: "overtchat-app",
    appVersion: "0.13.9",
    appImage: "ghcr.io/yoloyash/overtchat-app:0.13.9",
    composeProject: "overtchat",
    composeWorkingDir: "/home/yash/dev/overtchat",
    dataMountType: "volume",
    dataVolume: "overtchat_overtchat-data",
    appPort: 49317,
    bindAddress: "127.0.0.1",
    publicUrl: "https://chat.example.com",
    environment: new Map(),
    bundledServices: { search: true, tts: true, stt: true },
    sttAccelerator: "cpu",
    ...overrides,
  };
}

function setupConfig(): InstallationConfig {
  return {
    format: 1,
    appVersion: "1.2.3",
    appImage: "ghcr.io/example/overtchat:1.2.3",
    voiceVersion: "1.0.0",
    voiceImage: "ghcr.io/example/overtchat-voice:1.0.0",
    connectorVersion: "2.0.0",
    sttVersion: "3.0.0",
    sandboxVersion: "0.1.0",
    redisImage: "redis",
    searxngImage: "searxng",
    kokoroImage: "kokoro-cpu",
    kokoroGpuImage: "kokoro-gpu",
    kokoroGpuBlackwellImage: "kokoro-gpu-blackwell",
    cloudTunnelImage: "cloud-tunnel",
    cloudProxyImage: "cloud-proxy",
    appPort: 4717,
    bindAddress: "0.0.0.0",
    publicUrl: "http://localhost:4717",
    extraTrustedOrigins: [],
    connectorServerUrl: "http://127.0.0.1:4717",
    composeProject: "overtchat",
    dataMountType: "volume",
    dataVolume: "overtchat-data",
    search: { provider: "bundled", bundledInstalled: true },
    tts: {
      provider: "bundled",
      bundledInstalled: true,
      accelerator: "gpu",
      gpuUuid: "GPU-old",
      gpuVariant: "standard",
    },
    stt: {
      provider: "bundled",
      bundledInstalled: true,
      accelerator: "gpu",
      gpuUuid: "GPU-old",
    },
    voice: { installed: true },
    sandbox: { installed: false, tier: "slim" },
    agents: { installed: true },
  };
}

describe("existing installation summary", () => {
  it("makes the reused production resources and safety behavior explicit", () => {
    expect(existingInstallationSummary(installation())).toBe(
      [
        "Version: 0.13.9",
        "Address: https://chat.example.com",
        "Published port: 127.0.0.1:49317",
        "Data: Docker volume overtchat_overtchat-data",
        "Compose directory: /home/yash/dev/overtchat",
        "Bundled services: SearXNG, Kokoro (CPU), Parakeet (CPU)",
        "",
        "This storage will be reused. A verified SQLite snapshot will be created before the app is replaced or migrations run.",
      ].join("\n"),
    );
  });

  it("lists a detected code sandbox", () => {
    expect(existingInstallationSummary(installation({ sandboxTier: "full" }))).toContain(
      "Bundled services: SearXNG, Kokoro (CPU), Parakeet (CPU), Code sandbox (full)",
    );
  });

  it("describes bind mounts and unavailable metadata honestly", () => {
    const summary = existingInstallationSummary(
      installation({
        appVersion: undefined,
        composeWorkingDir: undefined,
        dataMountType: "bind",
        dataVolume: "/srv/overtchat/data",
        bundledServices: { search: false, tts: false, stt: false },
      }),
    );

    expect(summary).toContain("Version: unknown");
    expect(summary).toContain("Data: Bind mount /srv/overtchat/data");
    expect(summary).toContain("Bundled services: none detected");
  });

  it("selects the Blackwell image only for x64 compute capability 12 GPUs", () => {
    const gpu = {
      index: 0,
      uuid: "GPU-5090",
      name: "NVIDIA GeForce RTX 5090",
      memoryMiB: 32_000,
      computeCapability: 12,
    };

    expect(kokoroGpuVariant(gpu, "x64")).toBe("blackwell");
    expect(kokoroGpuVariant(gpu, "arm64")).toBe("standard");
    expect(
      kokoroGpuVariant({ ...gpu, name: "RTX 4090", computeCapability: 8.9 }, "x64"),
    ).toBe("standard");
  });
});

describe("setup provider selection", () => {
  it.each([
    { saved: undefined, answer: true, expectedDefault: true },
    { saved: false, answer: false, expectedDefault: true },
    { saved: true, answer: false, expectedDefault: false },
    { saved: true, answer: true, expectedDefault: false },
  ])("configures update notifications with saved preference $saved and answer $answer", async ({ saved, answer, expectedDefault }) => {
    promptAnswers.set("Web search", "disabled");
    promptAnswers.set("Text-to-speech", "disabled");
    promptAnswers.set("Speech-to-text", "disabled");
    promptAnswers.set("Install Agent Connections?", false);
    promptAnswers.set("Automatically check for updates?", answer);

    const selected = await promptInstallationConfig({
      ...setupConfig(),
      disableUpdateCheck: saved,
    }, []);

    expect(selected.disableUpdateCheck).toBe(!answer);
    expect(confirmPrompts.find((prompt) => prompt.message === "Automatically check for updates?")).toMatchObject({
      initialValue: expectedDefault,
      active: "Yes (recommended)",
      inactive: "No",
    });
  });

  it("selects Keenable search without requiring an API key", async () => {
    promptAnswers.set("Web search", "keenable");
    promptAnswers.set("Keenable API key (optional, leave blank for keyless)", "");
    promptAnswers.set("Text-to-speech", "disabled");
    promptAnswers.set("Speech-to-text", "disabled");
    promptAnswers.set("Install realtime voice conversations?", false);
    promptAnswers.set("Install Agent Connections?", false);

    const selected = await promptInstallationConfig(setupConfig(), []);

    expect(selected.search).toMatchObject({
      provider: "keenable",
      bundledInstalled: false,
    });
    expect(selected.search.apiKey).toBeUndefined();
  });

  it("selects SpecStream search with its API key", async () => {
    promptAnswers.set("Web search", "specstream");
    promptAnswers.set("SpecStream API key", " specstream-key ");
    promptAnswers.set("Text-to-speech", "disabled");
    promptAnswers.set("Speech-to-text", "disabled");
    promptAnswers.set("Install realtime voice conversations?", false);
    promptAnswers.set("Install Agent Connections?", false);

    const selected = await promptInstallationConfig(setupConfig(), []);

    expect(selected.search).toEqual({
      provider: "specstream",
      bundledInstalled: false,
      apiKey: "specstream-key",
    });
  });

  it("does not offer a key saved for another search provider", async () => {
    const config = setupConfig();
    config.search = {
      provider: "keenable",
      bundledInstalled: false,
      apiKey: "keen_saved",
    };
    promptAnswers.set("Web search", "brave");
    promptAnswers.set("Brave Search API key", "brave-key");
    promptAnswers.set("Text-to-speech", "disabled");
    promptAnswers.set("Speech-to-text", "disabled");
    promptAnswers.set("Install realtime voice conversations?", false);
    promptAnswers.set("Install Agent Connections?", false);

    const toBrave = await promptInstallationConfig(config, []);

    expect(toBrave.search).toMatchObject({
      provider: "brave",
      apiKey: "brave-key",
    });

    promptAnswers.set("Web search", "keenable");
    promptAnswers.set("Keenable API key (optional, leave blank for keyless)", "");

    const toKeenable = await promptInstallationConfig(toBrave, []);

    expect(toKeenable.search.provider).toBe("keenable");
    expect(toKeenable.search.apiKey).toBeUndefined();
  });

  it("keeps the saved key when the search provider is unchanged", async () => {
    const config = setupConfig();
    config.search = {
      provider: "keenable",
      bundledInstalled: false,
      apiKey: "keen_saved",
    };
    promptAnswers.set("Web search", "keenable");
    promptAnswers.set(
      "Keenable API key (optional, leave blank to keep current)",
      "",
    );
    promptAnswers.set("Text-to-speech", "disabled");
    promptAnswers.set("Speech-to-text", "disabled");
    promptAnswers.set("Install realtime voice conversations?", false);
    promptAnswers.set("Install Agent Connections?", false);

    const selected = await promptInstallationConfig(config, []);

    expect(selected.search).toMatchObject({
      provider: "keenable",
      apiKey: "keen_saved",
    });
  });

  it("removes hidden bundled speech services after external providers are selected", async () => {
    const config = setupConfig();
    promptAnswers.set("Web search", "brave");
    promptAnswers.set("Brave Search API key", "brave-key");
    promptAnswers.set("Text-to-speech", "openai-compatible");
    promptAnswers.set("TTS API base URL", "http://tts.example.com");
    promptAnswers.set("TTS API key (leave blank when not required)", "");
    promptAnswers.set("TTS model", "kokoro");
    promptAnswers.set("Default voice", "af_heart");
    promptAnswers.set("Speech-to-text", "openai-compatible");
    promptAnswers.set("STT API base URL", "http://stt.example.com");
    promptAnswers.set("STT API key (leave blank when not required)", "");
    promptAnswers.set("STT model", "parakeet");
    promptAnswers.set("Install realtime voice conversations?", true);
    promptAnswers.set("Install Agent Connections?", false);

    const selected = await promptInstallationConfig(config, []);

    expect(selected.search).toMatchObject({
      provider: "brave",
      bundledInstalled: false,
    });
    expect(selected.tts).toMatchObject({
      provider: "openai-compatible",
      bundledInstalled: false,
    });
    expect(selected.tts).not.toHaveProperty("accelerator");
    expect(selected.tts).not.toHaveProperty("gpuUuid");
    expect(selected.stt).toMatchObject({
      provider: "openai-compatible",
      bundledInstalled: false,
    });
    expect(selected.stt).not.toHaveProperty("accelerator");
    expect(selected.stt).not.toHaveProperty("gpuUuid");
    for (const message of ["Web search", "Text-to-speech", "Speech-to-text"]) {
      expect(
        selectPrompts.find((prompt) => prompt.message === message)?.options,
      ).toContainEqual({
        value: "disabled",
        label: "Set up later",
        hint: expect.any(String),
      });
    }
    for (const message of [
      "Install realtime voice conversations?",
      "Install Agent Connections?",
    ]) {
      expect(
        confirmPrompts.find((prompt) => prompt.message === message),
      ).toMatchObject({
        active: "Yes",
        inactive: "Set up later",
      });
    }
  });

  it.each([
    { saved: { installed: false, tier: "slim" as const }, answer: "full", expectedDefault: "later", expected: { installed: true, tier: "full" } },
    { saved: { installed: true, tier: "full" as const }, answer: "slim", expectedDefault: "full", expected: { installed: true, tier: "slim" } },
    { saved: { installed: true, tier: "full" as const }, answer: "later", expectedDefault: "full", expected: { installed: false, tier: "full" } },
  ])("installs code execution $answer from saved $saved.installed $saved.tier", async ({ saved, answer, expectedDefault, expected }) => {
    promptAnswers.set("Web search", "disabled");
    promptAnswers.set("Text-to-speech", "disabled");
    promptAnswers.set("Speech-to-text", "disabled");
    promptAnswers.set("Install code execution?", answer);
    promptAnswers.set("Install Agent Connections?", false);

    const selected = await promptInstallationConfig({ ...setupConfig(), sandbox: saved }, []);

    expect(selected.sandbox).toEqual(expected);
    const prompt = selectPrompts.find((entry) => entry.message === "Install code execution?");
    expect(prompt?.initialValue).toBe(expectedDefault);
    expect(prompt?.options.map((option) => [option.value, option.label])).toEqual([
      ["slim", "Standard"],
      ["full", "Full"],
      ["later", "Set up later"],
    ]);
  });

  it("sets up an identity provider against the address chosen for access", async () => {
    promptAnswers.set("Web search", "disabled");
    promptAnswers.set("Text-to-speech", "disabled");
    promptAnswers.set("Speech-to-text", "disabled");
    promptAnswers.set("Install Agent Connections?", false);
    promptAnswers.set("Sign in with an identity provider?", "configure");
    promptAnswers.set("Issuer URL", "https://id.example.com");
    promptAnswers.set("Client ID", "overtchat");
    promptAnswers.set("Client secret", "s3cret");
    promptAnswers.set("Name on the sign-in button", "Pocket ID");
    promptAnswers.set(
      "When someone signs in with Pocket ID but has no account here?",
      "refuse",
    );

    const selected = await promptInstallationConfig(setupConfig(), []);

    expect(selected.identityProvider).toEqual({
      issuerUrl: "https://id.example.com",
      clientId: "overtchat",
      clientSecret: "s3cret",
      name: "Pocket ID",
      autoCreateUsers: false,
      disablePasswordLogin: false,
    });
    expect(note).toHaveBeenCalledWith(
      expect.stringContaining(
        `Redirect address: ${selected.publicUrl}/api/auth/callback/oidc`,
      ),
      "Register OvertChat with the provider",
    );
  });

  it("keeps a configured identity provider and leaves others without one", async () => {
    promptAnswers.set("Web search", "disabled");
    promptAnswers.set("Text-to-speech", "disabled");
    promptAnswers.set("Speech-to-text", "disabled");
    promptAnswers.set("Install Agent Connections?", false);
    promptAnswers.set("Sign in with an identity provider?", "later");
    expect(
      (await promptInstallationConfig(setupConfig(), [])).identityProvider,
    ).toBeUndefined();
    expect(selectPrompts.at(-1)).toMatchObject({
      message: "Sign in with an identity provider?",
      initialValue: "later",
    });

    const identityProvider = {
      issuerUrl: "https://id.example.com",
      clientId: "overtchat",
      name: "Pocket ID",
      autoCreateUsers: true,
      disablePasswordLogin: true,
    };
    promptAnswers.set("Sign in with an identity provider?", "keep");
    const kept = await promptInstallationConfig(
      { ...setupConfig(), identityProvider },
      [],
      undefined,
      null,
      { identityProviderSecretStored: true },
    );
    expect(kept.identityProvider).toEqual(identityProvider);
    expect(selectPrompts.at(-1)).toMatchObject({
      initialValue: "keep",
      options: [
        { value: "keep", label: "Keep Pocket ID" },
        { value: "configure" },
        { value: "off" },
      ],
    });
  });

  it("removes previously installed optional services when setup is deferred", async () => {
    promptAnswers.set("Web search", "disabled");
    promptAnswers.set("Text-to-speech", "disabled");
    promptAnswers.set("Speech-to-text", "disabled");
    promptAnswers.set("Install code execution?", "later");
    promptAnswers.set("Install Agent Connections?", false);

    const selected = await promptInstallationConfig(
      { ...setupConfig(), sandbox: { installed: true, tier: "slim" } },
      [],
    );

    expect(selected.search).toEqual({
      provider: "disabled",
      bundledInstalled: false,
    });
    expect(selected.tts).toEqual({
      provider: "disabled",
      bundledInstalled: false,
    });
    expect(selected.stt).toEqual({
      provider: "disabled",
      bundledInstalled: false,
    });
    expect(selected.voice).toEqual({ installed: false });
    expect(selected.sandbox).toEqual({ installed: false, tier: "slim" });
  });
});
