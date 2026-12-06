import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createServer, type ServerResponse } from "node:http";
import os from "node:os";
import path from "node:path";
import { OpenCode } from "@opencode/client";
import {
  configureHostEnvironmentResolver,
  configureManagedProcessSpawner,
  configureProcessSpawner,
  configureTcpTunnelOpener,
  executeOnHost,
  type HostTarget,
} from "@overtchat/agent-runtime";
import {
  fetchOpenCodeCatalog,
  startOpenCodeRuntime,
} from "@overtchat/agent-runtime/opencode/dispatch";
import { openCodeServerPool } from "@overtchat/agent-runtime/opencode/server";
import { describe, expect, it, vi } from "vitest";
import { ConnectorProcessHost } from "./runtime.js";

const enabled = process.env.RUN_OPENCODE_LIFECYCLE_INTEGRATION === "1";
const targets: HostTarget[] = [
  { transport: "local" },
  ...(process.env.OPENCODE_SSH_ALIASES ?? "")
    .split(",")
    .filter(Boolean)
    .map((alias) => ({ transport: "ssh" as const, alias })),
];

async function localModel(workspace: string) {
  const pending = new Set<ServerResponse>();
  const requests: string[] = [];
  const server = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    requests.push(body);
    const data = (delta: object, finish_reason: string | null = null) =>
      `data: ${JSON.stringify({
        id: "fixture", object: "chat.completion.chunk", created: 1, model: "fixture",
        choices: [{ index: 0, delta, finish_reason }],
      })}\n\n`;
    response.writeHead(200, { "content-type": "text/event-stream" });
    const messages: { role?: string; content?: unknown }[] = JSON.parse(body).messages ?? [];
    const prompt = JSON.stringify(messages.findLast((message) => message.role === "user")?.content ?? "");
    if (prompt.includes("run-a-command") && messages.at(-1)?.role !== "tool") {
      response.write(data({
        role: "assistant",
        tool_calls: [{
          index: 0, id: `call_${messages.length}`, type: "function",
          function: { name: "shell", arguments: JSON.stringify({ command: "echo fixture" }) },
        }],
      }));
      response.end(`${data({}, "tool_calls")}data: [DONE]\n\n`);
      return;
    }
    response.write(data({ role: "assistant", content: "Streaming fixture response" }));
    if (body.includes("hold-this-turn")) {
      pending.add(response);
      response.once("close", () => pending.delete(response));
    } else {
      response.end(`${data({}, "stop")}data: [DONE]\n\n`);
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing test model address");
  await writeFile(path.join(workspace, "opencode.json"), JSON.stringify({
    model: "fixture/fixture",
    agents: { title: { disabled: true } },
    permissions: [{ action: "shell", resource: "*", effect: "ask" }],
    providers: {
      fixture: {
        package: "@opencode/ai/providers/openai-compatible",
        settings: { baseURL: `http://127.0.0.1:${address.port}/v1`, apiKey: "fixture" },
        models: { fixture: { limit: { context: 16_000, output: 1_000 } } },
      },
    },
  }));
  return {
    pending,
    requests,
    async close() {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

function configure(host: ConnectorProcessHost): void {
  configureProcessSpawner(host.spawn);
  configureManagedProcessSpawner(host.spawnManaged);
  configureHostEnvironmentResolver(host.inspectEnvironment);
  configureTcpTunnelOpener(host.openTcpTunnel);
}

async function waitUntil(
  condition: () => Promise<boolean>,
  timeout = 15_000,
): Promise<void> {
  const deadline = Date.now() + timeout;
  while (!(await condition())) {
    if (Date.now() >= deadline)
      throw new Error("Timed out waiting for OpenCode lifecycle state");
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

async function fixture(target: HostTarget) {
  const root = await mkdtemp(
    path.join(os.tmpdir(), "overtchat-opencode-ledger-"),
  );
  const directory = path.join(root, "ledger");
  await mkdir(directory);
  const host = new ConnectorProcessHost(directory);
  configure(host);
  const executable =
    target.transport === "local"
      ? (process.env.OPENCODE_COMMAND ?? "opencode")
      : "opencode";
  const workspace = target.transport === "local"
    ? path.join(root, "workspace")
    : (await executeOnHost(target, {
        command: "/bin/sh",
        args: ["-c", 'mktemp -d "${TMPDIR:-/tmp}/overtchat-opencode-lifecycle.XXXXXX"'],
      })).stdout.trim();
  if (target.transport === "local") {
    await mkdir(workspace);
    for (const kind of ["CACHE", "CONFIG", "DATA", "STATE"]) {
      vi.stubEnv(`XDG_${kind}_HOME`, path.join(root, kind.toLowerCase()));
    }
  }
  return {
    host,
    directory,
    executable,
    workspace,
    async close() {
      // The remote folder goes through the host, so it has to go first.
      if (target.transport === "ssh") await executeOnHost(target, {
        command: "rm", args: ["-rf", "--", workspace],
      });
      await host.stop();
      vi.unstubAllEnvs();
      // Do not discard recovery evidence if a test fails to clean up a helper.
      expect(await readdir(directory)).toEqual([]);
      await rm(root, { recursive: true, force: true });
    },
  };
}

describe.runIf(enabled).each(targets)(
  "OpenCode lifecycle on $transport $alias",
  (target) => {
    it("stops a session without stopping another session's shared server", async () => {
      const setup = await fixture(target);
      const keeper = await openCodeServerPool.acquire(target, setup.executable);
      // The model fixture listens on this machine and uses OpenCode 2 config,
      // so other targets check the shared server without a running turn.
      const model = target.transport === "local" && keeper.api === 2
        ? await localModel(setup.workspace)
        : undefined;
      const launch = { executable: setup.executable, cwd: setup.workspace };
      let first: Awaited<ReturnType<typeof startOpenCodeRuntime>> | undefined;
      let second: typeof first;
      try {
        first = await startOpenCodeRuntime(target, launch);
        second = await startOpenCodeRuntime(target, launch);
        const secondId = (await second.getState()).sessionId;
        if (model) {
          const events: unknown[] = [];
          first.onEvent((event) => events.push(event));
          await first.prompt("hold-this-turn", [], { clientMessageId: "fixture-prompt" });
          await waitUntil(async () => (await first!.getState()).isStreaming === true && model.pending.size > 0);
          await vi.waitFor(() => expect(events).toContainEqual(
            expect.objectContaining({ type: "message_update", message: expect.objectContaining({ role: "assistant" }) }),
          ));
        }
        await first.stop();
        if (model) await waitUntil(async () => model.pending.size === 0);
        await expect(second.setSessionName("Still connected")).resolves.toBeDefined();
        await expect(second.getState()).resolves.toMatchObject({ sessionId: secondId, sessionName: "Still connected" });
      } finally {
        await first?.stop();
        await second?.stop();
        await model?.close();
        await keeper.release();
        await setup.close();
      }
    }, 90_000);

    it("routes OpenCode 2 forms to their own session", async ({ skip }) => {
      const setup = await fixture(target);
      const keeper = await openCodeServerPool.acquire(target, setup.executable);
      if (keeper.api !== 2) {
        await keeper.release();
        await setup.close();
        skip("OpenCode 1 has no forms");
      }
      const sdk = OpenCode.make({ baseUrl: keeper.baseUrl, headers: keeper.headers });
      const launch = { executable: setup.executable, cwd: setup.workspace };
      const first = await startOpenCodeRuntime(target, launch);
      const second = await startOpenCodeRuntime(target, launch);
      try {
        const firstID = (await first.getState()).sessionId as string;
        const secondID = (await second.getState()).sessionId as string;
        const seen = vi.fn();
        first.onEvent(seen);
        const fields = [{ type: "string", key: "answer", required: true }] as const;
        await sdk.session.form.create({ sessionID: secondID, title: "Other", fields });
        const form = await sdk.session.form.create({ sessionID: firstID, title: "Current", fields });
        await vi.waitFor(() => expect(seen).toHaveBeenCalledWith(
          expect.objectContaining({ type: "interaction_request", id: `opencode:form:${form.id}` }),
        ));
        expect(seen.mock.calls.filter(([event]) => event.type === "interaction_request")).toHaveLength(1);
        await first.respondToInteraction(`opencode:form:${form.id}`, { value: "response" });
        await expect(sdk.session.form.list({ sessionID: firstID })).resolves.toEqual([]);
        await expect(sdk.session.form.list({ sessionID: secondID })).resolves.toHaveLength(1);
      } finally {
        await first.stop();
        await second.stop();
        await keeper.release();
        await setup.close();
      }
    }, 60_000);

    it.skipIf(target.transport !== "local")(
      "runs OpenCode 2 turns in the modes a cold server reports",
      async ({ skip }) => {
        const setup = await fixture(target);
        const probe = await openCodeServerPool.acquire(target, setup.executable);
        const api = probe.api;
        // No lease is kept, so every catalog read and session start below
        // meets a server that is still loading its workspace.
        await probe.release();
        if (api !== 2) {
          await setup.close();
          skip("OpenCode 1 loads its catalog before it reports ready");
        }
        const model = await localModel(setup.workspace);
        try {
          for (let round = 0; round < 3; round += 1) {
            const catalog = await fetchOpenCodeCatalog(target, setup.executable, setup.workspace);
            expect(catalog.models.find((item) => item.isDefault)?.id).toBe("fixture/fixture");
            expect(catalog.modes.map((mode) => mode.id)).toEqual(["build", "plan"]);
            expect(catalog.defaultModeId).toBe("build");
            const runtime = await startOpenCodeRuntime(target, {
              executable: setup.executable,
              cwd: setup.workspace,
              model: "fixture/fixture",
              modeId: catalog.defaultModeId!,
            });
            try {
              const events: { type: string; status?: string }[] = [];
              runtime.onEvent((event) => events.push(event as { type: string }));
              const turnEnds = () => events.filter((event) => event.type === "turn_end");
              await expect(runtime.getState()).resolves.toMatchObject({ modeId: "build" });
              await runtime.prompt("first", [], { clientMessageId: `mode-${round}-build` });
              await waitUntil(async () => turnEnds().length === 1);
              await runtime.setMode("plan");
              await runtime.prompt("second", [], { clientMessageId: `mode-${round}-plan` });
              await waitUntil(async () => turnEnds().length === 2);
              expect(turnEnds().map((event) => event.status)).toEqual(["completed", "completed"]);
              expect(events.filter((event) => event.type === "rpc_error")).toEqual([]);
            } finally {
              await runtime.stop();
            }
          }
        } finally {
          await model.close();
          await setup.close();
        }
      },
      120_000,
    );

    it.skipIf(target.transport !== "local")(
      "attaches an OpenCode 2 skill named by a slash command",
      async ({ skip }) => {
        const setup = await fixture(target);
        const keeper = await openCodeServerPool.acquire(target, setup.executable);
        if (keeper.api !== 2) {
          await keeper.release();
          await setup.close();
          skip("OpenCode 1 lists skills as commands");
        }
        const skill = path.join(setup.workspace, ".opencode", "skills", "fixture-skill");
        await mkdir(skill, { recursive: true });
        await writeFile(
          path.join(skill, "SKILL.md"),
          "---\nname: fixture-skill\ndescription: A skill for this test\n---\n\nFIXTURE-SKILL-BODY\n",
        );
        const model = await localModel(setup.workspace);
        const runtime = await startOpenCodeRuntime(target, {
          executable: setup.executable,
          cwd: setup.workspace,
        });
        try {
          await expect(runtime.getCommands!()).resolves.toContainEqual(
            { name: "fixture-skill", description: "A skill for this test", source: "skill" },
          );
          const events: { type: string; status?: string }[] = [];
          runtime.onEvent((event) => events.push(event as { type: string }));
          const turnEnds = () => events.filter((event) => event.type === "turn_end");
          await runtime.prompt("/fixture-skill go", [], { clientMessageId: "skill-1" });
          await waitUntil(async () => turnEnds().length === 1);
          expect(model.requests.join("\n")).toContain("FIXTURE-SKILL-BODY");
          await runtime.prompt("/fixture-skill", [], { clientMessageId: "skill-2" });
          await waitUntil(async () => turnEnds().length === 2);
          expect(turnEnds().map((event) => event.status)).toEqual(["completed", "completed"]);
          expect(model.requests.at(-1)).toContain("Use the fixture-skill skill.");
        } finally {
          await runtime.stop();
          await model.close();
          await keeper.release();
          await setup.close();
        }
      },
      90_000,
    );

    it.skipIf(target.transport !== "local")(
      "asks again after OpenCode 2 drops an unanswered permission request",
      async ({ skip }) => {
        const setup = await fixture(target);
        const keeper = await openCodeServerPool.acquire(target, setup.executable);
        if (keeper.api !== 2) {
          await keeper.release();
          await setup.close();
          skip("OpenCode 1 reports a permission request it drops");
        }
        const model = await localModel(setup.workspace);
        const runtime = await startOpenCodeRuntime(target, {
          executable: setup.executable,
          cwd: setup.workspace,
        });
        try {
          const events: { type: string; id?: string; status?: string; toolDetail?: unknown }[] = [];
          runtime.onEvent((event) => events.push(event as { type: string }));
          const requests = () => events.filter((event) => event.type === "interaction_request");
          const turnEnds = () => events.filter((event) => event.type === "turn_end");
          await runtime.prompt("run-a-command", [], { clientMessageId: "permission-1" });
          await waitUntil(async () => requests().length === 1);
          expect(requests()[0]).toMatchObject({
            toolName: "shell",
            toolDetail: { type: "shell", command: "echo fixture" },
          });
          // Interrupting the turn drops the request without a reply event.
          await runtime.abort();
          await waitUntil(async () => turnEnds().length === 1);
          await vi.waitFor(() => expect(events).toContainEqual(
            { type: "interaction_resolved", id: requests()[0].id },
          ));
          await runtime.prompt("run-a-command", [], { clientMessageId: "permission-2" });
          await waitUntil(async () => requests().length === 2);
          expect(requests()[1].id).not.toBe(requests()[0].id);
          await runtime.respondToInteraction(requests()[1].id!, { value: "Allow once" });
          await waitUntil(async () => turnEnds().length === 2);
          expect(turnEnds()[1].status).toBe("completed");
        } finally {
          await runtime.stop();
          await model.close();
          await keeper.release();
          await setup.close();
        }
      },
      90_000,
    );

    it.skipIf(target.transport !== "ssh")(
      "retries failed SSH cleanup before launching another server",
      async () => {
        const setup = await fixture(target);
        const first = await openCodeServerPool.acquire(
          target,
          setup.executable,
        );
        const [file] = await readdir(setup.directory);
        const record = JSON.parse(
          await readFile(path.join(setup.directory, file), "utf8"),
        );
        const blockedPath = await mkdtemp(
          path.join(os.tmpdir(), "overtchat-ssh-outage-"),
        );
        await writeFile(
          path.join(blockedPath, "ssh"),
          "#!/bin/sh\nexit 255\n",
          { mode: 0o700 },
        );
        const originalPath = process.env.PATH;
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        let replacement:
          | Awaited<ReturnType<typeof openCodeServerPool.acquire>>
          | undefined;
        try {
          // Only new control connections fail. Existing sessions and the hosts'
          // actual networking are unaffected by this fixture-local executable.
          process.env.PATH = `${blockedPath}:${originalPath}`;
          await expect(first.release()).rejects.toThrow();
          expect(await readdir(setup.directory)).toContain(file);
          process.env.PATH = originalPath;
          replacement = await openCodeServerPool.acquire(
            target,
            setup.executable,
          );
          await expect(
            executeOnHost(target, {
              command: "kill",
              args: ["-0", String(record.root.pid)],
            }),
          ).rejects.toThrow();
          expect(await readdir(setup.directory)).not.toContain(file);
          expect(await readdir(setup.directory)).toHaveLength(1);
        } finally {
          if (originalPath === undefined) delete process.env.PATH;
          else process.env.PATH = originalPath;
          warn.mockRestore();
          await replacement?.release();
          await rm(blockedPath, { recursive: true, force: true });
          await setup.close();
        }
      },
      90_000,
    );

    it.skipIf(process.platform === "win32" && target.transport === "local")("recovers its recorded OpenCode server after the connector is killed", async () => {
      const setup = await fixture(target);
      const script = `
      import { ConnectorProcessHost } from ${JSON.stringify(new URL("./runtime.ts", import.meta.url).href)};
      const host = new ConnectorProcessHost(process.argv[1]);
      const target = JSON.parse(process.argv[2]);
      const child = await host.spawnManaged(target, {
        command: process.argv[3],
        args: ["serve", "--hostname", "127.0.0.1", "--port", "0"],
        cwd: process.argv[4], shellMode: "interactive",
        env: { OPENCODE_PASSWORD: "overtchat-lifecycle-test" },
      });
      child.stdin.end();
      let output = "";
      const inspect = (chunk) => {
        output += chunk.toString();
        if (output.includes("server listening on")) console.log("READY");
      };
      child.stdout.on("data", inspect);
      child.stderr.on("data", inspect);
    `;
      const connector = spawn(
        process.execPath,
        [
          "--import",
          "tsx",
          "--input-type=module",
          "-e",
          script,
          setup.directory,
          JSON.stringify(target),
          setup.executable,
          setup.workspace,
        ],
        { stdio: ["ignore", "pipe", "pipe"] },
      );
      let output = "";
      let errors = "";
      connector.stdout.on("data", (chunk) => {
        output += chunk.toString();
      });
      connector.stderr.on("data", (chunk) => {
        errors += chunk.toString();
      });
      const exited = new Promise<void>((resolve) =>
        connector.once("exit", () => resolve()),
      );
      try {
        await waitUntil(async () => {
          if (connector.exitCode !== null)
            throw new Error(`Connector fixture exited: ${errors}`);
          return output.includes("READY");
        }, 45_000);
        const [file] = await readdir(setup.directory);
        const record = JSON.parse(
          await readFile(path.join(setup.directory, file), "utf8"),
        );
        connector.kill("SIGKILL");
        await exited;
        const running = await executeOnHost(target, {
          command: "ps",
          args: ["-p", String(record.root.pid), "-o", "stat="],
        });
        expect(running.stdout.trim()).not.toMatch(/^Z/u);
        await setup.host.reap();
        expect(await readdir(setup.directory)).toEqual([]);
        await expect(
          executeOnHost(target, {
            command: "kill",
            args: ["-0", String(record.root.pid)],
          }),
        ).rejects.toThrow();
      } finally {
        connector.kill("SIGKILL");
        await exited;
        await setup.host.reap();
        await setup.close();
      }
    }, 90_000);
  },
);
