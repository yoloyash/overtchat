import { beforeEach, describe, expect, it, vi } from "vitest";
import type { InstallationConfig } from "./types.js";

const mocks = vi.hoisted(() => ({
  commandExists: vi.fn(),
  requireSuccessful: vi.fn(),
  runCommand: vi.fn(),
}));

vi.mock("./process.js", () => ({
  commandExists: mocks.commandExists,
  requireSuccessful: mocks.requireSuccessful,
  runCommand: mocks.runCommand,
}));

import { installationImages, removeUnusedImages } from "./image-cleanup.js";

const docker = { command: "docker", prefix: [] };
const digest = (character: string) => `sha256:${character.repeat(64)}`;

function config(
  overrides: Partial<InstallationConfig> = {},
): InstallationConfig {
  return {
    format: 1,
    appVersion: "0.37.0",
    appImage: "ghcr.io/yoloyash/overtchat-app:0.37.0",
    voiceVersion: "0.1.4",
    voiceImage: "ghcr.io/yoloyash/overtchat-voice:0.1.4",
    connectorVersion: "0.23.0",
    sttVersion: "0.1.1",
    sandboxVersion: "0.2.0",
    redisImage: `docker.io/library/redis@${digest("a")}`,
    searxngImage: `docker.io/searxng/searxng@${digest("b")}`,
    kokoroImage: `ghcr.io/remsky/kokoro-fastapi-cpu@${digest("c")}`,
    kokoroGpuImage: `ghcr.io/remsky/kokoro-fastapi-gpu@${digest("d")}`,
    kokoroGpuBlackwellImage: `ghcr.io/remsky/kokoro-fastapi-gpu@${digest("e")}`,
    cloudTunnelImage: `ghcr.io/fatedier/frpc@${digest("f")}`,
    cloudProxyImage: `docker.io/library/caddy@${digest("a")}`,
    appPort: 4718,
    bindAddress: "127.0.0.1",
    publicUrl: "https://chat.example.com",
    extraTrustedOrigins: [],
    connectorServerUrl: "http://127.0.0.1:4718",
    composeProject: "overtchat",
    dataMountType: "volume",
    dataVolume: "overtchat-data",
    search: { provider: "bundled", bundledInstalled: true },
    tts: { provider: "bundled", bundledInstalled: true, accelerator: "cpu" },
    stt: { provider: "bundled", bundledInstalled: true, accelerator: "cpu" },
    voice: { installed: true },
    sandbox: { installed: true, tier: "slim" },
    agents: { installed: false },
    ...overrides,
  };
}

/** Answers `image ls` with the given tags and lets every removal succeed. */
function dockerWith(local: string[], refused: string[] = []) {
  mocks.runCommand.mockImplementation(
    async (_command: string, args: string[]) => {
      const dockerArgs = args.slice(args.indexOf("image"));
      if (dockerArgs[1] === "ls") {
        return { stdout: `${local.join("\n")}\n`, stderr: "", exitCode: 0 };
      }
      return refused.includes(dockerArgs[2]!)
        ? { stdout: "", stderr: "conflict: image is being used", exitCode: 1 }
        : { stdout: "Untagged\n", stderr: "", exitCode: 0 };
    },
  );
}

