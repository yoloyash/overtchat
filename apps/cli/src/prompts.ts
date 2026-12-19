import {
  cancel,
  confirm,
  intro,
  isCancel,
  note,
  password,
  select,
  text,
} from "@clack/prompts";
import { commandExists } from "./process.js";
import { promptAccess, type AccessPromptOptions } from "./access-prompts.js";
import { promptIdentityProvider } from "./identity-provider-prompts.js";
import type {
  ExistingInstallation,
  Gpu,
  InstallationConfig,
  KokoroGpuVariant,
  SandboxTier,
  SearchProvider,
  SttProvider,
  TtsProvider,
} from "./types.js";

function chosen<T>(value: T | symbol): T {
  if (isCancel(value)) {
    cancel("Setup cancelled. Nothing was changed.");
    process.exit(130);
  }
  return value;
}

function urlValidation(value: string | undefined): string | undefined {
  if (!value?.trim()) return "Enter the API base URL.";
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return "Use an http:// or https:// URL.";
    }
  } catch {
    return "Enter a valid URL.";
  }
  return undefined;
}

async function promptSearch(
  current: InstallationConfig["search"],
): Promise<InstallationConfig["search"]> {
  const provider = chosen(
    await select<SearchProvider>({
      message: "Web search",
      initialValue: current.provider,
      options: [
        {
          value: "bundled",
          label: "Bundled SearXNG",
          hint: "private and runs on this server",
        },
        { value: "brave", label: "Brave Search API" },
        {
          value: "keenable",
          label: "Keenable Search API",
          hint: "API key optional",
        },
        { value: "searxng", label: "Existing SearXNG" },
        { value: "specstream", label: "SpecStream Search API" },
        {
          value: "disabled",
          label: "Set up later",
          hint: "web search stays unavailable",
        },
      ],
    }),
  );
  // A saved key belongs to the provider it was saved for, so it is only kept
  // while that provider stays selected.
  const currentKey =
    current.provider === provider ? current.apiKey : undefined;
  if (provider === "brave") {
    const hasCurrentKey = Boolean(currentKey);
    const apiKey = chosen(
      await password({
        message: hasCurrentKey
          ? "Brave Search API key (leave blank to keep current)"
          : "Brave Search API key",
        mask: "•",
        validate: (value) =>
          value?.trim() || hasCurrentKey
            ? undefined
            : "Enter your Brave Search API key.",
      }),
    );
    return {
      provider,
      bundledInstalled: false,
      apiKey: apiKey.trim() || currentKey,
    };
  }
  if (provider === "keenable") {
    const hasCurrentKey = Boolean(currentKey);
    const apiKey = chosen(
      await password({
        message: hasCurrentKey
          ? "Keenable API key (optional, leave blank to keep current)"
          : "Keenable API key (optional, leave blank for keyless)",
        mask: "•",
      }),
    );
    return {
      provider,
      bundledInstalled: false,
      apiKey: apiKey.trim() || currentKey,
    };
  }
  if (provider === "specstream") {
    const hasCurrentKey = Boolean(currentKey);
    const apiKey = chosen(
      await password({
        message: hasCurrentKey
          ? "SpecStream API key (leave blank to keep current)"
          : "SpecStream API key",
        mask: "•",
        validate: (value) =>
          value?.trim() || hasCurrentKey
            ? undefined
            : "Enter your SpecStream API key.",
      }),
    );
    return {
      provider,
      bundledInstalled: false,
      apiKey: apiKey.trim() || currentKey,
    };
  }
  if (provider === "searxng") {
    const baseUrl = chosen(
      await text({
        message: "Existing SearXNG URL",
        placeholder: "http://host.docker.internal:8088",
        initialValue: current.baseUrl,
        validate: urlValidation,
      }),
    );
    return {
      provider,
      bundledInstalled: false,
      baseUrl: baseUrl.trim().replace(/\/$/u, ""),
    };
  }
  return {
    provider,
    bundledInstalled: provider === "bundled",
  };
}

