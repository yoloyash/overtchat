import { PassThrough, Writable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentProcess } from "../runtime/process";

const mocks = vi.hoisted(() => ({
  executeOnHost: vi.fn(),
  openTcpTunnel: vi.fn(),
  spawnManagedOnHost: vi.fn(),
}));

vi.mock("@overtchat/agent-runtime/runtime/process", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../runtime/process")>()),
  ...mocks,
}));

import { OpenCodeServerPool } from "./server";

function serverProcess(ignoreTerm = false): AgentProcess {
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  let resolveExit: (value: Awaited<AgentProcess["exit"]>) => void = () => {};
  const exit = new Promise<Awaited<AgentProcess["exit"]>>((resolve) => {
    resolveExit = resolve;
  });
  const kill = vi.fn((signal: NodeJS.Signals = "SIGTERM") => {
    if (ignoreTerm && signal === "SIGTERM") return true;
    resolveExit({ code: null, signal });
    return true;
  });
  return {
    stdin: new Writable({ write: (_chunk, _encoding, callback) => callback() }),
    stdout,
    stderr,
    exit,
    kill,
  };
}

describe("OpenCode server pool", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.executeOnHost.mockReset().mockResolvedValueOnce({ stdout: "1.19.5", stderr: "" }).mockResolvedValue({
      stdout: JSON.stringify({
        directory: "/tmp/overtchat-opencode-home",
        port: 4096,
      }),
      stderr: "",
    });
    mocks.openTcpTunnel.mockResolvedValue({
      url: "http://127.0.0.1:4096",
      close: vi.fn().mockResolvedValue(undefined),
    });
  });
  afterEach(() => vi.useRealTimers());

  it("keeps a shared server alive until its final lease is released", async () => {
    const process = serverProcess();
    mocks.spawnManagedOnHost.mockImplementation(() => {
      setTimeout(
        () =>
          process.stdout.emit("data", "server listening on http://127.0.0.1:4096\n"),
        0,
      );
      return process;
    });
    const pool = new OpenCodeServerPool();
    const [first, second] = await Promise.all([
      pool.acquire({ transport: "local" }, "opencode"),
      pool.acquire({ transport: "local" }, "opencode"),
    ]);
    expect(mocks.spawnManagedOnHost).toHaveBeenCalledOnce();
    expect(first).toMatchObject({ api: 1, version: "1.19.5" });
    expect(first.headers).toBeUndefined();
    // An inherited password would turn on auth the OpenCode 1 client doesn't send.
    expect(mocks.spawnManagedOnHost.mock.calls[0][1].env).toEqual({ OPENCODE_PASSWORD: "", OPENCODE_SERVER_PASSWORD: "" });
    await first.release();
    await first.release();
    expect(process.kill).not.toHaveBeenCalled();
    await second.release();
    expect(process.kill).toHaveBeenCalledWith("SIGTERM");
  });

  it.each(["startup timeout", "tunnel failure"])(
    "escalates cleanup after %s",
    async (failure) => {
      vi.useFakeTimers();
      const process = serverProcess(true);
      mocks.spawnManagedOnHost.mockImplementation(() => {
        if (failure === "tunnel failure") {
          setTimeout(
            () => process.stdout.emit("data", "server listening on http://127.0.0.1:4096\n"),
            0,
          );
        }
        return process;
      });
      mocks.openTcpTunnel.mockRejectedValue(new Error("tunnel unavailable"));
      const started = new OpenCodeServerPool().acquire(
        { transport: "local" },
        "opencode",
      );
      const failed = expect(started).rejects.toThrow(
        failure === "startup timeout"
          ? "did not become ready"
          : "tunnel unavailable",
      );
      await vi.advanceTimersByTimeAsync(31_001);
      await failed;
      expect(process.kill).toHaveBeenCalledWith("SIGTERM");
      expect(process.kill).toHaveBeenCalledWith("SIGKILL");
    },
  );

  it("starts from a private neutral host directory on a port of its own and releases its tunnel", async () => {
    const process = serverProcess();
    const close = vi.fn().mockResolvedValue(undefined);
    mocks.executeOnHost.mockReset().mockResolvedValueOnce({ stdout: "opencode v2.4.3", stderr: "" }).mockResolvedValue({
      stdout: JSON.stringify({
        directory: "/home/dev/.local/state/overtchat/opencode-home",
        port: 40_123,
      }),
      stderr: "",
    });
    mocks.spawnManagedOnHost.mockImplementation(() => {
      setTimeout(() => {
        process.stdout.emit("data", Buffer.from("server listening on http://127.0.0.1:40123\n"));
        process.stdout.emit("data", Buffer.from("server password server-"));
        process.stdout.emit("data", Buffer.from("generated\n"));
      });
      return process;
    });
    mocks.openTcpTunnel.mockResolvedValue({
      url: "http://127.0.0.1:51234",
      close,
    });
    const target = {
      transport: "ssh" as const,
      alias: "workstation",
      shellMode: "login" as const,
    };

    const lease = await new OpenCodeServerPool().acquire(target, "opencode");

    expect(mocks.executeOnHost).toHaveBeenCalledWith(
      target,
      expect.objectContaining({ command: "node" }),
    );
    expect(mocks.spawnManagedOnHost).toHaveBeenCalledWith(
      target,
      expect.objectContaining({
        command: "opencode",
        cwd: "/home/dev/.local/state/overtchat/opencode-home",
        // Never port 0: OpenCode would take the same port for every server.
        args: expect.arrayContaining(["--port", "40123"]),
      }),
    );
    expect(mocks.spawnManagedOnHost.mock.calls[0][1].env).toEqual({ OPENCODE_PASSWORD: "", OPENCODE_SERVER_PASSWORD: "" });
    expect(mocks.openTcpTunnel).toHaveBeenCalledWith(target, 40_123);
    expect(lease.baseUrl).toBe("http://127.0.0.1:51234");
    expect(lease).toMatchObject({ api: 2, version: "2.4.3" });
    expect(lease.headers?.Authorization).toBe(`Basic ${Buffer.from("opencode:server-generated").toString("base64")}`);

    await lease.release();
    expect(close).toHaveBeenCalled();
    expect(process.kill).toHaveBeenCalledWith("SIGTERM");
  });

  it.each([
    ["no port", JSON.stringify({ directory: "/tmp/overtchat-opencode-home" })],
    ["a relative directory", JSON.stringify({ directory: "opencode-home", port: 40_123 })],
    ["unparseable output", "/tmp/overtchat-opencode-home\n"],
  ])("does not start a server when the host reports %s", async (_case, stdout) => {
    mocks.executeOnHost.mockResolvedValue({ stdout, stderr: "" });
    await expect(
      new OpenCodeServerPool().acquire({ transport: "local" }, "opencode"),
    ).rejects.toThrow(/Unable to (prepare|reserve)/u);
    expect(mocks.spawnManagedOnHost).not.toHaveBeenCalled();
  });
});
