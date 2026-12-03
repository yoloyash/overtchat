import { beforeAll, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startPi } from "./client";
import { probePiConnection, probePiTarget } from "./probe";
import { piProviderAdapter } from "../providers/pi";
import { configureLocalTestProcessSpawner } from "../runtime/local-process.test-helper";

const runIntegration = process.env.RUN_PI_INTEGRATION === "1";
const connectorId =
  process.env.OVERTCHAT_TEST_CONNECTOR_ID ??
  "11111111-1111-4111-8111-111111111111";
const fixtureDirectory = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "fixtures",
);

beforeAll(configureLocalTestProcessSpawner);

describe.runIf(runIntegration)("installed Pi integration", () => {
  it.each([
    {
      path: "connection probe",
      start: (executable: string) => probePiTarget({ transport: "local" }, executable),
    },
    {
      path: "workspace catalog",
      start: (executable: string, cwd: string) =>
        piProviderAdapter.fetchCatalog({ transport: "local" }, { executable, cwd }),
    },
    {
      path: "session",
      start: async (executable: string, cwd: string) => {
        const client = startPi({ transport: "local" }, { executable, cwd });
        try {
          return await client.getState();
        } finally {
          await client.stop();
        }
      },
    },
  ])("explains why a $path fails when an extension asks a question at startup", async ({ start }) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "overtchat-pi-question-"));
    const agentDir = path.join(root, "agent");
    const extensions = path.join(agentDir, "extensions");
    try {
      fs.mkdirSync(extensions, { recursive: true });
      fs.copyFileSync(
        path.join(fixtureDirectory, "startup-question.js"),
        path.join(extensions, "startup-question.js"),
      );
      vi.stubEnv("PI_CODING_AGENT_DIR", agentDir);
      vi.stubEnv("PI_OFFLINE", "1");
      vi.stubEnv("OPENAI_API_KEY", "overtchat-test-key");
      await expect(start(process.env.PI_COMMAND ?? "pi", root))
        .rejects.toThrow("an extension asked a question at startup");
    } finally {
      vi.unstubAllEnvs();
      fs.rmSync(root, { recursive: true, force: true });
    }
  }, 150_000);

  it.each([
    {
      path: "connection probe",
      discover: (executable: string) => probePiTarget({ transport: "local" }, executable),
    },
    {
      path: "workspace catalog",
      discover: (executable: string, cwd: string) =>
        piProviderAdapter.fetchCatalog({ transport: "local" }, { executable, cwd }),
    },
  ])(
    "includes an extension model in the $path",
    async ({ discover }) => {
      const root = fs.mkdtempSync(path.join(os.tmpdir(), "overtchat-pi-models-"));
      const agentDir = path.join(root, "agent");
      const extensions = path.join(agentDir, "extensions");
      try {
        fs.mkdirSync(extensions, { recursive: true });
        fs.copyFileSync(
          path.join(fixtureDirectory, "rpc-provider.js"),
          path.join(extensions, "rpc-provider.js"),
        );
        vi.stubEnv("PI_CODING_AGENT_DIR", agentDir);
        vi.stubEnv("PI_OFFLINE", "1");
        vi.stubEnv("OPENAI_API_KEY", "overtchat-test-key");

        const { models } = await discover(process.env.PI_COMMAND ?? "pi", root);
        expect(models.find(({ id }) => id === "overtchat-test/extension-model"))
          .toMatchObject({
            provider: "pi",
            label: "Extension Model",
            metadata: { provider: "overtchat-test", modelId: "extension-model" },
          });
      } finally {
        vi.unstubAllEnvs();
        fs.rmSync(root, { recursive: true, force: true });
      }
    },
    150_000,
  );

  it.each([
    {
      path: "connection probe",
      discover: (executable: string) => probePiTarget({ transport: "local" }, executable),
    },
    {
      path: "workspace catalog",
      discover: (executable: string, cwd: string) =>
        piProviderAdapter.fetchCatalog({ transport: "local" }, { executable, cwd }),
    },
  ])(
    "makes no network requests in the $path, even with an expired login",
    async ({ discover }) => {
      const root = fs.mkdtempSync(path.join(os.tmpdir(), "overtchat-pi-offline-"));
      const agentDir = path.join(root, "agent");
      const authFile = path.join(agentDir, "auth.json");
      // An expired login is what makes an online Pi refresh a token at startup.
      const auth = JSON.stringify({
        anthropic: { type: "oauth", refresh: "test-refresh", access: "test-access", expires: 1 },
      });
      // Every request Pi makes goes to this listener, which records it and forwards nothing.
      const requests: string[] = [];
      const proxy = net.createServer((socket) => {
        socket.on("error", () => {});
        socket.once("data", (chunk) => {
          requests.push(chunk.toString().split("\r\n")[0] ?? "");
          socket.write("HTTP/1.1 200 Connection established\r\n\r\n");
        });
      });
      await new Promise<void>((resolve) => proxy.listen(0, "127.0.0.1", resolve));
      const proxyUrl = `http://127.0.0.1:${(proxy.address() as net.AddressInfo).port}`;
      try {
        fs.mkdirSync(agentDir, { recursive: true });
        fs.writeFileSync(authFile, auth);
        vi.stubEnv("PI_CODING_AGENT_DIR", agentDir);
        vi.stubEnv("PI_OFFLINE", undefined);
        vi.stubEnv("NO_PROXY", undefined);
        vi.stubEnv("no_proxy", undefined);
        vi.stubEnv("HTTP_PROXY", proxyUrl);
        vi.stubEnv("HTTPS_PROXY", proxyUrl);

        const { models } = await discover(process.env.PI_COMMAND ?? "pi", root);

        expect(models.some(({ id }) => id.startsWith("anthropic/"))).toBe(true);
        expect(requests).toEqual([]);
        expect(fs.readFileSync(authFile, "utf8")).toBe(auth);
      } finally {
        vi.unstubAllEnvs();
        await new Promise((resolve) => proxy.close(resolve));
        fs.rmSync(root, { recursive: true, force: true });
      }
    },
    150_000,
  );

  it(
    "starts RPC mode and discovers usable models",
    async () => {
      const probe = await probePiConnection({
        connectorId,
        provider: "pi",
        name: "Local Pi",
        transport: "local",
        executable: process.env.PI_COMMAND ?? "pi",
      });

      expect(probe.status).toBe("ready");
      if (probe.status !== "ready") throw new Error("Expected a ready probe.");
      expect(probe.version).toMatch(/^\d+\.\d+\.\d+/u);
      expect(probe.models.length).toBeGreaterThan(0);
      expect(probe.models[0]).toMatchObject({
        provider: expect.any(String),
        id: expect.any(String),
        contextWindow: expect.any(Number),
        cost: {
          input: expect.any(Number),
          output: expect.any(Number),
        },
      });
    },
    150_000,
  );

  it(
    "opens and controls a native persistent session without a model turn",
    async () => {
      const root = fs.mkdtempSync(
        path.join(os.tmpdir(), "overtchat-pi-session-"),
      );
      const workspace = path.join(root, "workspace");
      const sessions = path.join(root, "sessions");
      fs.mkdirSync(workspace);
      fs.mkdirSync(sessions);
      const client = startPi(
        { transport: "local" },
        {
          executable: process.env.PI_COMMAND ?? "pi",
          cwd: workspace,
          env: { PI_CODING_AGENT_SESSION_DIR: sessions },
          extraArgs: [
            "--no-extensions",
            "--no-skills",
            "--no-prompt-templates",
            "--no-context-files",
          ],
        },
      );

      try {
        const state = await client.getState();
        expect(state).toMatchObject({
          sessionId: expect.any(String),
          sessionFile: expect.any(String),
          isStreaming: false,
        });
        await client.setSessionName("OvertChat integration");
        await expect(client.getState()).resolves.toMatchObject({
          sessionName: "OvertChat integration",
        });
        await expect(client.getMessages()).resolves.toEqual({ messages: [] });
        await expect(client.getSessionStats()).resolves.toMatchObject({
          sessionId: state.sessionId,
          totalMessages: 0,
          cost: 0,
        });
      } finally {
        await client.stop();
        fs.rmSync(root, { recursive: true, force: true });
      }
    },
    60_000,
  );

  it(
    "discovers every remote command kind and executes an extension command",
    async () => {
      const root = fs.mkdtempSync(
        path.join(os.tmpdir(), "overtchat-pi-commands-"),
      );
      const workspace = path.join(root, "workspace");
      fs.mkdirSync(workspace);
      const client = startPi(
        { transport: "local" },
        {
          executable: process.env.PI_COMMAND ?? "pi",
          cwd: workspace,
          noSession: true,
          extraArgs: [
            "--no-extensions",
            "--extension",
            path.join(fixtureDirectory, "rpc-command.js"),
            "--no-prompt-templates",
            "--prompt-template",
            path.join(fixtureDirectory, "overtchat-test-prompt.md"),
            "--no-skills",
            "--skill",
            path.join(
              fixtureDirectory,
              "overtchat-test-skill",
              "SKILL.md",
            ),
            "--no-context-files",
          ],
        },
      );

      try {
        await expect(client.getCommands()).resolves.toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              name: "overtchat-test-name",
              source: "extension",
            }),
            expect.objectContaining({
              name: "overtchat-test-prompt",
              source: "prompt",
            }),
            expect.objectContaining({
              name: "skill:overtchat-test-skill",
              source: "skill",
            }),
          ]),
        );

        await client.prompt("/overtchat-test-name Slash commands work");

        await expect(client.getState()).resolves.toMatchObject({
          sessionName: "Slash commands work",
          messageCount: 0,
          isStreaming: false,
        });
        await expect(client.getMessages()).resolves.toEqual({ messages: [] });
        await expect(client.getSessionStats()).resolves.toMatchObject({
          totalMessages: 0,
          cost: 0,
        });
      } finally {
        await client.stop();
        fs.rmSync(root, { recursive: true, force: true });
      }
    },
    60_000,
  );
});