async function promptTts(
  current: InstallationConfig["tts"],
  gpus: Gpu[],
  appleChip?: string | null,
): Promise<InstallationConfig["tts"]> {
  const provider = chosen(
    await select<TtsProvider>({
      message: "Text-to-speech",
      initialValue: current.provider,
      options: [
        {
          value: "bundled",
          label: "Bundled Kokoro",
          hint: appleChip ? `${appleChip} acceleration available` : "local CPU or NVIDIA GPU service",
        },
        { value: "openai-compatible", label: "OpenAI-compatible API" },
        {
          value: "disabled",
          label: "Set up later",
          hint: "text-to-speech stays unavailable",
        },
      ],
    }),
  );
  if (provider === "disabled") {
    return { provider, bundledInstalled: false };
  }
  if (provider === "bundled") {
    if (appleChip) return { provider, bundledInstalled: true, accelerator: await promptAppleAccelerator(current.accelerator, appleChip) };
    if (gpus.length === 0) {
      note(
        "No NVIDIA GPU was detected. Kokoro will use the CPU image.",
        "Local TTS accelerator",
      );
      return { provider, bundledInstalled: true, accelerator: "cpu" };
    }
    const autoGpu = [...gpus].sort(
      (left, right) => right.memoryMiB - left.memoryMiB,
    )[0];
    const currentSelection =
      current.accelerator === "cpu"
        ? "cpu"
        : current.accelerator === "gpu" && current.gpuUuid
          ? `gpu:${current.gpuUuid}`
          : "auto";
    const accelerator = chosen(
      await select<string>({
        message: "Local TTS accelerator",
        initialValue: currentSelection,
        options: [
          {
            value: "auto",
            label: `Auto — ${autoGpu?.name ?? gpus[0]?.name}`,
            hint: "uses about 3–4 GB VRAM when loaded",
          },
          ...gpus.map((gpu) => ({
            value: `gpu:${gpu.uuid}`,
            label: gpuLabel(gpu),
          })),
          { value: "cpu", label: "CPU", hint: "smaller download and no VRAM use" },
        ],
      }),
    );
    if (accelerator === "cpu") {
      return { provider, bundledInstalled: true, accelerator: "cpu" };
    }
    const selectedGpu =
      accelerator === "auto"
        ? autoGpu ?? gpus[0]
        : gpus.find((gpu) => gpu.uuid === accelerator.slice("gpu:".length));
    return {
      provider,
      bundledInstalled: true,
      accelerator: accelerator === "auto" ? "auto" : "gpu",
      gpuUuid: selectedGpu?.uuid,
      gpuVariant: kokoroGpuVariant(selectedGpu),
    };
  }
  const baseUrl = chosen(
    await text({
      message: "TTS API base URL",
      placeholder: "https://api.openai.com/v1",
      initialValue: current.baseUrl,
      validate: urlValidation,
    }),
  );
  const apiKey = chosen(
    await password({
      message: current.apiKey
        ? "TTS API key (leave blank to keep current)"
        : "TTS API key (leave blank when not required)",
      mask: "•",
    }),
  );
  const model = chosen(
    await text({
      message: "TTS model",
      initialValue: current.model ?? "tts-1",
      validate: (value) => (value?.trim() ? undefined : "Enter a model name."),
    }),
  );
  const voice = chosen(
    await text({
      message: "Default voice",
      initialValue: current.voice ?? "alloy",
      validate: (value) => (value?.trim() ? undefined : "Enter a voice."),
    }),
  );
  return {
    provider,
    bundledInstalled: false,
    baseUrl: baseUrl.trim().replace(/\/$/u, ""),
    apiKey: apiKey.trim() || current.apiKey || "",
    model: model.trim(),
    voice: voice.trim(),
  };
}

export function kokoroGpuVariant(
  gpu: Gpu | undefined,
  architecture = process.arch,
): KokoroGpuVariant {
  if (
    architecture === "x64" &&
    ((gpu?.computeCapability ?? 0) >= 12 || /\bRTX\s*(?:PRO\s*)?50\d{2}\b/iu.test(gpu?.name ?? ""))
  ) {
    return "blackwell";
  }
  return "standard";
}

function gpuLabel(gpu: Gpu): string {
  const memoryGiB = Math.round((gpu.memoryMiB / 1024) * 10) / 10;
  return `GPU ${gpu.index} — ${gpu.name}, ${memoryGiB} GB`;
}

