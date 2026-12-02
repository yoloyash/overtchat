import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import {
  HOST_CONNECTOR_INSECURE_HTTP_FLAG,
  HostConnectorRequestError,
  MACHINE_UNSUPPORTED,
  type AgentDaemonRequest,
} from "@overtchat/agent-bridge";
import { shellQuote, sshCommandArgs } from "./ssh.js";

/** Long enough to download the release on a slow link. */
export const REMOTE_INSTALL_TIMEOUT_MS = 10 * 60_000;
const MAX_FAILURE_LINES = 8;
const MAX_FAILURE_CHARACTERS = 1_200;

export type RemoteConnectorInstall = Extract<
  AgentDaemonRequest,
  { type: "install_connector" }
>;

export type SshFailure = {
  stderr?: string;
  code?: number | string | null;
  killed?: boolean;
};

export type SshRunOptions = {
  /** Written to the remote command's standard input. */
  stdin?: string;
  timeoutMs?: number;
  /** Ends the command early; it then rejects like any other failure. */
  signal?: AbortSignal;
};

/** Resolves with stdout when `ssh` exits with 0; rejects with its stderr. */
export type RunSsh = (
  args: string[],
  options?: SshRunOptions,
) => Promise<string | void>;

export const runSsh: RunSsh = (args, options = {}) =>
  new Promise((resolve, reject) => {
    const child = execFile(
      "ssh",
      args,
      {
        encoding: "utf8",
        timeout: options.timeoutMs ?? REMOTE_INSTALL_TIMEOUT_MS,
        maxBuffer: 4 * 1024 * 1024,
        signal: options.signal,
      },
      (error, stdout, stderr) => {
        if (!error) {
          resolve(stdout);
          return;
        }
        const failure: SshFailure = {
          stderr,
          code: error.code,
          killed: error.killed,
        };
        reject(failure);
      },
    );
    child.stdin?.on("error", () => {});
    child.stdin?.end(options.stdin ?? "");
  });

/**
 * The remote command that runs the release installer with `args`, and what to
 * write to its standard input.
 *
 * Two environment variables of this connector replace the downloads, for a
 * machine that cannot reach the release or to try an unreleased build:
 * `OVERTCHAT_CONNECTOR_INSTALLER_FILE` is an installer on this machine that is
 * sent over SSH, and `OVERTCHAT_CONNECTOR_RELEASE_DIRECTORY` is a directory on
 * the other machine that already holds the release files.
 */
export async function installerInvocation(
  version: string,
  args: string[],
  environment: NodeJS.ProcessEnv = process.env,
): Promise<{ command: string; stdin?: string }> {
  const releaseDirectory = environment.OVERTCHAT_CONNECTOR_RELEASE_DIRECTORY;
  const shell = [
    ...(releaseDirectory
      ? [`OVERTCHAT_CONNECTOR_RELEASE_DIRECTORY=${shellQuote(releaseDirectory)}`]
      : []),
    "sh -s --",
    ...args,
  ].join(" ");
  const installerFile = environment.OVERTCHAT_CONNECTOR_INSTALLER_FILE;
  if (installerFile) {
    return {
      command: `sh -c ${shellQuote(shell)}`,
      stdin: await readFile(installerFile, "utf8"),
    };
  }
  return { command: downloadedInstallerCommand(version, shell) };
}

function downloadedInstallerCommand(version: string, shell: string): string {
  if (!/^\d+\.\d+\.\d+$/u.test(version)) {
    throw new Error("Invalid Host Connector version.");
  }
  // Downloaded whole before any of it runs, so a failed download is the
  // command's failure instead of an empty script that exits with 0.
  const installer = [
    "installer=$(curl --proto '=https' --tlsv1.2 -fsSL",
    `${shellQuote(`https://overtchat.com/install/connector/${version}`)})`,
    `&& printf '%s\\n' "$installer" | ${shell}`,
  ].join(" ");
  // The account's login shell may be fish or another shell that is not POSIX.
  return `sh -c ${shellQuote(installer)}`;
}

export function remoteInstallCommand(request: RemoteConnectorInstall): string {
  return downloadedInstallerCommand(
    request.version,
    ["sh -s --", ...pairingArguments(request)].join(" "),
  );
}

function pairingArguments(request: RemoteConnectorInstall): string[] {
  return [
    "--server",
    shellQuote(request.serverUrl),
    "--pair-code",
    shellQuote(request.pairCode),
    "--name",
    shellQuote(request.name),
    ...(request.allowInsecureHttp ? [HOST_CONNECTOR_INSECURE_HTTP_FLAG] : []),
  ];
}

/**
 * Why the install failed, in the installer's own words. The command line is
 * left out: it carries the pairing code.
 */
/** What cmd.exe and PowerShell say when asked for `sh`. */
function runsWindows(failure: SshFailure): boolean {
  return /'sh' is not recognized/u.test(failure.stderr ?? "");
}

/**
 * Why an install could not be done. One that no command run by hand would
 * get past either says so, for the server to offer none.
 */
export function installFailure(alias: string, failure: SshFailure): Error {
  return new HostConnectorRequestError(
    sshFailureMessage(alias, failure),
    runsWindows(failure) ? MACHINE_UNSUPPORTED : undefined,
  );
}

export function sshFailureMessage(
  alias: string,
  failure: SshFailure,
  /** What was being done to the connector on that machine. */
  task: "install" | "upgrade" | "removal" | "check" = "install",
): string {
  if (failure.killed) {
    return `The Host Connector ${task} on ${alias} did not finish in time.`;
  }
  if (runsWindows(failure)) {
    return `${alias} runs Windows, where a Host Connector cannot be installed yet. It keeps working over SSH.`;
  }
  const lines = (failure.stderr ?? "")
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(-MAX_FAILURE_LINES)
    .join("\n")
    .slice(-MAX_FAILURE_CHARACTERS);
  if (lines) {
    return `The Host Connector ${task} on ${alias} failed:\n${lines}`;
  }
  return failure.code === 255
    ? `Could not reach ${alias} over SSH.`
    : `The Host Connector ${task} on ${alias} failed.`;
}

export async function installConnectorOverSsh(
  request: RemoteConnectorInstall,
  run: RunSsh = runSsh,
  environment: NodeJS.ProcessEnv = process.env,
): Promise<{ installed: true }> {
  const { command, stdin } = await installerInvocation(
    request.version,
    pairingArguments(request),
    environment,
  );
  const args = sshCommandArgs(request.sshAlias, command);
  try {
    await run(args, { stdin });
  } catch (failure) {
    throw installFailure(request.sshAlias, (failure ?? {}) as SshFailure);
  }
  return { installed: true };
}
