import { detectAppleSpeech, prepareAppleSpeech, type SpeechChange } from "./apple-speech.js";
import { platformServices, releaseAsset } from "./platform.js";
import { cp, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { confirm, isCancel, note, outro } from "@clack/prompts";
import {
  defaultInstallationConfig,
  initialSecrets,
  normalizeInstallationConfig,
  readInstallationConfig,
  readInstallationSecrets,
  writeInstallationConfig,
  writeSecretsFile,
} from "./config.js";
import { assertAgentConnectionsComplete, completeAgentConnections, prepareAgentConnections, reportPendingAgentConnections } from "./connector-setup.js";
import { installationSpinner as spinner } from "./install-progress.js";
import { protectInstallationSecrets } from "./install-log.js";
import {
  CLOUD_PROXY_CONFIG,
  CLOUD_TUNNEL_CONFIG,
  renderComposeFile,
  renderStackEnvironment,
  SEARXNG_SETTINGS,
} from "./compose.js";
import {
  detectDockerCommand,
  detectExistingInstallation,
  detectNvidiaGpus,
  dockerComposeAvailable,
  installDockerEngine,
  installNvidiaContainerToolkit,
  nvidiaContainerRuntimeAvailable,
  reconcileManagedSidecars,
  requireDocker,
  runDocker,
  type SidecarReconciliation,
} from "./docker.js";
import { installationImages, removeUnusedImages } from "./image-cleanup.js";
import { primaryLanAddress } from "./network.js";
import { runtimePaths } from "./paths.js";
import { requireSuccessful } from "./process.js";
import {
  kokoroGpuVariant,
  promptInstallationConfig,
} from "./prompts.js";
import {
  applyReleaseManifest,
  parseReleaseManifest,
  type ReleaseManifest,
} from "./release.js";
import { createPreMigrationSnapshot } from "./snapshot.js";
import type { ExistingInstallation, InstallationConfig } from "./types.js";
import { accessSummary, connectionInstructions } from "./access.js";
import { identityProviderSummary } from "./identity-provider.js";
import { initialSetupLink } from "./initial-setup.js";
import { finishAccess } from "./connection-check.js";
import { checkServeRoute, removeServe, sameServeRoute } from "./tailscale.js";
import { startStack, recoverSpeech } from "./stack.js";

export type SetupOptions = {
  dryRun: boolean;
  defaults: boolean;
  development: boolean;
};

type RunningCapability = {
  id: "search" | "tts" | "stt";
  provider: string;
  bundledInstalled: boolean;
  baseUrl: string | null;
  apiKey: string | null;
  model: string | null;
  voice: string | null;
};

type CapabilityPayload = Omit<RunningCapability, "apiKey"> & {
  apiKey: string | null;
};

async function runningCapabilities(
  config: InstallationConfig,
  managementSecret: string | undefined,
): Promise<RunningCapability[] | null> {
  if (!managementSecret) return null;
  const response = await fetch(
    `http://127.0.0.1:${config.appPort}/api/internal/management/capabilities`,
    {
      headers: { Authorization: `Bearer ${managementSecret}` },
      signal: AbortSignal.timeout(3_000),
    },
  ).catch(() => null);
  if (!response?.ok) return null;
  const body = (await response.json().catch(() => null)) as {
    capabilities?: RunningCapability[];
  } | null;
  return Array.isArray(body?.capabilities) ? body.capabilities : null;
}

function mergeRunningCapabilities(
  config: InstallationConfig,
  capabilities: RunningCapability[] | null,
): InstallationConfig {
  if (!capabilities) return config;
  const search = capabilities.find((capability) => capability.id === "search");
  const tts = capabilities.find((capability) => capability.id === "tts");
  const stt = capabilities.find((capability) => capability.id === "stt");
  return {
    ...config,
    search: search
      ? {
          provider: search.provider as InstallationConfig["search"]["provider"],
          bundledInstalled: search.bundledInstalled,
          baseUrl: search.baseUrl ?? undefined,
          apiKey: search.apiKey ?? undefined,
        }
      : config.search,
    tts: tts
      ? {
          ...config.tts,
          provider: tts.provider as InstallationConfig["tts"]["provider"],
          bundledInstalled: tts.bundledInstalled,
          baseUrl: tts.baseUrl ?? undefined,
          apiKey: tts.apiKey ?? undefined,
          model: tts.model ?? undefined,
          voice: tts.voice ?? undefined,
        }
      : config.tts,
    stt: stt
      ? {
          ...config.stt,
          provider: stt.provider as InstallationConfig["stt"]["provider"],
          bundledInstalled: stt.bundledInstalled,
          baseUrl: stt.baseUrl ?? undefined,
          apiKey: stt.apiKey ?? undefined,
          model: stt.model ?? undefined,
        }
      : config.stt,
  };
}

async function exists(file: string): Promise<boolean> {
  try {
    await stat(file);
    return true;
  } catch {
    return false;
  }
}

export async function prepareFiles(
  config: InstallationConfig,
  existingSearxngConfigPath: string | undefined,
  paths = runtimePaths(),
): Promise<void> {
  await mkdir(paths.stackDirectory, { recursive: true, mode: 0o700 });
  await mkdir(paths.searxngDirectory, { recursive: true, mode: 0o700 });
  if (
    config.search.provider === "bundled" &&
    existingSearxngConfigPath &&
    existingSearxngConfigPath !== paths.searxngDirectory &&
    !(await exists(paths.searxngSettingsFile))
  ) {
    await cp(existingSearxngConfigPath, paths.searxngDirectory, {
      recursive: true,
      force: false,
    });
  }
  if (!(await exists(paths.searxngSettingsFile))) {
    await writeFile(paths.searxngSettingsFile, SEARXNG_SETTINGS, {
      encoding: "utf8",
      mode: 0o600,
    });
  }
  const cloud = config.access?.mode === "cloud" ? config.access.cloud : undefined;
  if (cloud) {
    await mkdir(paths.cloudDirectory, { recursive: true, mode: 0o700 });
    const files: Array<[string, string]> = [
      ["frpc.toml", CLOUD_TUNNEL_CONFIG],
      ["Caddyfile", CLOUD_PROXY_CONFIG],
      ["relay-ca.pem", `${cloud.relayCaPem.trim()}\n`],
    ];
    for (const [file, contents] of files) {
      await writeFile(path.join(paths.cloudDirectory, file), contents, {
        encoding: "utf8",
        mode: 0o600,
      });
    }
  }
  await writeFile(paths.composeFile, renderComposeFile(config), {
    encoding: "utf8",
    mode: 0o600,
  });
}

export async function waitForApp(url: string): Promise<void> {
  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline) {
    const response = await fetch(new URL("/api/ping", url), {
      redirect: "manual",
      signal: AbortSignal.timeout(5_000),
    }).catch(() => null);
    const body = response?.ok ? await response.json().catch(() => null) : null;
    if (body?.ok === true && body?.name === "overtchat") return;
    await new Promise((resolve) => setTimeout(resolve, 2_000));
  }
  throw new Error("OvertChat did not become ready within three minutes.");
}

