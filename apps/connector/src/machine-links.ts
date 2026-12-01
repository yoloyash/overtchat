import { spawn, type ChildProcess } from "node:child_process";
import { randomInt } from "node:crypto";
import type {
  AgentDaemonRequest,
  LinkMachineResult,
  MachineLinkState,
} from "@overtchat/agent-bridge";
import {
  installerInvocation,
  runSsh,
  installFailure,
  sshFailureMessage,
  type RunSsh,
  type SshFailure,
} from "./remote-install.js";
import { shellQuote, sshCommandArgs, sshLinkArgs } from "./ssh.js";
import { CONNECTOR_VERSION } from "./version.js";

const PROBE_TIMEOUT_MS = 30_000;
/** A forward that is refused makes `ssh` exit well inside this. */
const LINK_SETTLE_MS = 3_000;
const RETRY_BASE_MS = 1_000;
/**
 * A laptop that wakes up cannot tell this connector it is back, so the wait
 * between attempts stays short enough to go unnoticed.
 */
const RETRY_MAX_MS = 30_000;
const INSTALL_PORT_ATTEMPTS = 3;
/**
 * How long stopping waits for an upgrade running on another machine. Most
 * finish in it; a stop that waited longer would outlast this connector's own
 * upgrade, which gives up on a service that does not stop.
 */
const STOP_WAIT_MS = 8_000;
const REMOTE_CONNECTOR = '"$HOME/.local/bin/overtchat-connector"';

/**
 * Prints one line of JSON about the Host Connector on the machine. A release
 * from before links has no `link-status`; its pairing is then read from its
 * configuration, so a connector that is in use is never mistaken for none.
 */
const PROBE_SCRIPT = [
  `bin=${REMOTE_CONNECTOR}`,
  'config="$HOME/.config/overtchat/connector.json"',
  // A connector registered to start, wherever it keeps its pairing.
  'if [ -f "$HOME/.config/systemd/user/overtchat-connector.service" ] || [ -f "$HOME/Library/LaunchAgents/com.overtchat.connector.plist" ]; then',
  "  echo service=1",
  "fi",
  'if [ ! -x "$bin" ]; then',
  "  printf '{}\\n'",
  'elif ! "$bin" link-status 2>/dev/null; then',
  '  id=""',
  '  if [ -f "$config" ]; then',
  `    id=$(sed -n 's/.*"connectorId"[[:space:]]*:[[:space:]]*"\\([A-Za-z0-9_-]*\\)".*/\\1/p' "$config" | head -n 1)`,
  "  fi",
  `  printf '{"version":"%s","connectorId":"%s"}\\n' "$("$bin" version 2>/dev/null)" "$id"`,
  "fi",
].join("\n");

export type MachineLinkEvent = {
  sshAlias: string;
  state: MachineLinkState;
  error: string | null;
};

type Probe = {
  version: string | null;
  connectorId: string | null;
  /** The server its connector is paired with, when it says. */
  serverUrl: string | null;
  linked: boolean;
  linkPort: number | null;
  /** Whether a connector is registered to start on the machine. */
  service: boolean;
};

type LinkProcess = Pick<ChildProcess, "kill" | "once" | "exitCode"> & {
  stderr: NodeJS.ReadableStream | null;
};

export type MachineLinkDependencies = {
  run: RunSsh;
  spawnLink: (args: string[]) => LinkProcess;
  environment: NodeJS.ProcessEnv;
  version: string;
  sleep: (milliseconds: number, signal: AbortSignal) => Promise<void>;
  settleMs: number;
  stopWaitMs: number;
};

const defaults: MachineLinkDependencies = {
  run: runSsh,
  spawnLink: (args) =>
    spawn("ssh", args, {
      windowsHide: true,
      stdio: ["ignore", "ignore", "pipe"],
    }),
  environment: process.env,
  version: CONNECTOR_VERSION,
  sleep: (milliseconds, signal) =>
    new Promise((resolve) => {
      if (signal.aborted) return resolve();
      const finish = () => {
        clearTimeout(timer);
        signal.removeEventListener("abort", finish);
        resolve();
      };
      const timer = setTimeout(finish, milliseconds);
      signal.addEventListener("abort", finish, { once: true });
    }),
  settleMs: LINK_SETTLE_MS,
  stopWaitMs: STOP_WAIT_MS,
};

/** Where the forwarded port leads: the server as this connector reaches it. */
export function linkTarget(serverUrl: string): { host: string; port: number } {
  const url = new URL(serverUrl);
  return {
    host: url.hostname,
    port: Number(url.port) || (url.protocol === "https:" ? 443 : 80),
  };
}

