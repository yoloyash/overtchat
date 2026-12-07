import { describe, expect, it, vi } from "vitest";
import { HostEnvironments, runPowershellJson } from "./host-environment.js";

const target = { transport: "ssh", alias: "pc" } as const;
describe("SSH environment detection", () => {
  it("uses POSIX hosts without a Windows probe", async () => {
    const run = vi.fn().mockResolvedValue("Linux\n");
    const environments = new HostEnvironments(run);
    expect(await environments.inspect(target)).toEqual({ platform: "posix" });
    expect(await environments.inspect(target)).toEqual({ platform: "posix" });
    expect(run).toHaveBeenCalledTimes(1);
  });
  it("falls back from shell rejection, shares concurrent probes, and handles missing Node", async () => {
    const run = vi
      .fn()
      .mockRejectedValueOnce(
        Object.assign(new Error("uname is not recognized"), { code: 1 }),
      )
      .mockResolvedValue('{"platform":"win32","node":null}\r\n');
    const environments = new HostEnvironments(run);
    expect(
      await Promise.all([
        environments.inspect(target),
        environments.inspect(target),
      ]),
    ).toEqual([{ platform: "win32" }, { platform: "win32" }]);
    expect(run).toHaveBeenCalledTimes(2);
    expect(run.mock.calls[1][1]).toMatch(
      /^powershell.exe .* -EncodedCommand [A-Za-z0-9+/=]+$/u,
    );
  });
  it("does not turn SSH authentication failures into platform errors or cache them", async () => {
    const error = Object.assign(new Error("Permission denied (publickey)"), {
      code: 255,
    });
    const run = vi
      .fn()
      .mockRejectedValueOnce(error)
      .mockResolvedValue("Darwin\n");
    const environments = new HostEnvironments(run);
    await expect(environments.inspect(target)).rejects.toBe(error);
    expect(await environments.inspect(target)).toEqual({ platform: "posix" });
    expect(run).toHaveBeenCalledTimes(2);
  });
});

it("runs local Windows helpers with the connector's own Node runtime", async () => {
  const platform = vi.spyOn(process, "platform", "get").mockReturnValue("win32");
  try {
    const run = vi.fn().mockResolvedValue(JSON.stringify({ platform: "win32", node: process.execPath, version: process.version }));
    const environment = await new HostEnvironments(run).inspect({ transport: "local" });
    expect(environment.nodeVersion).toBe(process.version);
    const script = Buffer.from(run.mock.calls[0]![1].split(" ").at(-1)!, "base64").toString("utf16le");
    expect(script).toContain(`$node = '${process.execPath.replaceAll("'", "''")}'`);
  } finally {
    platform.mockRestore();
  }
});

it.runIf(process.platform === "win32")(
  "returns text the console code page cannot represent",
  async () => {
    const value = "C:\\Users\\Jos\u00e9 \u2193\u96ea\\node.exe";
    expect(
      await runPowershellJson(
        { transport: "local" },
        `ConvertTo-AsciiJson @{value='${value}';list=@('${value}')}`,
      ),
    ).toEqual({ value, list: [value] });
  },
  20_000,
);