export async function syncCapabilities(
  config: InstallationConfig,
  managementSecret: string,
): Promise<void> {
  const running = await runningCapabilities(config, managementSecret);
  const existingApiKey = (id: RunningCapability["id"]): string | null =>
    running?.find((capability) => capability.id === id)?.apiKey ?? null;
  const apiKey = (
    configured: string | undefined,
    id: RunningCapability["id"],
  ): string | null =>
    configured === undefined ? existingApiKey(id) : configured.trim() || null;
  // The server keeps one search key. It is inherited only while the search
  // provider is unchanged, so one provider's key is never sent to another.
  const searchProviderChanged =
    running?.find((capability) => capability.id === "search")?.provider !==
    config.search.provider;
  const capabilities: CapabilityPayload[] = [
    {
      id: "search",
      provider: config.search.provider,
      bundledInstalled: config.search.bundledInstalled,
      baseUrl: config.search.baseUrl ?? null,
      apiKey:
        config.search.apiKey === undefined && searchProviderChanged
          ? null
          : apiKey(config.search.apiKey, "search"),
      model: null,
      voice: null,
    },
    {
      id: "tts",
      provider: config.tts.provider,
      bundledInstalled: config.tts.bundledInstalled,
      baseUrl: config.tts.baseUrl ?? null,
      apiKey: apiKey(config.tts.apiKey, "tts"),
      model:
        config.tts.model ??
        (config.tts.provider === "bundled" ? "kokoro" : null),
      voice:
        config.tts.voice ??
        (config.tts.provider === "bundled" ? "af_heart" : null),
    },
    {
      id: "stt",
      provider: config.stt.provider,
      bundledInstalled: config.stt.bundledInstalled,
      baseUrl: config.stt.baseUrl ?? null,
      apiKey: apiKey(config.stt.apiKey, "stt"),
      model:
        config.stt.model ??
        (config.stt.provider === "bundled"
          ? "parakeet-tdt-0.6b-v3"
          : null),
      voice: null,
    },
  ];
  const response = await fetch(
    `http://127.0.0.1:${config.appPort}/api/internal/management/capabilities`,
    {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${managementSecret}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ capabilities }),
      signal: AbortSignal.timeout(15_000),
    },
  );
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(
      `OvertChat rejected its capability configuration (${response.status})${
        detail ? `: ${detail}` : ""
      }`,
    );
  }
}