export function isOlderVersion(installed: string, current: string): boolean {
  const parse = (value: string) =>
    /^(\d+)\.(\d+)\.(\d+)/u.exec(value)?.slice(1).map(Number);
  const left = parse(installed);
  const right = parse(current);
  if (!left || !right) return false;
  for (let index = 0; index < 3; index += 1) {
    if (left[index] !== right[index]) return left[index]! < right[index]!;
  }
  return false;
}

function parseProbe(output: string): Probe {
  const line = output
    .split(/\r?\n/u)
    .map((value) => value.trim())
    .filter((value) => value.startsWith("{"))
    .at(-1);
  let parsed: unknown;
  try {
    parsed = JSON.parse(line ?? "");
  } catch {
    throw new Error("The machine did not answer in the expected form.");
  }
  const read = (key: string) => Reflect.get(parsed as object, key) as unknown;
  const version = read("version");
  const connectorId = read("connectorId");
  const linkPort = read("linkPort");
  const serverUrl = read("serverUrl");
  return {
    version: typeof version === "string" && version ? version : null,
    connectorId:
      typeof connectorId === "string" && connectorId ? connectorId : null,
    serverUrl: typeof serverUrl === "string" && serverUrl ? serverUrl : null,
    linked: read("linked") === true,
    linkPort: typeof linkPort === "number" ? linkPort : null,
    service: /^service=1$/mu.test(output),
  };
}

function sameServer(left: string, right: string): boolean {
  try {
    return new URL(left).href === new URL(right).href;
  } catch {
    return false;
  }
}

function randomLinkPort(): number {
  return randomInt(20_000, 60_000);
}

function forwardRefused(stderr: string): boolean {
  return /remote port forwarding failed/iu.test(stderr);
}

function lastLines(text: string): string {
  return text
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(-4)
    .join("\n")
    .slice(-600);
}

type Link = {
  abort: AbortController;
  /** Ends the current wait so the next attempt starts now. */
  wake: AbortController;
  state: MachineLinkState;
  error: string | null;
  done: Promise<void>;
};

/**
 * Gives SSH machines their own Host Connector and keeps each one's route to
 * the server open: a loopback port on that machine, forwarded over SSH to the
 * server this connector talks to.
 */
export class MachineLinks {
  private readonly links = new Map<string, Link>();
  /** Machines being set up: the install holds their forward until it ends. */
  private readonly installing = new Set<string>();
  /** The links the server last asked for. */
  private wanted = new Set<string>();
  private readonly dependencies: MachineLinkDependencies;
  private stopped = false;

  constructor(
    private readonly serverUrl: string,
    private readonly emit: (event: MachineLinkEvent) => void,
    dependencies: Partial<MachineLinkDependencies> = {},
  ) {
    this.dependencies = { ...defaults, ...dependencies };
  }

  /** Keeps exactly these links, and tries the ones that are down again now. */
  set(aliases: readonly string[]): void {
    if (this.stopped) return;
    const wanted = new Set(aliases);
    this.wanted = wanted;
    for (const [alias, link] of this.links) {
      if (!wanted.has(alias)) {
        this.links.delete(alias);
        link.abort.abort();
      }
    }
    for (const alias of wanted) {
      const link = this.links.get(alias);
      if (!link) {
        // Started when the install ends, once its own forward has closed.
        if (!this.installing.has(alias)) this.start(alias);
        continue;
      }
      // The server asks again whenever it reconnects, having forgotten.
      this.emit({ sshAlias: alias, state: link.state, error: link.error });
      link.wake.abort();
    }
  }

  private start(alias: string): void {
    const link: Link = {
      abort: new AbortController(),
      wake: new AbortController(),
      state: "connecting",
      error: null,
      done: Promise.resolve(),
    };
    this.links.set(alias, link);
    link.done = this.keep(alias, link).catch(() => {});
  }

  private report(
    alias: string,
    link: Link,
    state: MachineLinkState,
    error: string | null = null,
  ): void {
    if (link.abort.signal.aborted) return;
    if (link.state === state && link.error === error) return;
    link.state = state;
    link.error = error;
    this.emit({ sshAlias: alias, state, error });
  }

  private async ssh(
    alias: string,
    command: string,
    options: {
      stdin?: string;
      timeoutMs?: number;
      forward?: number;
      signal?: AbortSignal;
    } = {},
  ): Promise<string> {
    const args = sshCommandArgs(alias, command);
    if (options.forward !== undefined) {
      const { host, port } = linkTarget(this.serverUrl);
      // Before the alias: the forward the pairing request travels through.
      args.splice(
        args.length - 2,
        0,
        // A shared connection would take the forward and keep it afterwards.
        "-o",
        "ControlMaster=no",
        "-o",
        "ControlPath=none",
        "-o",
        "ExitOnForwardFailure=yes",
        "-R",
        `127.0.0.1:${options.forward}:${host}:${port}`,
      );
    }
    return (
      (await this.dependencies.run(args, {
        stdin: options.stdin,
        timeoutMs: options.timeoutMs,
        signal: options.signal,
      })) ?? ""
    );
  }