export function existingInstallationSummary(
  existing: ExistingInstallation,
): string {
  const storage =
    existing.dataMountType === "volume"
      ? `Docker volume ${existing.dataVolume}`
      : `Bind mount ${existing.dataVolume}`;
  const services = [
    ...(existing.bundledServices.search ? ["SearXNG"] : []),
    ...(existing.bundledServices.tts
      ? [
          existing.ttsAccelerator === "gpu"
            ? "Kokoro (NVIDIA)"
            : "Kokoro (CPU)",
        ]
      : []),
    ...(existing.bundledServices.stt
      ? [
          existing.sttAccelerator === "gpu"
            ? "Parakeet (NVIDIA)"
            : "Parakeet (CPU)",
        ]
      : []),
    ...(existing.sandboxTier
      ? [existing.sandboxTier === "full" ? "Code sandbox (full)" : "Code sandbox"]
      : []),
  ];
  return [
    `Version: ${existing.appVersion ?? "unknown"}`,
    `Address: ${existing.publicUrl}`,
    `Published port: ${existing.bindAddress}:${existing.appPort}`,
    `Data: ${storage}`,
    ...(existing.composeWorkingDir
      ? [`Compose directory: ${existing.composeWorkingDir}`]
      : []),
    `Bundled services: ${services.length > 0 ? services.join(", ") : "none detected"}`,
    "",
    "This storage will be reused. A verified SQLite snapshot will be created before the app is replaced or migrations run.",
  ].join("\n");
}

async function promptStt(
  current: InstallationConfig["stt"],
  gpus: Gpu[],
  appleChip?: string | null,
): Promise<InstallationConfig["stt"]> {
  const provider = chosen(
    await select<SttProvider>({
      message: "Speech-to-text",
      initialValue: current.provider,
      options: [
        {
          value: "bundled",
          label:
            appleChip ? "Bundled Parakeet — Apple accelerated" : gpus.length > 0
              ? "Bundled Parakeet — NVIDIA accelerated"
              : "Bundled Parakeet — CPU",
          hint: appleChip ?? (gpus.length > 0 ? `${gpus.length} NVIDIA GPU${gpus.length === 1 ? "" : "s"} detected` : "CPU"),
        },
        { value: "openai-compatible", label: "OpenAI-compatible API" },
        {
          value: "disabled",
          label: "Set up later",
          hint: "speech-to-text stays unavailable",
        },
      ],
    }),
  );
  if (provider === "openai-compatible") {
    const baseUrl = chosen(
      await text({
        message: "STT API base URL",
        placeholder: "https://api.openai.com/v1",
        initialValue: current.baseUrl,
        validate: urlValidation,
      }),
    );
    const apiKey = chosen(
      await password({
        message: current.apiKey
          ? "STT API key (leave blank to keep current)"
          : "STT API key (leave blank when not required)",
        mask: "•",
      }),
    );
    const model = chosen(
      await text({
        message: "STT model",
        initialValue: current.model ?? "whisper-1",
        validate: (value) => (value?.trim() ? undefined : "Enter a model name."),
      }),
    );
    return {
      provider,
      bundledInstalled: false,
      baseUrl: baseUrl.trim().replace(/\/$/u, ""),
      apiKey: apiKey.trim() || current.apiKey || "",
      model: model.trim(),
    };
  }
  if (provider === "disabled") {
    return { provider, bundledInstalled: false };
  }
  if (appleChip) return { provider, bundledInstalled: true, accelerator: await promptAppleAccelerator(current.accelerator, appleChip) };
  if (gpus.length === 0) {
    note("No NVIDIA GPU was detected. Parakeet will use the CPU image.", "Local STT accelerator");
    return { provider, bundledInstalled: true, accelerator: "cpu" };
  }
  const autoGpu = [...gpus].sort((left, right) => right.memoryMiB - left.memoryMiB)[0];
  const currentSelection =
    current.accelerator === "cpu"
      ? "cpu"
      : current.accelerator === "gpu" && current.gpuUuid
        ? `gpu:${current.gpuUuid}`
        : "auto";
  const accelerator = chosen(
    await select<string>({
      message: "Local STT accelerator",
      initialValue: currentSelection,
      options: [
        {
          value: "auto",
          label: `Auto — ${autoGpu?.name ?? gpus[0]?.name}`,
          hint: "recommended",
        },
        ...gpus.map((gpu) => ({
          value: `gpu:${gpu.uuid}`,
          label: gpuLabel(gpu),
        })),
        { value: "cpu", label: "CPU" },
      ],
    }),
  );
  if (accelerator === "cpu") {
    return { provider, bundledInstalled: true, accelerator: "cpu" };
  }
  if (accelerator === "auto") {
    return {
      provider,
      bundledInstalled: true,
      accelerator: "auto",
      gpuUuid: autoGpu?.uuid ?? gpus[0]?.uuid,
    };
  }
  return {
    provider,
    bundledInstalled: true,
    accelerator: "gpu",
    gpuUuid: accelerator.slice("gpu:".length),
  };
}