export function showImageCleanup(removed: string[]): void {
  if (removed.length === 0) return;
  note(
    `Removed images this installation no longer uses:\n${removed.join("\n")}`,
    "Image cleanup",
  );
}

export function showSidecarReconciliation(
  reconciliation: SidecarReconciliation,
): void {
  if (reconciliation.removed.length > 0) {
    note(
      `Removed unused containers: ${reconciliation.removed.join(", ")}\nService data was preserved.`,
      "Bundled service cleanup",
    );
  }
  if (reconciliation.warnings.length > 0) {
    note(reconciliation.warnings.join("\n"), "Bundled service cleanup warning");
  }
}

export function installationNeedsAdoption(
  existing: ExistingInstallation | null,
  managedStackDirectory: string,
): existing is ExistingInstallation {
  if (!existing) return false;
  if (!existing.composeWorkingDir) return true;
  return (
    path.resolve(existing.composeWorkingDir) !==
    path.resolve(managedStackDirectory)
  );
}

async function developmentReleaseManifest(
  sourceDirectory: string,
): Promise<ReleaseManifest> {
  const manifestPath = path.join(
    sourceDirectory,
    "apps",
    "site",
    "public",
    "install-manifest.json",
  );
  return parseReleaseManifest(
    JSON.parse(await readFile(manifestPath, "utf8")) as unknown,
  );
}

