import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  buildLaunchScript,
  buildSshRemoteCommand,
  listSshHosts,
  parseSshExpansion,
  sshLinkArgs,
  sshSpawnArgs,
  sshTerminalArgs,
  sshTunnelArgs,
} from "./ssh.js";

const temporaryPaths: string[] = [];
const originalHome = process.env.HOME;

afterEach(() => {
  if (originalHome === undefined) delete process.env.HOME;
  else process.env.HOME = originalHome;
  for (const temporaryPath of temporaryPaths.splice(0)) {
    fs.rmSync(temporaryPath, { recursive: true, force: true });
  }
});

describe("SSH process launching", () => {
  it("passes the configured alias to OpenSSH unchanged", () => {
    const args = sshSpawnArgs("macbook", {
      command: "omp",
      args: ["--mode", "rpc"],
      shellMode: "interactive",
    });

    expect(args).toEqual([
      "-T",
      "-o",
      "BatchMode=yes",
      "-o",
      "ConnectTimeout=10",
      "macbook",
      expect.any(String),
    ]);
    expect(args).not.toContain("user@macbook");
    expect(args).not.toContain("-i");
  });

  it("loads the remote interactive login environment", () => {
    const command = buildSshRemoteCommand({
      command: "/Users/yash/.bun/bin/omp",
      args: ["--mode", "rpc", "argument with spaces"],
      cwd: "/Users/yash/project's files",
      env: { OVERTCHAT_TEST: "it's safe" },
      shellMode: "interactive",
    });

    expect(command).toContain('exec "${SHELL:-/bin/sh}" -ilc');
    expect(command).toContain("exec 1>&3 3>&-");
    expect(command).toContain("3>&1 1>&2");
    expect(command).toContain("cd --");
    expect(command).toContain("\\''");
  });

  it("leaves the user's shell out of a launch on this machine", () => {
    expect(
      buildLaunchScript({
        command: "omp",
        args: ["--mode", "rpc"],
        cwd: "/home/a b",
        env: { OVERTCHAT_TEST: "it's safe" },
        shellMode: "interactive",
      }),
    ).toBe(
      "cd -- '/home/a b' && OVERTCHAT_TEST='it'\\''s safe' exec 'omp' '--mode' 'rpc'",
    );
  });

  it("uses a non-interactive login shell after negotiation", () => {
    const command = buildSshRemoteCommand({
      command: "omp",
      shellMode: "login",
    });

    expect(command).toContain('exec "${SHELL:-/bin/sh}" -lc');
    expect(command).not.toContain("-ilc");
  });

  it("rejects values that are not SSH aliases", () => {
    expect(() =>
      sshSpawnArgs("developer@host", {
        command: "omp",
        shellMode: "interactive",
      }),
    ).toThrow("Invalid SSH host alias");
    expect(() =>
      sshSpawnArgs("-oProxyCommand=malicious", {
        command: "omp",
        shellMode: "interactive",
      }),
    ).toThrow("Invalid SSH host alias");
  });

  it("opens a loopback-only TCP forwarding tunnel", () => {
    expect(sshTunnelArgs("macbook", 41234, 4096)).toEqual([
      "-N",
      "-T",
      "-o",
      "BatchMode=yes",
      "-o",
      "ConnectTimeout=10",
      "-o",
      "ExitOnForwardFailure=yes",
      "-L",
      "127.0.0.1:41234:127.0.0.1:4096",
      "macbook",
    ]);
    expect(() => sshTunnelArgs("developer@host", 41234, 4096)).toThrow(
      "Invalid SSH host alias",
    );
    expect(() => sshTunnelArgs("macbook", 0, 4096)).toThrow(
      "Invalid SSH tunnel port",
    );
  });

  it("forwards a loopback port on the other machine over a connection of its own", () => {
    expect(sshLinkArgs("macbook", 23456, "chat.example.com", 443)).toEqual([
      // Never a shared connection: it would keep the forward after this ends.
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
      // A link whose far end went away ends within a minute.
      "-o",
      "ServerAliveInterval=15",
      "-o",
      "ServerAliveCountMax=3",
      "-R",
      "127.0.0.1:23456:chat.example.com:443",
      "macbook",
    ]);
    expect(sshLinkArgs("macbook", 23456, "[::1]", 4718).at(-2)).toBe(
      "127.0.0.1:23456:[::1]:4718",
    );
  });

  it("refuses a link whose alias, host or ports could be read as something else", () => {
    expect(() => sshLinkArgs("-oProxyCommand=x", 23456, "chat.example.com", 443)).toThrow(
      "Invalid SSH host alias",
    );
    expect(() => sshLinkArgs("macbook", 0, "chat.example.com", 443)).toThrow(
      "Invalid SSH link port",
    );
    expect(() => sshLinkArgs("macbook", 23456, "chat.example.com", 70_000)).toThrow(
      "Invalid SSH link port",
    );
    expect(() => sshLinkArgs("macbook", 23456.5, "chat.example.com", 443)).toThrow(
      "Invalid SSH link port",
    );
    for (const host of ["", "-chat.example.com", "chat example.com", "chat.example.com/x", "a;b"]) {
      expect(() => sshLinkArgs("macbook", 23456, host, 443)).toThrow(
        "Invalid SSH link host",
      );
    }
  });

  it("disables connection multiplexing for Windows OpenSSH", () => {
    const platform = Object.getOwnPropertyDescriptor(process, "platform")!;
    Object.defineProperty(process, "platform", { value: "win32" });
    try {
      const multiplexing = ["-o", "ControlMaster=no", "-o", "ControlPath=none"];
      expect(sshTunnelArgs("macbook", 41234, 4096).slice(0, 4)).toEqual(multiplexing);
      expect(sshSpawnArgs("macbook", { command: "omp", shellMode: "interactive" }).slice(0, 4)).toEqual(multiplexing);
      expect(sshTerminalArgs("macbook", "/tmp").slice(0, 4)).toEqual(multiplexing);
    } finally {
      Object.defineProperty(process, "platform", platform);
    }
  });

  it("allocates a remote login terminal in the workspace", () => {
    const args = sshTerminalArgs("macbook", "/Users/yash/project's files");

    expect(args).toEqual([
      "-tt",
      "-o",
      "BatchMode=yes",
      "-o",
      "ConnectTimeout=10",
      "macbook",
      expect.stringContaining('exec "${SHELL:-/bin/sh}" -il'),
    ]);
    expect(args.at(-1)).toContain("cd -- '/Users/yash/project'\\''s files'");
  });

  it("launches an interactive Windows shell without passing workspace syntax through cmd.exe", () => {
    const cwd = "D:\\project's files\\日本語 [test] & %PATH%";
    const args = sshTerminalArgs("windows", cwd, "win32");
    expect(args[0]).toBe("-tt");
    expect(args.at(-2)).toBe("windows");
    const command = args.at(-1)!;
    expect(command).toMatch(/^powershell.exe -NoLogo -NoExit -OutputFormat Text -EncodedCommand [A-Za-z0-9+/=]+$/u);
    expect(command).not.toContain(cwd);
    const script = Buffer.from(command.split(" ").at(-1)!, "base64").toString("utf16le");
    expect(script).toContain("Set-Location -LiteralPath 'D:\\project''s files\\日本語 [test] & %PATH%' -ErrorAction Stop");
    expect(script).toContain("exit 1");
    expect(() => sshTerminalArgs("-oProxyCommand=invalid", cwd, "win32")).toThrow("Invalid SSH host alias");
  });
});

describe("SSH host discovery", () => {
  it("parses the display metadata returned by ssh -G", () => {
    expect(
      parseSshExpansion(
        "macbook",
        [
          "host macbook",
          "hostname 100.64.0.5",
          "user yash",
          "port 2222",
        ].join("\n"),
      ),
    ).toEqual({
      alias: "macbook",
      hostname: "100.64.0.5",
      username: "yash",
      port: 2222,
    });
  });

  it("discovers explicit aliases while ignoring wildcard hosts", async () => {
    const home = fs.mkdtempSync(
      path.join(os.tmpdir(), "overtchat-connector-ssh-"),
    );
    temporaryPaths.push(home);
    fs.mkdirSync(path.join(home, ".ssh"), { recursive: true });
    fs.writeFileSync(
      path.join(home, ".ssh", "config"),
      [
        "Host overtchat-test-host",
        "  HostName 127.0.0.1",
        "Host *.internal",
        "  User developer",
      ].join("\n"),
    );
    process.env.HOME = home;

    await expect(listSshHosts()).resolves.toEqual([
      expect.objectContaining({ alias: "overtchat-test-host" }),
    ]);
  });
});
