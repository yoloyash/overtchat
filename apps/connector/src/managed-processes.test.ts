import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConnectorProcessHost } from "./runtime.js";
import { parseProcessTable } from "./managed-processes.js";
import { shellQuote } from "./ssh.js";

const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  vi.unstubAllEnvs();
});

async function fixture() {
  // Process ownership tests do not depend on the developer's login profile.
  vi.stubEnv("SHELL", "/bin/sh");
  const directory = await mkdtemp(
    path.join(os.tmpdir(), "overtchat-processes-"),
  );
  cleanups.push(() => rm(directory, { recursive: true, force: true }));
  const host = new ConnectorProcessHost(directory);
  cleanups.push(() => host.stop());
  return { host, directory };
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

describe("managed helper processes", () => {
  it("parses Linux and macOS process identities and excludes zombies", () => {
    expect(
      parseProcessTable(
        [
          " 100 1 100 Ssl Tue Sep 15 11:05:37 2026 /usr/bin/opencode serve",
          " 101 100 100 Z Tue Sep 15 11:05:37 2026 [sleep] <defunct>",
          " 200 1 200 S Mon Sep  7 09:00:00 2026 /opt/homebrew/bin/opencode serve",
        ].join("\n"),
      ),
    ).toMatchObject([
      { pid: 100, ppid: 1, pgid: 100, started: "Tue Sep 15 11:05:37 2026" },
      { pid: 200, started: "Mon Sep 7 09:00:00 2026" },
    ]);
  });

  it("records ownership before starting and reaps a previous host's helper", async () => {
    const { host, directory } = await fixture();
    const child = await host.spawnManaged(
      { transport: "local" },
      {
        command: "/bin/sleep",
        args: ["60"],
        shellMode: "login",
      },
    );
    child.stdin.end();
    const files = await readdir(directory);
    expect(files).toHaveLength(1);
    const record = JSON.parse(
      await readFile(path.join(directory, files[0]), "utf8"),
    );
    expect(alive(record.root.pid)).toBe(true);
    await host.reap();
    expect(alive(record.root.pid)).toBe(true);
    expect(await readdir(directory)).toHaveLength(1);
    await new ConnectorProcessHost(directory).reap();
    let exited = false;
    void child.exit.then(() => {
      exited = true;
    });
    await expect.poll(
      async () => ({
        exited,
        alive: alive(record.root.pid),
        records: await readdir(directory),
      }),
      {
        timeout: 2_000,
        message: "Recovered helper must exit before its ownership is forgotten",
      },
    ).toEqual({ exited: true, alive: false, records: [] });
    // Startup/control commands have their own ten-second timeout. Leave room
    // for it and the diagnostic exit assertion instead of timing out first.
  }, 15_000);

  it("starts a helper with what the login shell's startup files set", async () => {
    const { host, directory } = await fixture();
    const shell = path.join(directory, "profile-shell");
    await writeFile(
      shell,
      [
        "#!/bin/sh",
        "echo 'startup noise'",
        "export FROM_PROFILE='set by the profile'",
        'exec /bin/sh "$@"',
      ].join("\n"),
      { mode: 0o700 },
    );
    vi.stubEnv("SHELL", shell);
    const child = await host.spawnManaged(
      { transport: "local" },
      {
        command: "/bin/sh",
        args: ["-c", 'printf %s "$FROM_PROFILE:$FROM_LAUNCH:$PWD"'],
        cwd: directory,
        env: { FROM_LAUNCH: "set by the launch" },
        shellMode: "login",
      },
    );
    let stdout = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });
    child.stdin.end();
    expect((await child.exit).code).toBe(0);
    expect(stdout).toBe(`set by the profile:set by the launch:${directory}`);
  });

  it("leaves nothing behind when it stops while startup files hang", async () => {
    const { host, directory } = await fixture();
    const shell = path.join(directory, "slow-shell");
    const started = path.join(directory, "shell-started");
    await writeFile(
      shell,
      ["#!/bin/sh", `echo $$ > ${shellQuote(started)}`, "sleep 60"].join("\n"),
      { mode: 0o700 },
    );
    vi.stubEnv("SHELL", shell);
    const launch = host.spawnManaged(
      { transport: "local" },
      { command: "/bin/sleep", args: ["60"], shellMode: "login" },
    );
    const failure = launch.then(
      () => undefined,
      (error: Error) => error,
    );
    const pid = await vi.waitFor(
      async () => Number(await readFile(started, "utf8")) || Promise.reject(),
      { timeout: 3_000 },
    );
    await host.stop();
    expect((await failure)?.message).toBe("The connector is stopping.");
    await vi.waitFor(() => expect(alive(pid)).toBe(false), { timeout: 3_000 });
    expect(
      (await readdir(directory)).filter((name) => name.endsWith(".json")),
    ).toEqual([]);
  });

  it.each(["started", "signature"])(
    "does not kill a PID whose %s no longer matches",
    async (field) => {
      const { host, directory } = await fixture();
      const child = await host.spawnManaged(
        { transport: "local" },
        {
          command: "/bin/sleep",
          args: ["60"],
          shellMode: "login",
        },
      );
      child.stdin.end();
      const [file] = await readdir(directory);
      const location = path.join(directory, file);
      const record = JSON.parse(await readFile(location, "utf8"));
      // Observe exec replacing the gate; elapsed time alone is not evidence.
      await vi.waitFor(
        async () => {
          const { stdout } = await promisify(execFile)("ps", [
            "-p", String(record.root.pid), "-o", "args=",
          ]);
          expect(stdout.trim()).toBe("/bin/sleep 60");
        },
        { timeout: 3_000 },
      );
      if (field === "started") record.root.started = "a different start time";
      else record.signature = "a different command";
      await writeFile(location, JSON.stringify(record));
      await new ConnectorProcessHost(directory).reap();
      expect(alive(record.root.pid)).toBe(true);
      expect(await readdir(directory)).toEqual(
        field === "signature" ? [file] : [],
      );
      await child.terminate?.();
    },
  );

  it.each(["managed", "ordinary"])(
    "cleans up a surviving descendant of a %s process",
    async (kind) => {
      const { host, directory } = await fixture();
      const source = [
        'const {spawn}=require("node:child_process");',
        'const child=spawn(process.execPath,["-e",\'process.on("SIGTERM",()=>{});console.log("ready");setInterval(()=>{},1000)\'],{stdio:["ignore","pipe","ignore"]});',
        'child.stdout.once("data",()=>console.log(child.pid));',
        "setInterval(()=>{},1000);",
      ].join("");
      const child = await (kind === "managed" ? host.spawnManaged : host.spawn)(
        { transport: "local" },
        {
          command: process.execPath,
          args: ["-e", source],
          shellMode: "login",
        },
      );
      child.stdin.end();
      const pid = await new Promise<number>((resolve) =>
        child.stdout.once("data", (data) =>
          resolve(Number(data.toString().trim())),
        ),
      );
      cleanups.push(async () => {
        try {
          process.kill(pid, "SIGKILL");
        } catch {
          // Successful cleanup may already have reaped the fixture process.
        }
      });
      if (kind === "managed") await child.terminate?.();
      else await host.stop();
      // A reparented zombie may briefly remain visible to kill(0).
      const status = await promisify(execFile)("ps", [
        "-p",
        String(pid),
        "-o",
        "stat=",
      ])
        .then(({ stdout }) => stdout.trim())
        .catch(() => "");
      expect(status === "" || status.startsWith("Z")).toBe(true);
      expect(await readdir(directory)).toEqual([]);
    },
  );
});
