import { execFile } from "node:child_process";
import { readFile, readdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import type { ConnectorSshHost } from "@overtchat/agent-bridge";
import type { AgentProcessHostLaunch, HostEnvironment } from "@overtchat/agent-runtime";
import { powershellLiteral } from "./powershell.js";

const execFileAsync = promisify(execFile);
const MAX_ALIASES = 128;
const MAX_CONFIG_FILES = 128;
const SAFE_ALIAS = /^(?!-)[a-zA-Z0-9._-]{1,253}$/u;

export function shellQuote(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

/**
 * The launch as a script for sh: enter the folder, apply the launch's own
 * variables and become the command. sh runs it, never the user's shell.
 */
export function buildLaunchScript(launch: AgentProcessHostLaunch): string {
  const env = Object.entries(launch.env ?? {})
    .map(([key, value]) => `${key}=${shellQuote(value)}`)
    .join(" ");
  const command = [launch.command, ...(launch.args ?? [])]
    .map(shellQuote)
    .join(" ");
  const invocation = `${env ? `${env} ` : ""}exec ${command}`;
  return launch.cwd
    ? `cd -- ${shellQuote(launch.cwd)} && ${invocation}`
    : invocation;
}

export function buildSshRemoteCommand(
  launch: AgentProcessHostLaunch,
  processIdentity?: string,
): string {
  // Keep managed ownership visible in argv while shell startup files run,
  // before exec replaces the shell with the final helper command.
  const identity = processIdentity ? `: ${shellQuote(processIdentity)}; ` : "";
  const loginCommand = `${identity}exec 1>&3 3>&-; ${buildLaunchScript(launch)}`;
  const shellFlags =
    launch.shellMode === "interactive" ? "-ilc" : "-lc";
  return `exec "\${SHELL:-/bin/sh}" ${shellFlags} ${shellQuote(loginCommand)} 3>&1 1>&2`;
}

export function sshSpawnArgs(
  alias: string,
  launch: AgentProcessHostLaunch,
): string[] {
  return sshCommandArgs(alias, buildSshRemoteCommand(launch));
}

// Windows OpenSSH cannot multiplex connections. Ignore ControlMaster/ControlPath
// settings copied from a macOS or Linux ~/.ssh/config instead of failing.
function clientOptions(): string[] {
  return process.platform === "win32"
    ? ["-o", "ControlMaster=no", "-o", "ControlPath=none"]
    : [];
}

/** Control commands do not need the user's interactive agent environment. */
export function sshCommandArgs(alias: string, command: string): string[] {
  if (!SAFE_ALIAS.test(alias)) throw new Error("Invalid SSH host alias.");
  return [
    ...clientOptions(),
    "-T",
    "-o",
    "BatchMode=yes",
    "-o",
    "ConnectTimeout=10",
    alias,
    command,
  ];
}

export function sshTerminalArgs(alias: string, cwd: string, platform: HostEnvironment["platform"] = "posix"): string[] {
  if (!SAFE_ALIAS.test(alias)) throw new Error("Invalid SSH host alias.");
  // EncodedCommand crosses either cmd.exe or PowerShell without interpreting
  // workspace characters as shell syntax. NoExit leaves an interactive shell.
  const windowsSetup = `try { Set-Location -LiteralPath ${powershellLiteral(cwd)} -ErrorAction Stop } catch { [Console]::Error.WriteLine($_.Exception.Message); exit 1 }`;
  const remote = platform === "win32"
    ? `powershell.exe -NoLogo -NoExit -OutputFormat Text -EncodedCommand ${Buffer.from(windowsSetup, "utf16le").toString("base64")}`
    : [
    `cd -- ${shellQuote(cwd)}`,
    'exec "${SHELL:-/bin/sh}" -il',
  ].join(" && ");
  return [
    ...clientOptions(),
    "-tt",
    "-o",
    "BatchMode=yes",
    "-o",
    "ConnectTimeout=10",
    alias,
    remote,
  ];
}

export function sshTunnelArgs(
  alias: string,
  localPort: number,
  remotePort: number,
): string[] {
  if (!SAFE_ALIAS.test(alias)) throw new Error("Invalid SSH host alias.");
  for (const port of [localPort, remotePort]) {
    if (!Number.isInteger(port) || port < 1 || port > 65_535) {
      throw new Error("Invalid SSH tunnel port.");
    }
  }
  return [
    ...clientOptions(),
    "-N",
    "-T",
    "-o",
    "BatchMode=yes",
    "-o",
    "ConnectTimeout=10",
    "-o",
    "ExitOnForwardFailure=yes",
    "-L",
    `127.0.0.1:${localPort}:127.0.0.1:${remotePort}`,
    alias,
  ];
}

/**
 * A connection of its own that forwards a loopback port on the other machine
 * to `host:port` as seen from here, and ends when either side goes quiet.
 */
export function sshLinkArgs(
  alias: string,
  remotePort: number,
  host: string,
  port: number,
): string[] {
  if (!SAFE_ALIAS.test(alias)) throw new Error("Invalid SSH host alias.");
  for (const value of [remotePort, port]) {
    if (!Number.isInteger(value) || value < 1 || value > 65_535) {
      throw new Error("Invalid SSH link port.");
    }
  }
  if (!/^(?!-)[a-zA-Z0-9._:[\]-]{1,255}$/u.test(host)) {
    throw new Error("Invalid SSH link host.");
  }
  return [
    // A shared connection would take the forward and outlive this process.
    "-o",
    "ControlMaster=no",
    "-o",
    "ControlPath=none",
    "-N",
    "-T",
    "-o",
    "BatchMode=yes",
    "-o",
    "ConnectTimeout=10",
    "-o",
    "ExitOnForwardFailure=yes",
    "-o",
    "ServerAliveInterval=15",
    "-o",
    "ServerAliveCountMax=3",
    "-R",
    `127.0.0.1:${remotePort}:${host}:${port}`,
    alias,
  ];
}

function stripComment(line: string): string {
  let quote: "'" | '"' | null = null;
  for (let index = 0; index < line.length; index++) {
    const character = line[index];
    if ((character === "'" || character === '"') && line[index - 1] !== "\\") {
      quote = quote === character ? null : quote ?? character;
    }
    if (character === "#" && quote === null) return line.slice(0, index);
  }
  return line;
}

function unquote(value: string): string {
  return value.replace(/^(['"])(.*)\1$/u, "$2");
}

function expandHome(value: string): string {
  if (value === "~") return os.homedir();
  if (value.startsWith("~/")) return path.join(os.homedir(), value.slice(2));
  return value;
}

function globExpression(value: string): RegExp {
  const escaped = value.replace(/[.+^${}()|\\]/gu, "\\$&");
  return new RegExp(
    `^${escaped.replaceAll("*", ".*").replaceAll("?", ".")}$`,
    "u",
  );
}

async function expandInclude(
  rawPattern: string,
  relativeTo: string,
): Promise<string[]> {
  const expanded = expandHome(unquote(rawPattern));
  const absolute = path.isAbsolute(expanded)
    ? expanded
    : path.resolve(relativeTo, expanded);
  if (!/[*?]/u.test(absolute)) return [absolute];
  const directory = path.dirname(absolute);
  if (/[*?]/u.test(directory)) return [];
  const expression = globExpression(path.basename(absolute));
  try {
    return (await readdir(directory))
      .filter((entry) => expression.test(entry))
      .sort()
      .map((entry) => path.join(directory, entry));
  } catch {
    return [];
  }
}

async function collectAliases(
  configPath: string,
  state: { files: Set<string>; aliases: Set<string> },
): Promise<void> {
  if (
    state.files.has(configPath) ||
    state.files.size >= MAX_CONFIG_FILES ||
    state.aliases.size >= MAX_ALIASES
  ) {
    return;
  }
  state.files.add(configPath);
  let config: string;
  try {
    config = await readFile(configPath, "utf8");
  } catch {
    return;
  }
  for (const rawLine of config.split(/\r?\n/u)) {
    const line = stripComment(rawLine).trim();
    if (!line) continue;
    const include = /^include(?:\s+|=)(.+)$/iu.exec(line);
    if (include) {
      for (const pattern of include[1].trim().split(/\s+/u)) {
        for (const included of await expandInclude(
          pattern,
          path.dirname(configPath),
        )) {
          await collectAliases(included, state);
        }
      }
      continue;
    }
    const host = /^host(?:\s+|=)(.+)$/iu.exec(line);
    if (!host) continue;
    for (const rawAlias of host[1].trim().split(/\s+/u)) {
      const alias = unquote(rawAlias);
      if (SAFE_ALIAS.test(alias) && !/[*?!]/u.test(alias)) {
        state.aliases.add(alias);
        if (state.aliases.size >= MAX_ALIASES) return;
      }
    }
  }
}

export function parseSshExpansion(
  alias: string,
  output: string,
): ConnectorSshHost | null {
  const values = new Map<string, string>();
  for (const line of output.split(/\r?\n/u)) {
    const match = /^(\S+)\s+(.+)$/u.exec(line.trim());
    const key = match?.[1].toLowerCase();
    if (match && key && !values.has(key)) values.set(key, match[2].trim());
  }
  const hostname = values.get("hostname");
  const username = values.get("user");
  const port = Number(values.get("port"));
  if (
    !hostname ||
    !username ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65_535
  ) {
    return null;
  }
  return { alias, hostname, username, port };
}

export async function listSshHosts(): Promise<ConnectorSshHost[]> {
  const state = { files: new Set<string>(), aliases: new Set<string>() };
  await collectAliases(path.join(os.homedir(), ".ssh", "config"), state);
  const hosts = await Promise.all(
    [...state.aliases].map(async (alias) => {
      try {
        const { stdout } = await execFileAsync("ssh", ["-G", alias], {
          encoding: "utf8",
          timeout: 5_000,
          maxBuffer: 512 * 1024,
        });
        return parseSshExpansion(alias, stdout);
      } catch {
        return null;
      }
    }),
  );
  return hosts.filter((host): host is ConnectorSshHost => host !== null);
}