export async function setup(
  options: SetupOptions,
  productionManifest?: ReleaseManifest,
): Promise<void> {
  if (process.platform !== "linux" && process.platform !== "darwin" && process.platform !== "win32") {
    throw new Error("The managed OvertChat installer supports Linux, macOS, and Windows.");
  }
  if (process.platform === "win32" && process.arch !== "x64") throw new Error("Managed OvertChat for Windows requires x64.");
  const sourceDirectory = path.resolve(
    process.env.OVERTCHAT_SOURCE_DIR || process.env.INIT_CWD || process.cwd(),
  );
  const manifest = options.development
    ? await developmentReleaseManifest(sourceDirectory)
    : productionManifest;
  if (!manifest) {
    throw new Error("A release manifest is required for production setup.");
  }
  let docker = await detectDockerCommand();
  if (!docker) {
    if (process.platform === "darwin" || process.platform === "win32") await installDockerEngine();
    if (options.defaults) {
      throw new Error("Docker Engine was not found.");
    }
    const installDocker = await confirm({
      message: "Docker Engine is not installed. Install it now?",
      initialValue: true,
      active: "Yes",
      inactive: "No",
    });
    if (isCancel(installDocker) || !installDocker) {
      throw new Error("Docker Engine is required to install OvertChat.");
    }
    const dockerProgress = spinner();
    dockerProgress.start("Installing Docker Engine");
    await installDockerEngine();
    dockerProgress.stop("Docker Engine installed");
    docker = await detectDockerCommand();
    if (!docker) throw new Error("Docker was installed but could not be started.");
  }
  if (!(await dockerComposeAvailable(docker))) {
    throw new Error("Docker Compose v2 was not found.");
  }

  const paths = runtimePaths();
  const existing = await detectExistingInstallation(docker);
  const saved = await readInstallationConfig(paths);
  const adopting = installationNeedsAdoption(existing, paths.stackDirectory);
  const previousSecrets = await readInstallationSecrets(paths);
  protectInstallationSecrets(...Object.values(previousSecrets));
  let config = saved ?? defaultInstallationConfig(existing, manifest);
  config = applyReleaseManifest(config, manifest);
  if (saved) {
    config = mergeRunningCapabilities(
      config,
      await runningCapabilities(config, previousSecrets.managementSecret),
    );
  }
  config = normalizeInstallationConfig(config);
  const previousImages = saved ? installationImages(saved) : [];
  const previousConfig = saved ? structuredClone(config) : null;
  if (options.development) {
    if (!(await exists(path.join(sourceDirectory, "Dockerfile")))) {
      throw new Error(
        `No OvertChat Dockerfile was found in ${sourceDirectory}. Set OVERTCHAT_SOURCE_DIR to the repository root.`,
      );
    }
    config = {
      ...config,
      appImage: "overtchat-app:setup-dev",
      voiceImage: "overtchat-voice:setup-dev",
    };
  }
  if (!saved && !existing) {
    const lanAddress = primaryLanAddress();
    config.access = { mode: lanAddress ? "lan" : "local" };
    config.bindAddress = lanAddress ? "0.0.0.0" : "127.0.0.1";
    config.publicUrl = `http://${lanAddress ?? "localhost"}:${config.appPort}`;
  }
  const gpus = await detectNvidiaGpus();
  const appleChip = await detectAppleSpeech();
  if (appleChip && !saved && !existing) {
    for (const id of ["tts", "stt"] as const) {
      if (config[id].bundledInstalled) config[id] = { ...config[id], accelerator: "apple" };
    }
  }
  if (
    (config.tts.accelerator === "auto" || config.tts.accelerator === "gpu") &&
    !config.tts.gpuVariant
  ) {
    const selectedGpu =
      gpus.find((gpu) => gpu.uuid === config.tts.gpuUuid) ??
      [...gpus].sort((left, right) => right.memoryMiB - left.memoryMiB)[0];
    config.tts = {
      ...config.tts,
      gpuUuid: selectedGpu?.uuid ?? config.tts.gpuUuid,
      gpuVariant: kokoroGpuVariant(selectedGpu),
    };
  }
  if (!options.defaults) {
    if (!process.stdin.isTTY || !process.stdout.isTTY) {
      throw new Error(
        "Interactive setup needs a terminal. Re-run with --defaults for an unattended test install.",
      );
    }
    config = await promptInstallationConfig(
      config,
      gpus,
      adopting ? existing ?? undefined : undefined,
      appleChip,
      {
        dryRun: options.dryRun,
        identityProviderSecretStored: Boolean(
          previousSecrets.oidcClientSecret ||
            existing?.environment.get("OIDC_CLIENT_SECRET"),
        ),
      },
    );
  } else if (gpus.length > 0 && config.stt.provider === "bundled") {
    const gpu = [...gpus].sort((left, right) => right.memoryMiB - left.memoryMiB)[0];
    config.stt = {
      provider: "bundled",
      bundledInstalled: true,
      accelerator: "auto",
      gpuUuid: gpu?.uuid,
    };
  }

  config = platformServices(config);
  const ttsUsesGpu =
    config.tts.provider === "bundled" &&
    (config.tts.accelerator === "auto" || config.tts.accelerator === "gpu");
  const sttUsesGpu =
    config.stt.provider === "bundled" &&
    (config.stt.accelerator === "auto" || config.stt.accelerator === "gpu");
  if (
    !options.dryRun &&
    (ttsUsesGpu || sttUsesGpu) &&
    !(await nvidiaContainerRuntimeAvailable(docker, config.appImage))
  ) {
    if (options.defaults) {
      if (ttsUsesGpu) {
        config.tts = {
          ...config.tts,
          accelerator: "cpu",
          gpuUuid: undefined,
          gpuVariant: undefined,
        };
      }
      if (sttUsesGpu) {
        config.stt = { ...config.stt, accelerator: "cpu", gpuUuid: undefined };
      }
    } else if (process.platform === "win32") {
      throw new Error("Docker Desktop could not access the NVIDIA GPU. Update the Windows NVIDIA driver and WSL (wsl --update), enable Docker Desktop's WSL 2 engine, and retry. You can also rerun setup and select CPU speech.");
    } else {
      const installToolkit = await confirm({
        message:
          "The NVIDIA Container Toolkit is missing. Install and configure it now?",
        initialValue: true,
        active: "Yes",
        inactive: "Use CPU",
      });
      if (isCancel(installToolkit)) {
        throw new Error("NVIDIA Container Toolkit installation was cancelled.");
      }
      if (installToolkit) {
        const toolkitProgress = spinner();
        toolkitProgress.start("Installing NVIDIA Container Toolkit");
        await installNvidiaContainerToolkit();
        toolkitProgress.stop("NVIDIA Container Toolkit installed");
        if (!(await nvidiaContainerRuntimeAvailable(docker))) {
          throw new Error(
            "The NVIDIA Container Toolkit was installed, but Docker does not report the NVIDIA runtime.",
          );
        }
      } else {
        if (ttsUsesGpu) {
          config.tts = {
            ...config.tts,
            accelerator: "cpu",
            gpuUuid: undefined,
            gpuVariant: undefined,
          };
        }
        if (sttUsesGpu) {
          config.stt = { ...config.stt, accelerator: "cpu", gpuUuid: undefined };
        }
      }
    }
  }

  const oldRoute = saved?.managedTailscaleRoute;
  const nextRoute = config.access?.tailscaleRoute;
  if (!options.dryRun && nextRoute) await checkServeRoute(nextRoute, oldRoute);
  const secrets = initialSecrets(
    existing,
    previousSecrets,
  );
  const cloud = config.access?.mode === "cloud" ? config.access.cloud : undefined;
  // A fresh link replaces the stored credential; leaving cloud mode drops it.
  secrets.cloudCredential = cloud ? (cloud.credential ?? secrets.cloudCredential) : "";
  if (cloud && !secrets.cloudCredential && !options.dryRun) {
    throw new Error(
      "This server has no OvertChat Cloud credential. Run overtchat setup, choose OvertChat Cloud, and link this server again.",
    );
  }
  // A secret typed just now replaces the stored one; no provider drops it.
  secrets.oidcClientSecret = config.identityProvider
    ? (config.identityProvider.clientSecret ?? secrets.oidcClientSecret)
    : "";
  if (config.identityProvider && !secrets.oidcClientSecret) {
    // Without it the app would leave the provider off and say so only in logs.
    throw new Error(
      `This server has no client secret for ${config.identityProvider.name}. Run overtchat setup, choose Change its settings, and enter it.`,
    );
  }
  protectInstallationSecrets(...Object.values(secrets), config.search.apiKey, config.tts.apiKey, config.stt.apiKey);
  note([
    accessSummary(config),
    `App: ${config.appVersion}`,
    `Web search: ${config.search.provider}`,
    `Text-to-speech: ${config.tts.provider}`,
    `Speech-to-text: ${config.stt.provider}`,
    `Realtime voice: ${config.voice.installed ? "installed" : "set up later"}`,
    `Code execution: ${config.sandbox.installed ? (config.sandbox.tier === "full" ? "full" : "standard") : "set up later"}`,
    `Agent Connections: ${config.agents.installed ? "installed" : "set up later"}`,
    identityProviderSummary(config),
    `Data: ${config.dataMountType} ${config.dataVolume}`,
  ].join("\n"), "Selected configuration");
  if (options.dryRun) {
    const preview = runtimePaths({
      ...process.env,
      OVERTCHAT_CONFIG_DIR: path.join(paths.configDirectory, "preview"),
      OVERTCHAT_STACK_DIR: path.join(paths.stackDirectory, "preview"),
    });
    await prepareFiles(config, existing?.searxngConfigPath, preview);
    await writeSecretsFile(preview, renderStackEnvironment(config, secrets, preview));
    await requireDocker(docker, ["compose", "--env-file", preview.secretsFile, "-f", preview.composeFile, "config", "--quiet"]);
    outro(`Configuration preview written to ${preview.stackDirectory}. Installed settings were not changed.`);
    return;
  }
  const installAgents = await prepareAgentConnections(config, !options.defaults);
  await prepareFiles(config, existing?.searxngConfigPath);
  await writeSecretsFile(
    paths,
    renderStackEnvironment(config, secrets, paths),
  );

  const composeArgs = [
    "compose",
    "--env-file",
    paths.secretsFile,
    "-f",
    paths.composeFile,
  ];
  await requireDocker(docker, [...composeArgs, "config"]);

  const preparation = spinner();
  preparation.start(
    adopting
      ? "Preparing the existing OvertChat installation"
      : "Preparing OvertChat data",
  );
  if (config.dataMountType === "volume") {
    const volume = await runDocker(docker, ["volume", "inspect", config.dataVolume]);
    if (volume.exitCode !== 0) {
      await requireDocker(docker, ["volume", "create", config.dataVolume]);
    }
  }
  if (options.development) {
    preparation.message("Building the OvertChat app from this worktree");
    await requireDocker(
      docker,
      ["build", "--tag", config.appImage, sourceDirectory],
      { inherit: true },
    );
    if (config.voice.installed) {
      preparation.message("Building realtime voice from this worktree");
      await requireDocker(
        docker,
        [
          "build",
          "--tag",
          config.voiceImage,
          path.join(sourceDirectory, "voice"),
        ],
        { inherit: true },
      );
    }
    if (config.agents.installed) {
      preparation.message("Building Agent Connections from this worktree");
      await requireSuccessful(
        "npm",
        ["run", "build:package", "-w", "apps/connector", "--"],
        { cwd: sourceDirectory, inherit: true },
      );
      process.env.OVERTCHAT_CONNECTOR_PACKAGE = path.join(
        sourceDirectory,
        "apps",
        "connector",
        "dist",
        "release",
        `${releaseAsset("overtchat-connector")}.tar.gz`,
      );
    }
    preparation.message("Downloading the selected service images");
    await requireDocker(
      docker,
      [...composeArgs, "pull", "--ignore-pull-failures"],
      { inherit: true },
    );
  } else {
    preparation.message("Downloading the selected OvertChat components");
    await requireDocker(docker, [
      ...composeArgs, "pull",
      ...(config.appImage === "overtchat-app:setup-dev" ? ["--ignore-pull-failures"] : []),
    ], { inherit: true });
  }
  const snapshot = adopting && existing
    ? await (async () => {
        preparation.message("Creating and verifying a SQLite safety snapshot");
        return await createPreMigrationSnapshot(docker, existing, config);
      })()
    : null;
  preparation.stop(
    snapshot ? "Existing data snapshot created" : "OvertChat components ready",
  );
  if (snapshot) {
    note(snapshot.displayPath, "Pre-migration snapshot");
  }

  const progress = spinner();
  progress.start("Starting OvertChat");
  let speechChange: SpeechChange | undefined;
  let stackStarted = false;
  try {
    progress.message("Preparing local speech");
    speechChange = await prepareAppleSpeech(config, secrets.managementSecret, paths);
    progress.message("Starting OvertChat services");
    await startStack(config, saved, secrets, paths, docker, async (url) => {
      progress.message("Waiting for OvertChat and database migrations");
      await waitForApp(url);
    });
    stackStarted = true;
    if (oldRoute && !sameServeRoute(oldRoute, nextRoute)) {
      await removeServe(oldRoute);
    }
    progress.message("Applying provider configuration");
    await syncCapabilities(config, secrets.managementSecret);
    if (installAgents) {
      await completeAgentConnections(config, secrets.managementSecret, progress, !options.defaults);
    }
    // Record the route before starting Serve so interruption can be recovered.
    config.managedTailscaleRoute = nextRoute;
    await writeInstallationConfig(paths, config);
    progress.message("Reconciling bundled services");
    await speechChange.commit();
    speechChange = undefined;
    const reconciliation = await reconcileManagedSidecars(docker, config);
    const removedImages = await removeUnusedImages(docker, config, previousImages);
    progress.stop(config.agents.pending ? "OvertChat is ready; Agent Connections pending" : "OvertChat is ready");

    showSidecarReconciliation(reconciliation);
    showImageCleanup(removedImages);
    const instructions = connectionInstructions(config);
    if (instructions) note(instructions, "Access OvertChat");
    await finishAccess(config, !options.defaults);
    await writeInstallationConfig(paths, config);
    reportPendingAgentConnections(config);
    outro(accessSummary(config));
    try {
      const setupLink = await initialSetupLink(config, secrets.managementSecret);
      if (setupLink) note(`Create your administrator account:\n${setupLink}\n\nThis private link works once. Run overtchat status to show it again.`, "Next steps");
      else if (!saved && !existing) note("Open the address above, create your administrator account, then add a model endpoint in Settings.", "Next steps");
    } catch {
      note("Could not retrieve the setup link. Run overtchat status to retry, or find the setup code with overtchat logs.", "Account setup");
    }
    note("overtchat status\novertchat logs --follow\novertchat update --check", "Manage OvertChat");
    assertAgentConnectionsComplete(config, !options.defaults && !!process.stdin.isTTY && !!process.stdout.isTTY);
  } catch (error) {
    if (speechChange) {
      try {
        await recoverSpeech(speechChange, config, previousConfig, secrets, paths, docker, waitForApp, syncCapabilities, !stackStarted);
      } catch (recoveryError) {
        progress.stop("OvertChat setup failed", 1);
        throw new AggregateError([error, recoveryError], "Setup failed and speech recovery failed. Run overtchat setup to repair the installation.");
      }
    }
    progress.stop("OvertChat setup failed", 1);
    throw error;
  }
}
