import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import net from "node:net";
import type { ConnectorTarget } from "@overtchat/agent-bridge";
import type {
  AgentProcess,
  AgentProcessHostLaunch,
  AgentTcpTunnel,
  HostTarget,
} from "@overtchat/agent-runtime";
import { buildLaunchScript, sshSpawnArgs, sshTunnelArgs } from "./ssh.js";
import { ManagedProcesses } from "./managed-processes.js";
import { HostEnvironments } from "./host-environment.js";
import { LoginShellEnvironments } from "./login-shell-env.js";
import { deferredProcess } from "./deferred-process.js";
import {
  windowsHelperCommand,
  windowsHelperInput,
  windowsInputChannel,
} from "./windows-helper.js";
import { sshCommandArgs } from "./ssh.js";

const TUNNEL_START_TIMEOUT_MS = 10_000;

function availableLoopbackPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close((error) => {
        if (error) reject(error);
        else if (!port)
          reject(new Error("Unable to allocate a loopback port."));
        else resolve(port);
      });
    });
  });
}

function waitForLoopbackPort(
  port: number,
  child: ChildProcessWithoutNullStreams,
): Promise<void> {
  const deadline = Date.now() + TUNNEL_START_TIMEOUT_MS;
  return new Promise((resolve, reject) => {
    let settled = false;
    let stderr = "";
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      child.removeListener("exit", exited);
      if (error) reject(error);
      else resolve();
    };
    const exited = (code: number | null) =>
      finish(
        new Error(
          stderr.trim() ||
            `SSH TCP tunnel exited before it became ready (code ${code ?? "unknown"}).`,
        ),
      );
    child.once("exit", exited);
    child.stderr.on("data", (chunk) => {
      if (stderr.length < 8_192) stderr += chunk.toString();
    });
    const attempt = () => {
      if (settled) return;
      const socket = net.createConnection({ host: "127.0.0.1", port });
      socket.unref();
      socket.once("connect", () => {
        socket.destroy();
        finish();
      });
      socket.once("error", () => {
        socket.destroy();
        if (Date.now() >= deadline) {
          finish(new Error("Timed out waiting for the SSH TCP tunnel."));
          return;
        }
        setTimeout(attempt, 50).unref();
      });
    };
    attempt();
  });
}

function killProcessTree(
  child: ChildProcessWithoutNullStreams,
  signal: NodeJS.Signals,
): boolean {
  if (process.platform !== "win32" && child.pid) {
    try {
      process.kill(-child.pid, signal);
      return true;
    } catch {
      // Fall back to the direct child when its process group is already gone.
    }
  }
  if (child.exitCode !== null || child.signalCode !== null) return false;
  return child.kill(signal);
}

function targetForSpawn(target: HostTarget): ConnectorTarget {
  return target.transport === "local"
    ? { transport: "local" }
    : { transport: "ssh", alias: target.alias };
}

export class ConnectorProcessHost {
  private readonly processes = new Set<ChildProcessWithoutNullStreams>();
  private readonly cleanups = new Map<
    ChildProcessWithoutNullStreams,
    Promise<void>
  >();
  private readonly starts = new Set<Promise<AgentProcess>>();
  private readonly managed: ManagedProcesses;
  private readonly environments = new HostEnvironments();
  inspectEnvironment = this.environments.inspect;
  private readonly loginEnvironments = new LoginShellEnvironments();
  refreshEnvironment = (target: HostTarget): void => {
    this.environments.invalidate(target);
    if (target.transport === "local") this.loginEnvironments.invalidate();
  };
  private stopped = false;
  private stopPromise?: Promise<void>;

  constructor(processDirectory?: string) {
    this.managed = new ManagedProcesses(processDirectory, {
      isWindows: async (target, signal) =>
        (await this.inspectEnvironment(target, signal)).platform === "win32",
      spawnGate: async (target, launch, id) => {
        const environment = await this.inspectEnvironment(target);
        if (!environment.node)
          throw new Error(
            "Node.js is not available on the Windows host. Install Node.js 22 or newer. For SSH hosts, OVERTCHAT_SSH_NODE_PATHS can map the alias to node.exe.",
          );
        if (Number(environment.nodeVersion?.match(/^v(\d+)\./u)?.[1] ?? 0) < 22)
          throw new Error(
            "Windows agent execution requires Node.js 22 or newer.",
          );
        return this.spawnChild(target, launch, {
          command: windowsHelperCommand(
            environment.node,
            `overtchat-managed-${id}`,
          ),
          input: windowsHelperInput(launch, id),
          gate: id,
        });
      },
    });
  }

  startRecovery(): void {
    this.managed.startRecovery();
  }

  reap(): Promise<void> {
    return this.managed.reap();
  }

  spawnManaged = (
    target: HostTarget,
    launch: AgentProcessHostLaunch,
  ): Promise<AgentProcess> => {
    if (this.stopped)
      return Promise.reject(new Error("The process host is stopped."));
    // Read first: the managed startup deadline covers the gate, not the
    // user's startup files.
    const environment =
      target.transport === "local" && process.platform !== "win32"
        ? this.loginEnvironments.read(launch.shellMode)
        : Promise.resolve();
    const start = environment
      .then(() => this.managed.spawn(target, launch, this.spawn))
      .then(async (child) => {
        if (this.stopped) {
          await child.terminate?.();
          throw new Error("The process host stopped during launch.");
        }
        return child;
      });
    this.starts.add(start);
    void start.then(
      () => this.starts.delete(start),
      () => this.starts.delete(start),
    );
    return start;
  };

