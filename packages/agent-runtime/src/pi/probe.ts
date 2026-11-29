import type {
  AgentConnectionDraft,
  AgentConnectionProbe,
  AgentReadyConnectionProbe,
  ConnectorShellMode,
} from "@overtchat/agent-bridge";
import {
  parseAgentVersion,
  shellModesForTarget,
  targetForConnectionDraft,
  targetWithShellMode,
} from "@overtchat/agent-runtime/runtime/discovery";
import { executeOnHost, type HostTarget } from "@overtchat/agent-runtime/runtime/process";
import { startPi } from "@overtchat/agent-runtime/pi/client";

const MODEL_PROBE_TIMEOUT_MS = 120_000;

// Model discovery stops Pi as soon as it answers. Online, Pi starts refreshing
// expired logins and its model catalog in the background right after startup,
// and stopping it mid-refresh can lose a newly issued login token. Offline, it
// answers from its saved catalog; sessions still start online and refresh it.
export const PI_DISCOVERY_ARGS: readonly string[] = [
  "--offline",
  "--no-skills",
  "--no-prompt-templates",
  "--no-context-files",
];

export async function probePiTarget(
  target: HostTarget,
  executable: string,
): Promise<AgentReadyConnectionProbe> {
  let resolved: { target: HostTarget; shellMode: ConnectorShellMode; version: string } | undefined;
  const failures: string[] = [];
  for (const shellMode of shellModesForTarget(target)) {
    try {
      const resolvedTarget = targetWithShellMode(target, shellMode);
      const result = await executeOnHost(resolvedTarget, { command: executable, args: ["--version"] });
      const version = parseAgentVersion(result.stdout);
      if (!version) throw new Error("Pi returned an invalid version.");
      resolved = { target: resolvedTarget, shellMode, version };
      break;
    } catch (error) {
      failures.push(`${shellMode === "interactive" ? "Interactive login" : "Login"}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (!resolved) throw new Error(`Pi could not be started. ${failures.join(" ")}`);
  const client = startPi(resolved.target, {
    executable,
    noSession: true,
    extraArgs: [...PI_DISCOVERY_ARGS],
  });
  try {
    await client.getState();
    const models = await client.getAvailableModels(MODEL_PROBE_TIMEOUT_MS);
    if (!models.length) throw new Error("Pi is installed, but it did not report any usable models.");
    return { status: "ready", version: resolved.version, models, shellMode: resolved.shellMode };
  } finally {
    await client.stop();
  }
}

export function probePiConnection(draft: AgentConnectionDraft): Promise<AgentConnectionProbe> {
  return probePiTarget(targetForConnectionDraft(draft), draft.executable);
}
