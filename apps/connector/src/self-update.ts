import { execFile, spawn } from "node:child_process";
import { closeSync, fstatSync, mkdirSync, openSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { isOlderVersion } from "./machine-links.js";
import { shellQuote } from "./ssh.js";

const execFileAsync = promisify(execFile);

/**
 * Only an install made by the release installer on Linux or macOS can replace
 * itself: the installer is what performs the upgrade and rolls it back. The
 * launcher variable alone is not proof, because agents this connector starts
 * inherit it, and one of them may run another connector.
 */
export function canSelfUpdate(
  environment: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  entry: string | undefined = process.argv[1],
  home: string = os.homedir(),
): boolean {
  if (platform !== "linux" && platform !== "darwin") return false;
  if (!environment.OVERTCHAT_CONNECTOR_LAUNCHER || !entry) return false;
  const installed = path.join(home, ".local", "lib", "overtchat", "connector");
  return path.resolve(entry).startsWith(`${installed}${path.sep}`);
}

/** The shell command that upgrades the connector installed on this machine. */
export function selfUpdateCommand(
  version: string,
  environment: NodeJS.ProcessEnv = process.env,
): string {
  const installerFile = environment.OVERTCHAT_CONNECTOR_INSTALLER_FILE;
  if (installerFile) return `sh ${shellQuote(installerFile)} --upgrade`;
  if (!/^\d+\.\d+\.\d+$/u.test(version)) {
    throw new Error("Invalid Host Connector version.");
  }
  return [
    "installer=$(curl --proto '=https' --tlsv1.2 -fsSL",
    `${shellQuote(`https://overtchat.com/install/connector/${version}`)})`,
    `&& printf '%s\\n' "$installer" | sh -s -- --upgrade`,
  ].join(" ");
}

const UPDATE_TIMEOUT_MS = 10 * 60_000;

export type SelfUpdateResult =
  /** Already on the wanted version or a later one: nothing was done. */
  | { status: "current" }
  /** The upgrade stopped and left the installed version running. */
  | { status: "failed"; error: string };

function failure(output: string): SelfUpdateResult {
  const lines = output
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(-8)
    .join("\n")
    .slice(-1_200);
  return {
    status: "failed",
    error: lines
      ? `The Host Connector update failed:\n${lines}`
      : "The Host Connector update failed.",
  };
}

/**
 * Waits for `work`, but no longer than until this connector begins to stop.
 * The upgrade stops the connector, so a wait that outlasted the stop would
 * hold it up until the upgrade gave up on it.
 */
export function untilStopping<T>(
  work: Promise<T>,
  stopping?: AbortSignal,
): Promise<T> {
  if (!stopping) return work;
  return new Promise<T>((resolve, reject) => {
    const fail = () =>
      reject(new Error("The Host Connector is restarting for its update."));
    if (stopping.aborted) {
      fail();
      return;
    }
    stopping.addEventListener("abort", fail, { once: true });
    work.then(
      (value) => {
        stopping.removeEventListener("abort", fail);
        resolve(value);
      },
      (error: unknown) => {
        stopping.removeEventListener("abort", fail);
        reject(error);
      },
    );
  });
}

/**
 * Runs the upgrade outside this connector's service, because the upgrade
 * stops the service and everything that belongs to it. A successful upgrade
 * therefore ends this process before it can answer: the version the restarted
 * connector reports is the proof. Only the other outcomes return.
 *
 * `stopping` fires when this connector begins to stop, which the upgrade
 * itself causes: the wait ends there, without an outcome to report.
 */
export async function runSelfUpdate(
  version: string,
  current: string,
  environment: NodeJS.ProcessEnv = process.env,
  stopping?: AbortSignal,
): Promise<SelfUpdateResult> {
  if (!isOlderVersion(current, version)) return { status: "current" };
  if (!canSelfUpdate(environment)) {
    return { status: "failed", error: "This Host Connector cannot update itself." };
  }
  const command = selfUpdateCommand(version, environment);
  if (process.platform === "linux") {
    const unit = `overtchat-connector-update-${Date.now()}`;
    try {
      // Without --pipe: output held by this process would break the upgrade
      // the moment the service stops. The journal keeps it instead.
      await untilStopping(
        execFileAsync(
          "systemd-run",
          ["--user", "--wait", "--collect", "--quiet", `--unit=${unit}`, "/bin/sh", "-c", command],
          { timeout: UPDATE_TIMEOUT_MS },
        ),
        stopping,
      );
    } catch (error) {
      if (stopping?.aborted) throw error;
      const journal = await execFileAsync(
        "journalctl",
        ["--user", "--unit", unit, "--output", "cat", "--no-pager", "--lines", "20"],
        { timeout: 10_000 },
      ).then(
        ({ stdout }) => stdout,
        () => "",
      );
      return failure(
        journal
          .split(/\r?\n/u)
          .filter((line) => !/^(Started|Stopped) |: Main process exited|: Failed with result/u.test(line))
          .join("\n"),
      );
    }
    return failure("The upgrade ended without restarting the Host Connector.");
  }
  const logDirectory = path.join(os.homedir(), "Library", "Logs", "OvertChat");
  mkdirSync(logDirectory, { recursive: true, mode: 0o700 });
  const logPath = path.join(logDirectory, "connector-update.log");
  const log = openSync(logPath, "a", 0o600);
  const offset = fstatSync(log).size;
  let code: number | null;
  try {
    // Its own session: launchd ends the service's process group on stop.
    const child = spawn("/bin/sh", ["-c", command], {
      detached: true,
      stdio: ["ignore", log, log],
      env: environment,
    });
    child.unref();
    code = await untilStopping(
      new Promise<number | null>((resolve) => {
        const timer = setTimeout(() => resolve(null), UPDATE_TIMEOUT_MS);
        timer.unref();
        child.once("exit", (exitCode) => resolve(exitCode ?? 1));
        child.once("error", () => resolve(1));
      }),
      stopping,
    );
  } finally {
    closeSync(log);
  }
  if (code === null) return failure("The upgrade did not finish in time.");
  const output = readFileSync(logPath).subarray(offset).toString("utf8");
  return failure(
    code === 0
      ? "The upgrade ended without restarting the Host Connector."
      : output,
  );
}