async function detectedAgents(): Promise<string[]> {
  const agents = [
    ["codex", "Codex"],
    ["pi", "Pi"],
    ["omp", "Oh My Pi"],
    ["claude", "Claude Code"],
  ] as const;
  const detected: string[] = [];
  for (const [command, label] of agents) {
    if (await commandExists(command)) detected.push(label);
  }
  return detected;
}

export type SetupPromptOptions = AccessPromptOptions & {
  /** The identity provider's client secret is already saved. */
  identityProviderSecretStored?: boolean;
};

export async function promptInstallationConfig(
  initial: InstallationConfig,
  gpus: Gpu[],
  existing?: ExistingInstallation,
  appleChip?: string | null,
  options: SetupPromptOptions = {},
): Promise<InstallationConfig> {
  intro("OvertChat setup");
  if (existing) {
    note(existingInstallationSummary(existing), "Existing installation found");
    const adopt = chosen(
      await confirm({
        message: "Adopt this installation and preserve its data?",
        initialValue: true,
        active: "Continue",
        inactive: "Cancel",
      }),
    );
    if (!adopt) {
      cancel("Setup cancelled. Nothing was changed.");
      process.exit(0);
    }
  }
  const configured = await promptAccess(initial, options);
  const search = await promptSearch(initial.search);
  const tts = await promptTts(initial.tts, gpus, appleChip);
  const stt = await promptStt(initial.stt, gpus, appleChip);
  const voiceAvailable = tts.provider !== "disabled" && stt.provider !== "disabled";
  const installVoice = voiceAvailable
    ? chosen(
        await confirm({
          message: "Install realtime voice conversations?",
          initialValue: initial.voice.installed,
          active: "Yes",
          inactive: "Set up later",
        }),
      )
    : false;
  if (!voiceAvailable) {
    note(
      "Run overtchat setup again after configuring both text-to-speech and speech-to-text.",
      "Realtime voice set up later",
    );
  }
  note(
    "Models can run Python on a chat's files in an isolated container without internet access: analyze spreadsheets, make charts, edit images, and create Word, Excel, PDF or PowerPoint files.",
    "Code execution",
  );
  const sandbox = chosen(
    await select<SandboxTier | "later">({
      message: "Install code execution?",
      initialValue: initial.sandbox.installed ? initial.sandbox.tier : "later",
      options: [
        { value: "slim", label: "Standard", hint: "Python data, chart, image and document libraries; about 500 MB" },
        { value: "full", label: "Full", hint: "also pandoc, LibreOffice, OCR and ffmpeg; about 2 GB" },
        { value: "later", label: "Set up later" },
      ],
    }),
  );
  const agents = await detectedAgents();
  note(
    [
      "Use OvertChat as a client for coding agents such as Codex, Claude Code, Pi, and Oh My Pi.",
      ...(agents.length > 0
        ? [`Detected on this machine: ${agents.join(", ")}`]
        : []),
    ].join("\n"),
    "Agent Connections",
  );
  const installAgents = chosen(
    await confirm({
      message: "Install Agent Connections?",
      initialValue: initial.agents.installed || agents.length > 0,
      active: "Yes",
      inactive: "Set up later",
    }),
  );
  // After access: the provider redirects back to the address chosen there.
  const identityProvider = await promptIdentityProvider(
    initial.identityProvider,
    {
      publicUrl: configured.publicUrl,
      secretStored:
        !!initial.identityProvider &&
        (options.identityProviderSecretStored ?? false),
    },
  );
  note(
    "The app checks overtchat.com for new releases when an administrator opens the account menu. Install updates with overtchat update.",
    "Update notifications",
  );
  const checkForUpdates = chosen(
    await confirm({
      message: "Automatically check for updates?",
      initialValue: !initial.disableUpdateCheck,
      active: "Yes (recommended)",
      inactive: "No",
    }),
  );
  return {
    ...configured,
    search,
    tts,
    stt,
    voice: { installed: installVoice },
    sandbox:
      sandbox === "later"
        ? { ...initial.sandbox, installed: false }
        : { installed: true, tier: sandbox },
    agents: { installed: installAgents },
    disableUpdateCheck: !checkForUpdates,
    identityProvider,
  };
}

async function promptAppleAccelerator(current: string | undefined, chip: string): Promise<"apple" | "cpu"> {
  return chosen(await select<"apple" | "cpu">({
    message: `Mac detected — ${chip}`,
    initialValue: current === "cpu" ? "cpu" : "apple",
    options: [
      { value: "apple", label: `${chip} acceleration`, hint: "recommended" },
      { value: "cpu", label: "CPU — Linux container" },
    ],
  }));
}
