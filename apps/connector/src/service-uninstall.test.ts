import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

// Nothing here may reach the real service manager or the real home directory:
// the machine running the tests may have a Host Connector of its own.
const mocks = vi.hoisted(() => ({
  commands: [] as string[][],
  uninstallLaunchAgent: vi.fn(),
}));
vi.mock("node:child_process", async (original) => ({
  ...(await original<typeof import("node:child_process")>()),
  execFile: (
    command: string,
    args: string[],
    _options: unknown,
    callback: (error: Error | null, result: { stdout: string; stderr: string }) => void,
  ) => {
    mocks.commands.push([command, ...args]);
    callback(null, { stdout: "", stderr: "" });
  },
}));
vi.mock("./launchd.js", () => ({
  assertLaunchAgentAvailable: vi.fn(),
  installLaunchAgent: vi.fn(),
  uninstallLaunchAgent: mocks.uninstallLaunchAgent,
}));
import { uninstallConnector } from "./service.js";

const platform = Object.getOwnPropertyDescriptor(process, "platform")!;
let home: string;

/** A home directory as the release installer and a pairing leave it. */
async function installedHome(): Promise<void> {
  const config = path.join(home, ".config", "overtchat");
  const payload = path.join(home, ".local", "lib", "overtchat", "connector", "0.23.0.abc");
  await mkdir(path.join(config, "connector-abc.timelines"), { recursive: true });
  await mkdir(payload, { recursive: true });
  await mkdir(path.join(home, ".local", "bin"), { recursive: true });
  await mkdir(path.join(home, ".config", "systemd", "user"), { recursive: true });
  await Promise.all([
    writeFile(path.join(config, "connector.json"), "{}"),
    writeFile(path.join(config, "connector.link"), "23456\n"),
    writeFile(path.join(config, "connector-abc.state.json"), "{}"),
    writeFile(path.join(config, "connector-abc.timelines", "session.jsonl"), ""),
    writeFile(path.join(payload, "overtchat-connector.mjs"), ""),
    writeFile(path.join(home, ".local", "bin", "overtchat-connector"), ""),
    writeFile(path.join(home, ".local", "bin", "claude"), ""),
    writeFile(
      path.join(home, ".config", "systemd", "user", "overtchat-connector.service"),
      "",
    ),
  ]);
}

beforeEach(async () => {
  home = await mkdtemp(path.join(os.tmpdir(), "connector-uninstall-"));
  vi.stubEnv("HOME", home);
  vi.stubEnv("OVERTCHAT_CONNECTOR_CONFIG", undefined);
  mocks.commands.length = 0;
  mocks.uninstallLaunchAgent.mockReset().mockResolvedValue(undefined);
});

afterEach(async () => {
  Object.defineProperty(process, "platform", platform);
  vi.unstubAllEnvs();
  await rm(home, { recursive: true, force: true });
});

// Windows resolves the home directory without HOME, and has no uninstall.
const posix = it.skipIf(process.platform === "win32");

posix("removes the service, the pairing and the program on Linux, and nothing else", async () => {
  Object.defineProperty(process, "platform", { value: "linux" });
  expect(os.homedir()).toBe(home);
  await installedHome();

  await uninstallConnector();

  expect(mocks.commands).toEqual([
    ["systemctl", "--user", "disable", "--now", "overtchat-connector.service"],
    ["systemctl", "--user", "daemon-reload"],
  ]);
  expect(mocks.uninstallLaunchAgent).not.toHaveBeenCalled();
  expect(
    existsSync(path.join(home, ".config", "systemd", "user", "overtchat-connector.service")),
  ).toBe(false);
  // Directories that held only the connector go with it.
  expect(existsSync(path.join(home, ".config", "overtchat"))).toBe(false);
  expect(existsSync(path.join(home, ".local", "lib", "overtchat"))).toBe(false);
  expect(await readdir(path.join(home, ".local", "bin"))).toEqual(["claude"]);
});

posix("leaves what else OvertChat keeps in the same directories", async () => {
  Object.defineProperty(process, "platform", { value: "linux" });
  expect(os.homedir()).toBe(home);
  await installedHome();
  const config = path.join(home, ".config", "overtchat");
  await writeFile(path.join(config, "cli.json"), "{}");
  // Not the connector's: the name only starts the same way.
  await writeFile(path.join(config, "connectors"), "");
  await mkdir(path.join(home, ".local", "lib", "overtchat", "cli"));

  await uninstallConnector();

  expect((await readdir(config)).sort()).toEqual(["cli.json", "connectors"]);
  expect(await readdir(path.join(home, ".local", "lib", "overtchat"))).toEqual(["cli"]);
});

posix("unloads the LaunchAgent on macOS instead of asking systemd", async () => {
  Object.defineProperty(process, "platform", { value: "darwin" });
  expect(os.homedir()).toBe(home);
  await installedHome();

  await uninstallConnector();

  expect(mocks.uninstallLaunchAgent).toHaveBeenCalledOnce();
  expect(mocks.commands).toEqual([]);
  expect(existsSync(path.join(home, ".config", "overtchat"))).toBe(false);
  expect(existsSync(path.join(home, ".local", "bin", "overtchat-connector"))).toBe(false);
});

posix("succeeds on a machine where nothing is installed", async () => {
  Object.defineProperty(process, "platform", { value: "linux" });
  expect(os.homedir()).toBe(home);

  await expect(uninstallConnector()).resolves.toBeUndefined();
});

it("refuses on Windows without removing anything", async () => {
  Object.defineProperty(process, "platform", { value: "win32" });

  await expect(uninstallConnector()).rejects.toThrow(
    "The uninstall command supports Linux and macOS.",
  );
  expect(mocks.commands).toEqual([]);
  expect(mocks.uninstallLaunchAgent).not.toHaveBeenCalled();
});
