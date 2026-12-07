import { spawn } from "node:child_process";
import { once } from "node:events";
import { expect, it } from "vitest";
import { windowsProcessTable } from "./windows-processes.js";

it.runIf(process.platform === "win32")(
  "preserves Unicode in Windows process command lines",
  async () => {
    const marker = "\u2193\u96ea";
    const child = spawn(
      process.execPath,
      ["-e", "setTimeout(() => {}, 30_000)", marker],
      { stdio: "ignore", windowsHide: true },
    );
    await once(child, "spawn");
    try {
      const rows = await windowsProcessTable({ transport: "local" });
      expect(rows.find((row) => row.pid === child.pid)?.command).toContain(marker);
    } finally {
      if (child.exitCode === null && child.signalCode === null) {
        const exited = once(child, "exit");
        child.kill();
        await exited;
      }
    }
  },
  20_000,
);
