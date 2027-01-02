import { writeFile } from "node:fs/promises";
import path from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { startOmp } from "./client";
import { startModelFixture, toolCall } from "./model-fixture.test-helper";
import { ompProviderAdapter } from "../providers/omp";
import { AgentSessionRuntime } from "../runtime/registry";
import { configureLocalTestProcessSpawner } from "../runtime/local-process.test-helper";

beforeAll(configureLocalTestProcessSpawner);

// Real OMP and bash, with an isolated profile and a loopback model fixture.
// No configured model credentials or existing native sessions are used.
describe.runIf(process.env.RUN_OMP_BACKGROUND_INTEGRATION === "1")("installed OMP background work", () => {
  it.each(["finish", "abort"] as const)("handles a real async bash job: %s", async (action) => {
    let releaseReply!: () => void;
    const replyHeld = new Promise<void>((resolve) => { releaseReply = resolve; });
    const fixture = await startModelFixture(async (request) => {
      if (request === 1) {
        return toolCall("background-bash", "bash", { command: "while [ ! -f release-job ]; do sleep 0.1; done; echo BACKGROUND_DONE", timeout: 20, async: true });
      }
      // Hold the answer so Stop lands mid-turn while the job runs.
      if (request === 2 && action === "abort") await replyHeld;
      return { delta: { content: request === 2 ? "Answer finished; background work continues." : "Background result received." }, finish: "stop" };
    });
    const { root, agentDirectory } = fixture;
    const client = startOmp({ transport: "local" }, {
      executable: process.env.OMP_COMMAND ?? "omp", cwd: root,
      env: { PI_CODING_AGENT_DIR: agentDirectory }, model: "fixture/fixture",
      extraArgs: ["--no-extensions", "--no-skills", "--no-rules", "--no-lsp", "--no-pty", "--no-title", "--tools", "bash"],
    });
    const events: Array<Record<string, unknown>> = [];
    client.onEvent((event) => events.push(event));
    const starts = () => events.filter((event) => event.type === "agent_start").length;
    let runtime: AgentSessionRuntime | undefined;
    try {
      const state = await client.getState();
      runtime = new AgentSessionRuntime("session", "connection", "workspace", ompProviderAdapter, client, {
        state, messages: [], models: [], commands: [], stats: await client.getSessionStats(),
      }, {}, async () => [], async () => {}, async () => {}, [], () => {});
      await runtime.command({ type: "prompt", message: "Start the background fixture." });
      if (action === "abort") {
        await vi.waitFor(() => expect(fixture.requests).toBe(2), { timeout: 15_000 });
        await expect(client.getState()).resolves.toMatchObject({ isStreaming: true, hasPendingAsyncWork: true });
        await runtime.command({ type: "abort" });
        // Stop ends the turn, but OMP's native abort leaves async jobs running.
        expect(runtime.snapshot()).toMatchObject({ status: "idle", activeTurn: null });
        await expect(client.getState()).resolves.toMatchObject({ isStreaming: false, hasPendingAsyncWork: true });
      } else {
        // Yielding to the job hands control back.
        await vi.waitFor(() => expect(events).toContainEqual(expect.objectContaining({
          type: "agent_end", yielded: true, isTerminal: false, awaitingAsyncWork: true,
        })), { timeout: 15_000 });
        await vi.waitFor(() => expect(runtime!.snapshot()).toMatchObject({ status: "idle", activeTurn: null }), { timeout: 5_000 });
        await expect(client.getState()).resolves.toMatchObject({ isStreaming: false, hasPendingAsyncWork: true, isSettled: false });
        // A message sends right away while the job keeps running.
        await runtime.command({ type: "prompt", message: "Are you still there?" });
        await vi.waitFor(() => {
          expect(fixture.requests).toBe(3);
          expect(runtime!.snapshot()).toMatchObject({ status: "idle", activeTurn: null });
        }, { timeout: 15_000 });
        await expect(client.getState()).resolves.toMatchObject({ hasPendingAsyncWork: true });
      }
      const startsBeforeRelease = starts();
      await writeFile(path.join(root, "release-job"), "release");
      await vi.waitFor(async () => {
        await expect(client.getState()).resolves.toMatchObject({ hasPendingAsyncWork: false });
        if (action === "finish") expect(starts()).toBeGreaterThan(startsBeforeRelease);
        expect(runtime!.snapshot()).toMatchObject({ status: "idle", activeTurn: null });
      }, { timeout: 15_000 });
      expect(runtime.snapshot().error).toBeUndefined();
    } finally {
      // Release even on failure so no test-owned shell can outlive cleanup.
      releaseReply();
      await writeFile(path.join(root, "release-job"), "release");
      if (runtime) await runtime.stop();
      else await client.stop();
      await fixture.close();
    }
  }, 45_000);

  // can1357/oh-my-pi#14948: a failed todo call queues hidden next-turn
  // context, so native isSettled stays false after the session goes quiet.
  it("settles after a failed todo call leaves hidden next-turn context", async () => {
    const fixture = await startModelFixture((request) => request === 1
      ? toolCall("broken-todo", "todo", { ops: "not-a-list" })
      : { delta: { content: "Finished without todo progress." }, finish: "stop" });
    const client = startOmp({ transport: "local" }, {
      executable: process.env.OMP_COMMAND ?? "omp", cwd: fixture.root,
      env: { PI_CODING_AGENT_DIR: fixture.agentDirectory }, model: "fixture/fixture",
      extraArgs: ["--no-extensions", "--no-skills", "--no-rules", "--no-lsp", "--no-pty", "--no-title", "--tools", "todo"],
    });
    const events: Array<Record<string, unknown>> = [];
    client.onEvent((event) => events.push(event));
    let runtime: AgentSessionRuntime | undefined;
    try {
      const state = await client.getState();
      runtime = new AgentSessionRuntime("session", "connection", "workspace", ompProviderAdapter, client, {
        state, messages: [], models: [], commands: [], stats: await client.getSessionStats(),
      }, {}, async () => [], async () => {}, async () => {}, [], () => {});
      await runtime.command({ type: "prompt", message: "Use the todo fixture." });
      await vi.waitFor(() => expect(events).toContainEqual(expect.objectContaining({ type: "agent_end", isTerminal: true })), { timeout: 15_000 });
      await vi.waitFor(() => expect(runtime!.snapshot()).toMatchObject({ status: "idle", activeTurn: null }), { timeout: 5_000 });
      await expect(client.getState()).resolves.toMatchObject({
        isStreaming: false, hasPendingAsyncWork: false, isSettled: false, queuedMessageCount: 1,
        queuedMessages: { steering: [], followUp: [] },
      });
      expect(runtime.snapshot().error).toBeUndefined();
    } finally {
      if (runtime) await runtime.stop();
      else await client.stop();
      await fixture.close();
    }
  }, 30_000);
});