  private async probe(alias: string, signal?: AbortSignal): Promise<Probe> {
    return parseProbe(
      await this.ssh(alias, `sh -c ${shellQuote(PROBE_SCRIPT)}`, {
        timeoutMs: PROBE_TIMEOUT_MS,
        signal,
      }),
    );
  }

  private async uninstall(alias: string): Promise<void> {
    await this.ssh(
      alias,
      `sh -c ${shellQuote(`[ ! -x ${REMOTE_CONNECTOR} ] || ${REMOTE_CONNECTOR} uninstall`)}`,
      { timeoutMs: 60_000 },
    );
  }

  /** Brings an older connector up to this one's version. Never downgrades. */
  private async upgrade(alias: string, probe: Probe): Promise<Probe> {
    if (
      !probe.version ||
      !isOlderVersion(probe.version, this.dependencies.version)
    ) {
      return probe;
    }
    const { command, stdin } = await installerInvocation(
      this.dependencies.version,
      ["--upgrade"],
      this.dependencies.environment,
    );
    await this.ssh(alias, command, { stdin });
    return this.probe(alias);
  }

  private async keep(alias: string, link: Link): Promise<void> {
    const { signal } = link.abort;
    let attempt = 0;
    let replacePort = false;
    let refusals = 0;
    this.emit({ sshAlias: alias, state: link.state, error: link.error });
    while (!signal.aborted) {
      let retryNow = false;
      try {
        let probe = await this.probe(alias, signal);
        if (signal.aborted) return;
        // Before anything is changed there: a connector that is no link of
        // ours, such as one paired by hand since, is left alone.
        if (!probe.connectorId || !probe.linked) {
          throw new Error(
            `The Host Connector on ${alias} is no longer set up. Remove the machine and add it again.`,
          );
        }
        try {
          probe = await this.upgrade(alias, probe);
        } catch (failure) {
          // An older connector still works; the next attempt upgrades again.
          console.error(
            `Unable to upgrade the Host Connector on ${alias}: ${sshFailureMessage(alias, (failure ?? {}) as SshFailure, "upgrade")}`,
          );
        }
        if (signal.aborted) return;
        let port = probe.linkPort;
        if (port === null || replacePort) {
          port = randomLinkPort();
          await this.ssh(
            alias,
            `sh -c ${shellQuote(`${REMOTE_CONNECTOR} link-port --port ${port}`)}`,
            { timeoutMs: PROBE_TIMEOUT_MS, signal },
          );
          replacePort = false;
        }
        if (signal.aborted) return;
        const { host, port: serverPort } = linkTarget(this.serverUrl);
        const child = this.dependencies.spawnLink(
          sshLinkArgs(alias, port, host, serverPort),
        );
        let stderr = "";
        child.stderr?.on("data", (chunk) => {
          if (stderr.length < 8_192) stderr += String(chunk);
        });
        const exited = new Promise<void>((resolve) => {
          child.once("exit", () => resolve());
          child.once("error", (error) => {
            stderr += String(error);
            resolve();
          });
        });
        const stop = () => child.kill("SIGTERM");
        signal.addEventListener("abort", stop, { once: true });
        try {
          const settled = new AbortController();
          void exited.then(() => settled.abort());
          await this.dependencies.sleep(this.dependencies.settleMs, settled.signal);
          if (!settled.signal.aborted && !signal.aborted) {
            attempt = 0;
            this.report(alias, link, "up");
          }
          await exited;
        } finally {
          signal.removeEventListener("abort", stop);
        }
        if (signal.aborted) return;
        if (forwardRefused(stderr)) {
          // Usually a port still held by a link that dropped without closing.
          replacePort = true;
          refusals += 1;
          retryNow = refusals === 1;
          if (refusals > 1) {
            throw new Error(
              `${alias} refused to forward a port over SSH. Its SSH server may have port forwarding turned off.`,
            );
          }
        } else {
          refusals = 0;
        }
        throw new Error(
          lastLines(stderr) || `The SSH connection to ${alias} closed.`,
        );
      } catch (failure) {
        if (signal.aborted) return;
        const message =
          failure instanceof Error
            ? failure.message
            : sshFailureMessage(alias, (failure ?? {}) as SshFailure, "check");
        // A refused port is replaced at once, which is no outage to report.
        if (!retryNow) this.report(alias, link, "down", message);
      }
      // A port left busy by a link that dropped is replaced at once.
      const delay = retryNow
          ? 0
          : Math.round(
              Math.min(RETRY_BASE_MS * 2 ** Math.min(attempt, 10), RETRY_MAX_MS) *
                (0.5 + Math.random() * 0.5),
            );
      attempt += 1;
      link.wake = new AbortController();
      const wait = new AbortController();
      const finish = () => wait.abort();
      signal.addEventListener("abort", finish, { once: true });
      link.wake.signal.addEventListener("abort", finish, { once: true });
      await this.dependencies.sleep(delay, wait.signal);
      signal.removeEventListener("abort", finish);
      if (signal.aborted) return;
      this.report(alias, link, "connecting");
    }
  }