function removals(): string[] {
  return mocks.runCommand.mock.calls
    .map(([, args]) => args as string[])
    .filter((args) => args.includes("rm"))
    .map((args) => args.at(-1)!);
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("installation images", () => {
  it("lists only the images the selected services run", () => {
    expect(
      installationImages(
        config({
          search: { provider: "brave", bundledInstalled: false },
          tts: { provider: "bundled", bundledInstalled: true, accelerator: "gpu", gpuVariant: "blackwell" },
          stt: { provider: "bundled", bundledInstalled: true, accelerator: "gpu" },
          voice: { installed: false },
          sandbox: { installed: true, tier: "full" },
        }),
      ),
    ).toEqual([
      "ghcr.io/yoloyash/overtchat-app:0.37.0",
      `docker.io/library/redis@${digest("a")}`,
      `ghcr.io/remsky/kokoro-fastapi-gpu@${digest("e")}`,
      "ghcr.io/yoloyash/overtchat-stt-gpu:0.1.1",
      "ghcr.io/yoloyash/overtchat-sandbox-full:0.2.0",
    ]);
  });
});

describe("unused image removal", () => {
  it("removes other versions of OvertChat images and keeps the ones in use", async () => {
    dockerWith([
      "ghcr.io/yoloyash/overtchat-app:0.35.0",
      "ghcr.io/yoloyash/overtchat-app:0.36.0",
      "ghcr.io/yoloyash/overtchat-app:0.37.0",
      "ghcr.io/yoloyash/overtchat-voice:0.1.3",
      "ghcr.io/yoloyash/overtchat-voice:0.1.4",
      "ghcr.io/yoloyash/overtchat-stt-cpu:0.1.1",
      "ghcr.io/yoloyash/overtchat-sandbox:0.2.0",
    ]);

    const removed = await removeUnusedImages(docker, config());

    expect(removed).toEqual([
      "ghcr.io/yoloyash/overtchat-app:0.35.0",
      "ghcr.io/yoloyash/overtchat-app:0.36.0",
      "ghcr.io/yoloyash/overtchat-voice:0.1.3",
    ]);
    expect(removals()).toEqual(removed);
    expect(mocks.runCommand).toHaveBeenCalledWith(
      "docker",
      expect.arrayContaining([
        "image",
        "ls",
        "--filter",
        "reference=ghcr.io/yoloyash/overtchat-app",
        "--filter",
        "reference=ghcr.io/yoloyash/overtchat-sandbox-full",
      ]),
      expect.anything(),
    );
  });

  it("removes the images of services that were turned off or switched", async () => {
    dockerWith([
      "ghcr.io/yoloyash/overtchat-app:0.37.0",
      "ghcr.io/yoloyash/overtchat-voice:0.1.4",
      "ghcr.io/yoloyash/overtchat-stt-cpu:0.1.1",
      "ghcr.io/yoloyash/overtchat-stt-gpu:0.1.1",
      "ghcr.io/yoloyash/overtchat-sandbox:0.2.0",
      "ghcr.io/yoloyash/overtchat-sandbox-full:0.2.0",
    ]);
    const previous = config();

    const removed = await removeUnusedImages(
      docker,
      config({
        tts: { provider: "disabled", bundledInstalled: false },
        stt: { provider: "bundled", bundledInstalled: true, accelerator: "gpu" },
        voice: { installed: false },
        sandbox: { installed: true, tier: "full" },
      }),
      installationImages(previous),
    );

    expect(removed.sort()).toEqual([
      `ghcr.io/remsky/kokoro-fastapi-cpu@${digest("c")}`,
      "ghcr.io/yoloyash/overtchat-sandbox:0.2.0",
      "ghcr.io/yoloyash/overtchat-stt-cpu:0.1.1",
      "ghcr.io/yoloyash/overtchat-voice:0.1.4",
    ]);
  });

  it("removes a replaced pinned image by its exact reference only", async () => {
    dockerWith(["ghcr.io/yoloyash/overtchat-app:0.37.0"]);
    const previous = config({
      redisImage: `docker.io/library/redis@${digest("1")}`,
      searxngImage: `docker.io/searxng/searxng@${digest("2")}`,
    });

    const removed = await removeUnusedImages(
      docker,
      config({ voice: { installed: false }, sandbox: { installed: false, tier: "slim" } }),
      installationImages(previous),
    );

    expect(removed).toEqual([
      `docker.io/library/redis@${digest("1")}`,
      `docker.io/searxng/searxng@${digest("2")}`,
      "ghcr.io/yoloyash/overtchat-voice:0.1.4",
      "ghcr.io/yoloyash/overtchat-sandbox:0.2.0",
    ]);
    // Shared repositories are never listed or swept.
    for (const [, args] of mocks.runCommand.mock.calls) {
      expect((args as string[]).join(" ")).not.toMatch(
        /reference=\S*(redis|searxng|kokoro|caddy|frpc)/u,
      );
    }
  });

  it("never forces a removal and does not report images Docker kept", async () => {
    dockerWith(
      [
        "ghcr.io/yoloyash/overtchat-app:0.36.0",
        "ghcr.io/yoloyash/overtchat-app:0.37.0",
      ],
      ["ghcr.io/yoloyash/overtchat-app:0.36.0"],
    );

    const removed = await removeUnusedImages(docker, config());

    expect(removed).toEqual([]);
    expect(removals()).toEqual(["ghcr.io/yoloyash/overtchat-app:0.36.0"]);
    for (const [, args] of mocks.runCommand.mock.calls) {
      expect(args).not.toContain("--force");
      expect(args).not.toContain("-f");
      expect(args).not.toContain("prune");
    }
  });

  it("ignores untagged images and repositories that only look similar", async () => {
    dockerWith([
      "ghcr.io/yoloyash/overtchat-app:<none>",
      "ghcr.io/yoloyash/overtchat-application:1.0.0",
      "ghcr.io/yoloyash/overtchat-app-extra:0.36.0",
      "example.com/ghcr.io/yoloyash/overtchat-app:0.36.0",
      "overtchat-app:dogfood-1",
      "",
    ]);

    expect(await removeUnusedImages(docker, config())).toEqual([]);
    expect(removals()).toEqual([]);
  });

  it("leaves published images alone on a development installation", async () => {
    dockerWith(["ghcr.io/yoloyash/overtchat-app:0.36.0"]);

    const removed = await removeUnusedImages(
      docker,
      config({ appImage: "overtchat-app:setup-dev" }),
      ["ghcr.io/yoloyash/overtchat-app:0.36.0"],
    );

    expect(removed).toEqual([]);
    expect(mocks.runCommand).not.toHaveBeenCalled();
  });

  it("keeps a local development build when the installation moves to a release", async () => {
    dockerWith(["ghcr.io/yoloyash/overtchat-app:0.37.0"]);
    const previous = config({
      appImage: "overtchat-app:setup-dev",
      voiceImage: "overtchat-voice:setup-dev",
    });

    expect(
      await removeUnusedImages(docker, config(), installationImages(previous)),
    ).toEqual([]);
    expect(removals()).toEqual([]);
  });

  it("still removes the previous images when listing fails", async () => {
    mocks.runCommand.mockImplementation(
      async (_command: string, args: string[]) =>
        args.includes("ls")
          ? { stdout: "", stderr: "error", exitCode: 1 }
          : { stdout: "", stderr: "", exitCode: 0 },
    );

    expect(
      await removeUnusedImages(docker, config(), [
        "ghcr.io/yoloyash/overtchat-app:0.36.0",
        "ghcr.io/yoloyash/overtchat-app:0.37.0",
      ]),
    ).toEqual(["ghcr.io/yoloyash/overtchat-app:0.36.0"]);
  });

  it("does not fail the caller when Docker cannot be run", async () => {
    mocks.runCommand.mockRejectedValue(new Error("spawn docker ENOENT"));

    await expect(
      removeUnusedImages(docker, config(), [
        "ghcr.io/yoloyash/overtchat-app:0.36.0",
      ]),
    ).resolves.toEqual([]);
  });

  it("runs through sudo when Docker needs it", async () => {
    dockerWith(["ghcr.io/yoloyash/overtchat-app:0.36.0"]);

    await removeUnusedImages(
      { command: "sudo", prefix: ["docker"] },
      config(),
    );

    expect(mocks.runCommand).toHaveBeenCalledWith(
      "sudo",
      ["docker", "image", "rm", "ghcr.io/yoloyash/overtchat-app:0.36.0"],
      expect.anything(),
    );
  });
});
