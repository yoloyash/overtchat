import { existsSync } from "node:fs";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  LoginShellEnvironments,
  loginShellRead,
  readLoginShellEnvironment,
} from "./login-shell-env.js";

const directories: string[] = [];
afterEach(async () => {
  vi.useRealTimers();
  for (const directory of directories.splice(0))
    await rm(directory, { recursive: true, force: true });
});

async function temporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(path.join(os.tmpdir(), "overtchat-shell-"));
  directories.push(directory);
  return directory;
}

/** A stand-in shell: `body` plays the startup files, then sh runs the command. */
async function fakeShell(body: string[], run = true): Promise<string> {
  const shell = path.join(await temporaryDirectory(), "shell");
  await writeFile(
    shell,
    ["#!/bin/sh", ...body, ...(run ? ['exec /bin/sh "$@"'] : [])].join("\n"),
    { mode: 0o700 },
  );
  return shell;
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

describe("asking a shell for its environment", () => {
  it("gives sh-like shells and fish one plain command", () => {
    for (const shell of ["/bin/zsh", "/usr/bin/fish", "/bin/bash", "/bin/sh"]) {
      expect(loginShellRead(shell, "interactive", "MARK", "/opt/node")).toEqual({
        args: [
          "-i",
          "-l",
          "-c",
          `'/opt/node' -p '"MARK" + JSON.stringify(process.env) + "MARK"'`,
        ],
      });
      expect(loginShellRead(shell, "login", "MARK", "/opt/node").args).toEqual([
        "-l",
        "-c",
        expect.any(String),
      ]);
    }
  });

  it("never hands the shell a redirection, a variable or a second command", () => {
    const { args } = loginShellRead("/usr/bin/fish", "interactive", "MARK");
    expect(args.at(-1)).not.toMatch(/[;&|<>$`]|\bexec\b/u);
  });

  it("uses each other shell's own way to run a program at login", () => {
    expect(loginShellRead("/bin/tcsh", "interactive", "M", "/n")).toEqual({
      args: ["-ic", `'/n' -p '"M" + JSON.stringify(process.env) + "M"'`],
    });
    expect(loginShellRead("/bin/tcsh", "login", "M", "/n")).toEqual({
      args: ["-c", `'/n' -p '"M" + JSON.stringify(process.env) + "M"'`],
      argv0: "-tcsh",
    });
    expect(loginShellRead("/usr/bin/nu", "login", "M", "/n").args).toEqual([
      "-l",
      "-c",
      `^'/n' -p '"M" + JSON.stringify(process.env) + "M"'`,
    ]);
    expect(loginShellRead("/usr/bin/xonsh", "login", "M").args.at(-1)).toBe(
      'import json; print("M" + json.dumps(__xonsh__.env.detype()) + "M")',
    );
  });
});

describe("reading the login shell environment", () => {
  it("returns what the startup files set and ignores what they print", async () => {
    const shell = await fakeShell([
      "echo 'Welcome back!'",
      // A profile that echoes each command prints the marks without a value.
      'printf "%s\\n" "$@"',
      "export FROM_PROFILE='set by the profile'",
      "echo 'more noise' >&2",
    ]);
    const env = await readLoginShellEnvironment("login", {
      env: { ...process.env, SHELL: shell, INHERITED: "yes" },
    });
    expect(env.FROM_PROFILE).toBe("set by the profile");
    expect(env.INHERITED).toBe("yes");
  });

  it("passes the flags of the requested shell mode", async () => {
    const directory = await temporaryDirectory();
    const seen = path.join(directory, "flags");
    const shell = await fakeShell([
      `printf '%s ' "$1" "$2" > '${seen}'`,
      '[ "$1" = -i ] && shift',
    ]);
    await readLoginShellEnvironment("interactive", { env: { ...process.env, SHELL: shell } });
    expect(await readFile(seen, "utf8")).toBe("-i -l ");
    await readLoginShellEnvironment("login", { env: { ...process.env, SHELL: shell } });
    expect(await readFile(seen, "utf8")).toMatch(/^-l -c /u);
  });

  it("does not wait for a job the startup files left running", async () => {
    const directory = await temporaryDirectory();
    const pidFile = path.join(directory, "job");
    const shell = await fakeShell([`sleep 60 & echo $! > '${pidFile}'`]);
    const started = Date.now();
    await readLoginShellEnvironment("login", { env: { ...process.env, SHELL: shell } });
    expect(Date.now() - started).toBeLessThan(5_000);
    const job = Number(await readFile(pidFile, "utf8"));
    await vi.waitFor(() => expect(alive(job)).toBe(false), { timeout: 3_000 });
  });

  it("says why when the shell ends without reporting", async () => {
    const shell = await fakeShell(["echo 'profile: syntax error' >&2", "exit 3"], false);
    await expect(
      readLoginShellEnvironment("login", { env: { ...process.env, SHELL: shell } }),
    ).rejects.toThrow(`${shell} did not report its environment (exit 3): profile: syntax error`);
  });

  it("gives up on startup files that hang and stops what they started", async () => {
    const directory = await temporaryDirectory();
    const pidFile = path.join(directory, "pid");
    const shell = await fakeShell([`echo $$ > '${pidFile}'`, "sleep 60"], false);
    await expect(
      readLoginShellEnvironment("login", {
        env: { ...process.env, SHELL: shell },
        timeoutMs: 1_000,
      }),
    ).rejects.toThrow("did not finish its startup files within 1 seconds");
    const pid = Number(await readFile(pidFile, "utf8"));
    await vi.waitFor(() => expect(alive(pid)).toBe(false), { timeout: 3_000 });
  });

  it("stops a read when the connector stops", async () => {
    const shell = await fakeShell(["sleep 60"], false);
    const stopping = new AbortController();
    const read = readLoginShellEnvironment("login", {
      env: { ...process.env, SHELL: shell },
      signal: stopping.signal,
    });
    stopping.abort();
    await expect(read).rejects.toThrow("The connector is stopping.");
  });

  it("reports a shell that is not there", async () => {
    await expect(
      readLoginShellEnvironment("login", {
        env: { ...process.env, SHELL: "/nonexistent/overtchat-shell" },
      }),
    ).rejects.toThrow("Unable to start /nonexistent/overtchat-shell");
  });

  // Whichever of these the machine has. Their startup files come from a
  // scratch home, so the developer's own profile plays no part.
  const shells = [
    ["/bin/sh", ".profile", "export FROM_PROFILE=yes"],
    ["/bin/bash", ".bash_profile", "export FROM_PROFILE=yes"],
    ["/bin/zsh", ".zprofile", "export FROM_PROFILE=yes"],
    ...["/opt/homebrew/bin/fish", "/usr/local/bin/fish", "/usr/bin/fish"].map(
      (fish) => [fish, ".config/fish/config.fish", "set -gx FROM_PROFILE yes"],
    ),
  ].filter(([shell]) => existsSync(shell));
  it.each(shells)("reads %s in both shell modes", async (shell, file, line) => {
    const home = await temporaryDirectory();
    await mkdir(path.dirname(path.join(home, file)), { recursive: true });
    await writeFile(path.join(home, file), `echo 'noise on stdout'\n${line}\n`);
    for (const mode of ["interactive", "login"] as const) {
      const env = await readLoginShellEnvironment(mode, {
        env: {
          PATH: process.env.PATH,
          HOME: home,
          XDG_CONFIG_HOME: path.join(home, ".config"),
          SHELL: shell,
        },
      });
      expect(env.FROM_PROFILE, `${shell} ${mode}`).toBe("yes");
    }
  });
});

describe("login shell environments", () => {
  it("runs the startup files once for a burst of launches, per shell mode", async () => {
    const read = vi.fn(async (mode: string) => ({ MODE: mode }));
    const environments = new LoginShellEnvironments(read);
    const [first, second, other] = await Promise.all([
      environments.read("interactive"),
      environments.read("interactive"),
      environments.read("login"),
    ]);
    expect(first).toBe(second);
    expect(other).toEqual({ MODE: "login" });
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("reads again after a minute and when discovery is refreshed", async () => {
    vi.useFakeTimers();
    const read = vi.fn(async () => ({}));
    const environments = new LoginShellEnvironments(read);
    await environments.read("login");
    await vi.advanceTimersByTimeAsync(59_000);
    await environments.read("login");
    expect(read).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2_000);
    await environments.read("login");
    expect(read).toHaveBeenCalledTimes(2);
    environments.invalidate();
    await environments.read("login");
    expect(read).toHaveBeenCalledTimes(3);
  });

  it("does not keep a failed read", async () => {
    const read = vi
      .fn<() => Promise<NodeJS.ProcessEnv>>()
      .mockRejectedValueOnce(new Error("profile is broken"))
      .mockResolvedValueOnce({ FIXED: "yes" });
    const environments = new LoginShellEnvironments(read);
    await expect(environments.read("login")).rejects.toThrow("profile is broken");
    await expect(environments.read("login")).resolves.toEqual({ FIXED: "yes" });
  });
});