  private async close(alias: string): Promise<void> {
    const link = this.links.get(alias);
    if (!link) return;
    this.links.delete(alias);
    link.abort.abort();
    await link.done;
  }

  /**
   * Installs a Host Connector on the machine and pairs it through a forwarded
   * port, or reports the connector the machine already has.
   */
  async link(
    request: Extract<AgentDaemonRequest, { type: "link_machine" }>,
  ): Promise<LinkMachineResult> {
    const alias = request.sshAlias;
    await this.close(alias);
    this.installing.add(alias);
    try {
      // A connector the machine already has is left exactly as it is: it may
      // belong to another server, and one of ours is upgraded by its owner.
      const probe = await this.probe(alias);
      if (probe.connectorId) {
        if (
          request.replace !== probe.connectorId ||
          !probe.linked ||
          !probe.serverUrl ||
          !sameServer(probe.serverUrl, this.serverUrl)
        ) {
          return {
            existing: {
              connectorId: probe.connectorId,
              ...(probe.linked ? { linked: true as const } : {}),
            },
          };
        }
        // A link to this server that the server has since forgotten.
        await this.uninstall(alias);
      } else if (probe.service) {
        // Installing would replace a connector that keeps its pairing
        // somewhere else, such as the one of a server on that machine.
        throw new Error(
          `${alias} already runs a Host Connector that keeps its pairing in another place. It keeps working over SSH.`,
        );
      }
      for (let attempt = 1; ; attempt += 1) {
        const port = randomLinkPort();
        const { command, stdin } = await installerInvocation(
          this.dependencies.version,
          [
            "--server",
            shellQuote(this.serverUrl),
            "--pair-code",
            shellQuote(request.pairCode),
            "--name",
            shellQuote(request.name),
            "--link-port",
            String(port),
          ],
          this.dependencies.environment,
        );
        try {
          await this.ssh(alias, command, { stdin, forward: port });
          // Kept from here on, whether or not the server hears of the install.
          this.wanted.add(alias);
          return { installed: true };
        } catch (failure) {
          const stderr = ((failure ?? {}) as SshFailure).stderr ?? "";
          if (!forwardRefused(stderr) || attempt >= INSTALL_PORT_ATTEMPTS) {
            throw failure;
          }
        }
      }
    } catch (failure) {
      if (failure instanceof Error) throw failure;
      throw installFailure(alias, (failure ?? {}) as SshFailure);
    } finally {
      this.installing.delete(alias);
      // Also a link that was closed to look at the machine, and one the
      // server asked for while the install still held the forward.
      if (!this.stopped && this.wanted.has(alias) && !this.links.has(alias)) {
        this.start(alias);
      }
    }
  }

  /**
   * Closes the link; with `uninstall`, removes that machine's connector when
   * it still is the linked one. A connector paired there by hand since, or one
   * of another server, is not ours to remove.
   */
  async unlink(
    alias: string,
    uninstall: boolean,
    connectorId?: string,
  ): Promise<void> {
    this.wanted.delete(alias);
    await this.close(alias);
    if (!uninstall) return;
    try {
      const probe = await this.probe(alias);
      if (
        !probe.linked ||
        (connectorId !== undefined && probe.connectorId !== connectorId)
      ) {
        return;
      }
      await this.uninstall(alias);
    } catch (failure) {
      if (failure instanceof Error) throw failure;
      throw new Error(
        sshFailureMessage(alias, (failure ?? {}) as SshFailure, "removal"),
      );
    }
  }

  async stop(): Promise<void> {
    this.stopped = true;
    const links = [...this.links.values()];
    this.links.clear();
    for (const link of links) link.abort.abort();
    // Only an upgrade on another machine is still running by now. It is not
    // ended here, and not waited for without limit either.
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([
      Promise.all(links.map((link) => link.done)),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, this.dependencies.stopWaitMs);
      }),
    ]);
    clearTimeout(timer);
  }
}
