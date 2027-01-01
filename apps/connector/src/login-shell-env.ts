import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import path from "node:path";
import type { ConnectorShellMode } from "@overtchat/agent-bridge";
import { shellQuote } from "./ssh.js";

const READ_TIMEOUT_MS = 15_000;
const CACHE_MS = 60_000;
const MAX_OUTPUT_BYTES = 4 * 1024 * 1024;
const DIAGNOSTIC_LIMIT = 500;

type ShellRead = { args: string[]; argv0?: string };

/**
 * How the user's shell is asked to report its environment once its startup
 * files are done. Except in xonsh, which prints it itself, the command is this
 * connector's own Node and its arguments, so nothing in it depends on the
 * shell being a POSIX one.
 */
export function loginShellRead(
  shell: string,
  mode: ConnectorShellMode,
  mark: string,
  node = process.execPath,
): ShellRead {
  const name = path.basename(shell);
  const print = `"${mark}" + JSON.stringify(process.env) + "${mark}"`;
  const flags = mode === "interactive" ? ["-i", "-l", "-c"] : ["-l", "-c"];
  if (name === "nu") return { args: [...flags, `^'${node}' -p '${print}'`] };
  if (name === "xonsh") {
    // xonsh keeps what its run control file sets apart from os.environ.
    return {
      args: [
        ...flags,
        `import json; print("${mark}" + json.dumps(__xonsh__.env.detype()) + "${mark}")`,
      ],
    };
  }
  const command = `${shellQuote(node)} -p '${print}'`;
  // csh has no -l beside other flags; a leading dash in argv[0] is its login form.
  if (name === "tcsh" || name === "csh") {
    return mode === "interactive"
      ? { args: ["-ic", command] }
      : { args: ["-c", command], argv0: `-${name}` };
  }
  return { args: [...flags, command] };
}

function diagnostic(output: string): string {
  const text = output.trim();
  if (!text) return "";
  return `: ${text.length > DIAGNOSTIC_LIMIT ? `…${text.slice(-DIAGNOSTIC_LIMIT)}` : text}`;
}

export type LoginShellReadOptions = {
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
  /** Stops the shell and everything its startup files started. */
  signal?: AbortSignal;
};

/**
 * The environment the user's shell ends up with after its startup files.
 * Whatever those files print is ignored; the environment is the text between
 * two marks only this read knows.
 */
export function readLoginShellEnvironment(
  mode: ConnectorShellMode,
  options: LoginShellReadOptions = {},
): Promise<NodeJS.ProcessEnv> {
  const env = options.env ?? process.env;
  const timeoutMs = options.timeoutMs ?? READ_TIMEOUT_MS;
  const shell = env.SHELL?.trim() || "/bin/sh";
  const mark = randomBytes(8).toString("hex");
  const read = loginShellRead(shell, mode, mark);
  const reported = new RegExp(`${mark}(\\{.*?\\})${mark}`, "su");
  return new Promise((resolve, reject) => {
    options.signal?.throwIfAborted();
    const child = spawn(shell, read.args, {
      ...(read.argv0 ? { argv0: read.argv0 } : {}),
      env,
      // Its own group: no job control from an inherited terminal, and the
      // whole of it can be stopped when the startup files hang.
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let bytes = 0;
    let settled = false;
    const stop = () => {
      child.stdout.destroy();
      child.stderr.destroy();
      if (child.exitCode !== null || child.signalCode !== null || !child.pid)
        return;
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch {
        // The group is already gone.
      }
    };
    const aborted = () => fail("The connector is stopping.");
    const finish = () => {
      settled = true;
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", aborted);
      stop();
    };
    const fail = (message: string) => {
      if (settled) return;
      finish();
      reject(new Error(message));
    };
    options.signal?.addEventListener("abort", aborted, { once: true });
    const timer = setTimeout(
      () =>
        fail(
          `${shell} did not finish its startup files within ${Math.round(timeoutMs / 1000)} seconds${diagnostic(stderr)}`,
        ),
      timeoutMs,
    );
    child.once("error", (error) =>
      fail(`Unable to start ${shell}: ${error.message}`),
    );
    child.stderr.on("data", (chunk: Buffer) => {
      if (stderr.length < 64 * 1024) stderr += chunk.toString();
    });
    child.stdout.on("data", (chunk: Buffer) => {
      if (settled) return;
      bytes += chunk.length;
      if (bytes > MAX_OUTPUT_BYTES) {
        fail(`${shell} printed too much while starting.`);
        return;
      }
      stdout += chunk.toString();
      const match = reported.exec(stdout);
      if (!match) return;
      let parsed: unknown;
      try {
        parsed = JSON.parse(match[1]);
      } catch {
        fail(`${shell} reported an environment that could not be read.`);
        return;
      }
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        fail(`${shell} reported an environment that could not be read.`);
        return;
      }
      // The environment is complete. A job the startup files left running may
      // hold the pipes open for good, so the shell is not waited for.
      finish();
      resolve(
        Object.fromEntries(
          Object.entries(parsed).filter(
            (entry): entry is [string, string] =>
              typeof entry[1] === "string" &&
              // The shell's note of the last program it ran: this read.
              entry[0] !== "_",
          ),
        ),
      );
    });
    child.once("close", (code, signal) =>
      fail(
        `${shell} did not report its environment (${signal ?? `exit ${code ?? "unknown"}`})${diagnostic(stderr)}`,
      ),
    );
  });
}

/**
 * The environment local agents and helpers start with, per shell mode. Each
 * read is reused for a minute, so a burst of launches runs the startup files
 * once while a connector that stays up for weeks still follows edits to them.
 * A failed read is not kept; the launch that needed it reports why.
 */
export class LoginShellEnvironments {
  private readonly cache = new Map<
    ConnectorShellMode,
    { expires: number; value: Promise<NodeJS.ProcessEnv> }
  >();
  private readonly stopping = new AbortController();

  constructor(
    private readonly readEnvironment: (
      mode: ConnectorShellMode,
      options: LoginShellReadOptions,
    ) => Promise<NodeJS.ProcessEnv> = readLoginShellEnvironment,
  ) {}

  invalidate(): void {
    this.cache.clear();
  }

  /** Ends reads still under way; the launches waiting on them fail. */
  stop(): void {
    this.stopping.abort();
  }

  read = (mode: ConnectorShellMode): Promise<NodeJS.ProcessEnv> => {
    const existing = this.cache.get(mode);
    if (existing && existing.expires > Date.now()) return existing.value;
    const value = Promise.resolve()
      .then(() => this.readEnvironment(mode, { signal: this.stopping.signal }))
      .catch((error: unknown) => {
        if (this.cache.get(mode)?.value === value) this.cache.delete(mode);
        throw error;
      });
    this.cache.set(mode, { expires: Date.now() + CACHE_MS, value });
    return value;
  };
}