  private cleanup(child: ChildProcessWithoutNullStreams): Promise<void> {
    const existing = this.cleanups.get(child);
    if (existing) return existing;
    if (!killProcessTree(child, "SIGTERM")) {
      this.processes.delete(child);
      return Promise.resolve();
    }
    const cleanup = new Promise<void>((resolve) => {
      // Parent exit is not evidence that its process group is empty. Keep
      // escalation alive even after the direct child has been reaped.
      setTimeout(() => {
        killProcessTree(child, "SIGKILL");
        this.processes.delete(child);
        this.cleanups.delete(child);
        resolve();
      }, 1_000);
    });
    this.cleanups.set(child, cleanup);
    return cleanup;
  }

  spawn = (
    target: HostTarget,
    launch: AgentProcessHostLaunch,
  ): AgentProcess => {
    if (this.stopped) throw new Error("The process host is stopped.");
    const local = target.transport === "local" && process.platform !== "win32";
    return deferredProcess((signal) => {
      const start = (
        local
          ? // The user's shell is only asked for its environment. sh starts
            // the command, so a shell that is not a POSIX one works too.
            this.loginEnvironments.read(launch.shellMode).then((env) => {
              signal.throwIfAborted();
              if (this.stopped) throw new Error("The process host is stopped.");
              return this.spawnChild(target, launch, undefined, env);
            })
          : this.inspectEnvironment(target, signal).then((environment) => {
              signal.throwIfAborted();
              if (this.stopped) throw new Error("The process host is stopped.");
              return environment.platform === "win32"
                ? this.managed.spawn(target, launch, this.spawn)
                : this.spawnChild(target, launch);
            })
      );
      this.starts.add(start);
      void start.then(
        () => this.starts.delete(start),
        () => this.starts.delete(start),
      );
      return start;
    });
  };

  private spawnChild(
    target: HostTarget,
    launch: AgentProcessHostLaunch,
    windows?: { command: string; input: string; gate: string },
    loginEnvironment?: NodeJS.ProcessEnv,
  ): AgentProcess {
    if (this.stopped) throw new Error("The process host is stopped.");
    const connectorTarget = targetForSpawn(target);
    const child =
      connectorTarget.transport === "local"
        ? spawn(
            windows ? "cmd.exe" : "/bin/sh",
            windows
              ? ["/d", "/s", "/c", windows.command]
              : ["-c", buildLaunchScript(launch)],
            {
              env: loginEnvironment ?? process.env,
              windowsHide: true,
              detached: process.platform !== "win32",
              stdio: ["pipe", "pipe", "pipe"],
            },
          )
        : spawn(
            "ssh",
            windows
              ? sshCommandArgs(connectorTarget.alias, windows.command)
              : sshSpawnArgs(connectorTarget.alias, launch),
            {
              detached: process.platform !== "win32",
              windowsHide: true,
              stdio: ["pipe", "pipe", "pipe"],
            },
          );
    if (windows) {
      child.stdin.on("error", () => {});
      child.stdin.write(windows.input);
    }
    this.processes.add(child);
    child.once("exit", () => {
      void this.cleanup(child);
    });
    child.once("error", () => this.processes.delete(child));

    let settled = false;
    let settle: (value: Awaited<AgentProcess["exit"]>) => void = () => {};
    const exit = new Promise<Awaited<AgentProcess["exit"]>>((resolve) => {
      settle = resolve;
    });
    const finish = (
      code: number | null,
      signal: NodeJS.Signals | null,
      error?: Error,
    ) => {
      if (settled) return;
      settled = true;
      settle({ code, signal, ...(error ? { error } : {}) });
    };
    child.once("error", (error) => finish(null, null, error));
    child.once("close", (code, signal) => finish(code, signal));

    return {
      stdin: windows ? windowsInputChannel(child, windows.gate) : child.stdin,
      stdout: child.stdout,
      stderr: child.stderr,
      exit,
      kill: (signal = "SIGTERM") => killProcessTree(child, signal),
    };
  }

  openTcpTunnel = async (
    target: Extract<HostTarget, { transport: "ssh" }>,
    remotePort: number,
  ): Promise<AgentTcpTunnel> => {
    if (this.stopped) throw new Error("The process host is stopped.");
    const localPort = await availableLoopbackPort();
    if (this.stopped) throw new Error("The process host is stopped.");
    const child = spawn(
      "ssh",
      sshTunnelArgs(target.alias, localPort, remotePort),
      {
        detached: process.platform !== "win32",
        windowsHide: true,
        stdio: ["pipe", "pipe", "pipe"],
      },
    );
    this.processes.add(child);
    child.once("exit", () => {
      void this.cleanup(child);
    });
    child.once("error", () => this.processes.delete(child));
    try {
      await waitForLoopbackPort(localPort, child);
    } catch (error) {
      await this.cleanup(child);
      throw error;
    }
    let closePromise: Promise<void> | null = null;
    return {
      url: `http://127.0.0.1:${localPort}`,
      close: () => {
        if (closePromise) return closePromise;
        closePromise = this.cleanup(child);
        return closePromise;
      },
    };
  };

  stop(): Promise<void> {
    if (this.stopPromise) return this.stopPromise;
    this.stopped = true;
    this.loginEnvironments.stop();
    this.stopPromise = (async () => {
      await Promise.allSettled([...this.starts]);
      await this.managed.stop();
      await Promise.all(
        [...this.processes].map((child) => this.cleanup(child)),
      );
    })();
    return this.stopPromise;
  }
}
