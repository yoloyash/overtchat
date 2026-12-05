export type SearchProvider =
  | "bundled"
  | "brave"
  | "keenable"
  | "searxng"
  | "specstream"
  | "disabled";
export type TtsProvider = "bundled" | "openai-compatible" | "disabled";
export type SttProvider = "bundled" | "openai-compatible" | "disabled";
export type SpeechAccelerator = "auto" | "cpu" | "gpu" | "apple";
export type KokoroGpuVariant = "standard" | "blackwell";

export type Gpu = {
  index: number;
  uuid: string;
  name: string;
  memoryMiB: number;
  computeCapability?: number;
};

export type SearchConfig = {
  provider: SearchProvider;
  bundledInstalled: boolean;
  baseUrl?: string;
  apiKey?: string;
};

export type TtsConfig = {
  provider: TtsProvider;
  bundledInstalled: boolean;
  baseUrl?: string;
  apiKey?: string;
  model?: string;
  voice?: string;
  accelerator?: SpeechAccelerator;
  gpuUuid?: string;
  gpuVariant?: KokoroGpuVariant;
};

export type SttConfig = {
  provider: SttProvider;
  bundledInstalled: boolean;
  baseUrl?: string;
  apiKey?: string;
  model?: string;
  accelerator?: SpeechAccelerator;
  gpuUuid?: string;
};

export type AgentConfig = {
  // Selected for this installation; pending distinguishes an incomplete attempt.
  installed: boolean;
  pending?: boolean;
};

export type VoiceConfig = {
  installed: boolean;
};

// The full tier adds pandoc, LibreOffice, OCR and ffmpeg to the slim one.
export type SandboxTier = "slim" | "full";

export type SandboxConfig = {
  installed: boolean;
  tier: SandboxTier;
};

export type AccessMode = "local" | "lan" | "tailscale" | "advanced" | "cloud";
export type TailscaleRoute = { hostname: string; port: number; target: string };
// The relay connection returned when this server was linked to OvertChat Cloud.
// The credential itself lives only in the secrets file; `credential` carries a
// freshly issued one from the prompt to setup and is never persisted.
export type CloudAccess = {
  hostname: string;
  relayHost: string;
  relayPort: number;
  relayServerName: string;
  relayCaPem: string;
  credential?: string;
};
export type AccessConfig = {
  mode: AccessMode;
  proxy?: "cloudflare" | "other";
  proxyLocation?: "host" | "docker" | "remote";
  lanAddress?: string;
  connectionStatus?: "pending" | "verified";
  tailscaleRoute?: TailscaleRoute;
  cloud?: CloudAccess;
};

// The operator's OpenID Connect provider that people sign in through. The
// client secret itself lives only in the secrets file; `clientSecret` carries
// one typed at the prompt to setup and is never persisted.
export type IdentityProviderConfig = {
  issuerUrl: string;
  clientId: string;
  // What the sign-in button calls the provider.
  name: string;
  // A first sign-in creates the account instead of needing one to exist.
  autoCreateUsers: boolean;
  disablePasswordLogin: boolean;
  clientSecret?: string;
};

export type InstallationConfig = {
  format: 1;
  instanceId?: string;
  appVersion: string;
  appImage: string;
  voiceVersion: string;
  voiceImage: string;
  connectorVersion: string;
  sttVersion: string;
  sandboxVersion: string;
  redisImage: string;
  searxngImage: string;
  kokoroImage: string;
  kokoroGpuImage: string;
  kokoroGpuBlackwellImage: string;
  cloudTunnelImage: string;
  cloudProxyImage: string;
  appleSpeechPort?: number;
  appPort: number;
  bindAddress: string;
  publicUrl: string;
  extraTrustedOrigins: string[];
  connectorServerUrl: string;
  access?: AccessConfig;
  // Records the route managed by setup separately from the access choice.
  // Only this exact Serve route may be changed or removed by the manager.
  managedTailscaleRoute?: TailscaleRoute;
  disableUpdateCheck?: boolean;
  identityProvider?: IdentityProviderConfig;
  composeProject: string;
  dataMountType: "volume" | "bind";
  dataVolume: string;
  search: SearchConfig;
  tts: TtsConfig;
  stt: SttConfig;
  voice: VoiceConfig;
  sandbox: SandboxConfig;
  agents: AgentConfig;
  adoptedFrom?: string;
};

export type ExistingInstallation = {
  containerName: string;
  appVersion?: string;
  appImage?: string;
  composeProject: string;
  composeWorkingDir?: string;
  dataMountType: "volume" | "bind";
  dataVolume: string;
  appPort: number;
  bindAddress: string;
  publicUrl: string;
  environment: Map<string, string>;
  searxngConfigPath?: string;
  bundledServices: {
    search: boolean;
    tts: boolean;
    stt: boolean;
    voice?: boolean;
  };
  ttsAccelerator?: "cpu" | "gpu";
  ttsGpuUuid?: string;
  ttsGpuVariant?: KokoroGpuVariant;
  sttAccelerator?: "cpu" | "gpu";
  sttGpuUuid?: string;
  sandboxTier?: SandboxTier;
};

export type RuntimePaths = {
  configDirectory: string;
  stateFile: string;
  secretsFile: string;
  stackDirectory: string;
  composeFile: string;
  searxngDirectory: string;
  searxngSettingsFile: string;
  cloudDirectory: string;
};
