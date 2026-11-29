import { execFile } from "node:child_process";
import {
  HOST_CONNECTOR_INSECURE_HTTP_FLAG,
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

type SshFailure = {
  stderr?: string;
  code?: number | string | null;
  killed?: boolean;
};

/** Resolves when `ssh` exits with 0; rejects with what it wrote to stderr. */
export type RunSsh = (args: string[]) => Promise<void>;

const runSsh: RunSsh = (args) =>
  new Promise((resolve, reject) => {
    execFile(
      "ssh",
      args,
      {
        encoding: "utf8",
        timeout: REMOTE_INSTALL_TIMEOUT_MS,
        maxBuffer: 4 * 1024 * 1024,
      },
      (error, _stdout, stderr) => {
        if (!error) {
          resolve();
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
  });

export function remoteInstallCommand(request: RemoteConnectorInstall): string {
  if (!/^\d+\.\d+\.\d+$/u.test(request.version)) {
    throw new Error("Invalid Host Connector version.");
  }
  // Downloaded whole before any of it runs, so a failed download is the
  // command's failure instead of an empty script that exits with 0.
  const installer = [
    "installer=$(curl --proto '=https' --tlsv1.2 -fsSL",
    `${shellQuote(`https://overtchat.com/install/connector/${request.version}`)})`,
    `&& printf '%s\\n' "$installer" | sh -s --`,
    "--server",
    shellQuote(request.serverUrl),
    "--pair-code",
    shellQuote(request.pairCode),
    "--name",
    shellQuote(request.name),
    ...(request.allowInsecureHttp ? [HOST_CONNECTOR_INSECURE_HTTP_FLAG] : []),
  ].join(" ");
  // The account's login shell may be fish or another shell that is not POSIX.
  return `sh -c ${shellQuote(installer)}`;
}

/**
 * Why the install failed, in the installer's own words. The command line is
 * left out: it carries the pairing code.
 */
function failureMessage(alias: string, failure: SshFailure): string {
  if (failure.killed) {
    return `The Host Connector install on ${alias} did not finish in time.`;
  }
  // What cmd.exe and PowerShell say when asked for `sh`.
  if (/'sh' is not recognized/u.test(failure.stderr ?? "")) {
    return `${alias} runs Windows, where a Host Connector cannot be installed over SSH. It keeps working over SSH.`;
  }
  const lines = (failure.stderr ?? "")
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(-MAX_FAILURE_LINES)
    .join("\n")
    .slice(-MAX_FAILURE_CHARACTERS);
  if (lines) {
    return `The Host Connector install on ${alias} failed:\n${lines}`;
  }
  return failure.code === 255
    ? `Could not reach ${alias} over SSH.`
    : `The Host Connector install on ${alias} failed.`;
}

export async function installConnectorOverSsh(
  request: RemoteConnectorInstall,
  run: RunSsh = runSsh,
): Promise<{ installed: true }> {
  const args = sshCommandArgs(request.sshAlias, remoteInstallCommand(request));
  try {
    await run(args);
  } catch (failure) {
    throw new Error(
      failureMessage(request.sshAlias, (failure ?? {}) as SshFailure),
    );
  }
  return { installed: true };
}
