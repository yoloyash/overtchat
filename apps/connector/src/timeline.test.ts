import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  appendFile,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  AGENT_TRANSCRIPT_ROW_CHARACTERS,
  type AgentRuntimeEnvelope,
  type AgentRuntimeSnapshot,
} from "@overtchat/agent-bridge";
import { ConnectorTimelineStore } from "./timeline.js";

const SESSION_ID = "session";
const PROVIDER_SESSION_ID = "provider-session";
const directories: string[] = [];
const stores: ConnectorTimelineStore[] = [];

function snapshot(
  sessionId = SESSION_ID,
  state: Record<string, unknown> = { isStreaming: false },
): AgentRuntimeSnapshot {
  return {
    sessionId,
    provider: "pi",
    capabilities: { steer: true },
    status: "idle",
    activeTurn: null,
    state,
    messages: [],
    models: [],
    commands: [],
    queuedMessages: [],
    stats: {
      sessionFile: null,
      sessionId: null,
      userMessages: 0,
      assistantMessages: 0,
      toolCalls: 0,
      toolResults: 0,
      totalMessages: 0,
      tokens: {
        input: 0,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
        total: 0,
      },
      cost: 0,
    },
  };
}

function runtimeEvent(
  data: Extract<AgentRuntimeEnvelope, { type: "runtime_event" }>["data"],
): AgentRuntimeEnvelope {
  return {
    epoch: "provider-runtime",
    sequence: 1,
    type: "runtime_event",
    data,
  };
}

function timelineFile(directory: string, sessionId = SESSION_ID): string {
  const name = createHash("sha256").update(sessionId).digest("hex");
  return path.join(directory, `${name}.jsonl`);
}

async function createStore(): Promise<{
  directory: string;
  file: string;
  store: ConnectorTimelineStore;
}> {
  const directory = await mkdtemp(
    path.join(os.tmpdir(), "overtchat-timeline-"),
  );
  directories.push(directory);
  const store = await ConnectorTimelineStore.open(directory);
  stores.push(store);
  return { directory, file: timelineFile(directory), store };
}

async function reopen(directory: string): Promise<ConnectorTimelineStore> {
  const store = await ConnectorTimelineStore.open(directory);
  stores.push(store);
  return store;
}

async function commit(
  store: ConnectorTimelineStore,
  data: Extract<AgentRuntimeEnvelope, { type: "runtime_event" }>["data"],
): Promise<AgentRuntimeEnvelope | null> {
  const pending = store.commit(SESSION_ID, runtimeEvent(data));
  await store.flush(SESSION_ID);
  return pending;
}

afterEach(async () => {
  await Promise.all(
    stores.splice(0).map((store) => store.close().catch(() => {})),
  );
  await Promise.all(
    directories.splice(0).map((directory) =>
      rm(directory, { recursive: true, force: true }),
    ),
  );
});

describe("connector session timeline", () => {
  it("re-keys a session whose provider moved it without disturbing its history", async () => {
    const { directory, store } = await createStore();
    const opened = await store.openSession(SESSION_ID, PROVIDER_SESSION_ID, snapshot());
    const answer = { role: "assistant", id: "answer", timestamp: 100, content: [{ type: "text", text: "Kept" }] };
    await commit(store, { type: "message_end", message: answer });
    const before = await store.sync(SESSION_ID, opened);
    const delivered: AgentRuntimeEnvelope[] = [];
    const { unsubscribe } = await store.subscribe(SESSION_ID, before.cursor, (envelope) => delivered.push(envelope));

    await store.moveSession(SESSION_ID, "continued-session");

    // Nothing is replayed to a client that is up to date, and nothing is reset.
    expect(delivered).toEqual([]);
    expect(await store.sync(SESSION_ID, before.cursor)).toEqual({ reset: false, cursor: before.cursor, events: [] });
    await expect(store.readTranscript(SESSION_ID, PROVIDER_SESSION_ID)).resolves.toBeNull();
    await expect(store.readTranscript(SESSION_ID, "continued-session")).resolves.toEqual([
      expect.objectContaining({ id: "answer" }),
    ]);
    unsubscribe();
    await store.close();
    const restored = await reopen(directory);
    await expect(restored.readTranscript(SESSION_ID, "continued-session")).resolves.toEqual([
      expect.objectContaining({ id: "answer" }),
    ]);
  });

  it("retains a completed Pi/OMP answer through continuation, replay, restart and native history recovery", async () => {
    const { directory, store } = await createStore();
    const initial = await store.openSession(
      SESSION_ID,
      PROVIDER_SESSION_ID,
      snapshot(),
    );
    const draft = {
      role: "assistant",
      timestamp: 100,
      content: [
        { type: "text", text: "## Draft\n\nKeep the completed answer." },
      ],
    };
    const continuation = { role: "assistant", timestamp: 200, content: [] };
    // Deliberately replay pre-fix events with no adapter-generated IDs.
    await commit(store, { type: "message_end", message: draft });
    await commit(store, { type: "todo_reminder" });
    await commit(store, { type: "agent_start" });
    await commit(store, { type: "message_start", message: continuation });
    await commit(store, {
      type: "message_end",
      message: {
        ...continuation,
        stopReason: "aborted",
        errorMessage: "Request was aborted",
      },
    });
    const replay = await store.sync(SESSION_ID, initial);
    expect(replay.reset).toBe(false);
    const expected = [
      draft,
      {
        ...continuation,
        stopReason: "aborted",
        errorMessage: "Request was aborted",
      },
    ];
    expect(await store.sync(SESSION_ID)).toMatchObject({
      reset: true,
      snapshot: { messages: expected },
    });
    await store.close();
    const restored = await reopen(directory);
    expect(await restored.sync(SESSION_ID)).toMatchObject({
      reset: true,
      snapshot: { messages: expected },
    });
    // Reopening a provider imports its authoritative history, which can also
    // restore answers absent from an older, already-compacted checkpoint.
    const native = expected.map((message, index) => ({
      ...message,
      id: `native-${index}`,
    }));
    await restored.openSession(SESSION_ID, PROVIDER_SESSION_ID, {
      ...snapshot(),
      messages: native,
    });
    expect(await restored.sync(SESSION_ID)).toMatchObject({
      reset: true,
      snapshot: { messages: native },
    });
  });

  it("bounds replay and initial history while retaining the full canonical transcript after restart", async () => {
    const { directory, store } = await createStore();
    const canonical = {
      ...snapshot(),
      messages: Array.from({ length: 25 }, (_, i) => ({
        id: `user-${i}`,
        role: "user",
        content: `prompt-${i}`,
        overtchatTurnId: `turn-${i}`,
      })),
    };
    const initial = await store.openSession(
      SESSION_ID,
      PROVIDER_SESSION_ID,
      canonical,
    );
    for (let i = 0; i < 3; i++)
      await store.commit(
        SESSION_ID,
        runtimeEvent({
          type: "overtchat_turn_update",
          turnId: "turn-24",
          messages: [
            {
              id: "user-24",
              role: "user",
              content: "x".repeat(3 * 1024 * 1024),
              overtchatTurnId: "turn-24",
            },
          ],
        }),
      );
    const sync = await store.sync(SESSION_ID, initial);
    expect(sync.reset).toBe(true);
    if (!sync.reset) throw new Error("Expected a bounded reset");
    expect(sync.snapshot.messages).toHaveLength(10);
    const before = sync.snapshot.history!.beforeCursor!;
    expect((await store.history(SESSION_ID, before)).messages).toHaveLength(10);
    await store.close();
    const restored = await reopen(directory);
    const saved = JSON.parse(
      (await readFile(timelineFile(directory), "utf8")).split("\n")[0]!,
    );
    expect(saved.snapshot.messages).toHaveLength(25);
    expect((await restored.history(SESSION_ID, before)).messages).toHaveLength(
      10,
    );
  });

  it("searches only the transcript older than the client's window, and survives a restart", async () => {
    const { directory, store } = await createStore();
    const canonical = {
      ...snapshot(),
      messages: Array.from({ length: 25 }, (_, i) => [
        {
          id: `user-${i}`,
          role: "user",
          content: i % 5 === 0 ? `Check the retry budget, pass ${i}` : `prompt-${i}`,
          overtchatTurnId: `turn-${i}`,
        },
        {
          id: `answer-${i}`,
          role: "assistant",
          content: [
            { type: "text", text: i === 3 ? "The **retry** budget is `3`. Retry budget kept." : `answer-${i}` },
          ],
          overtchatTurnId: `turn-${i}`,
        },
      ]).flat(),
    };
    await store.openSession(SESSION_ID, PROVIDER_SESSION_ID, canonical);
    const sync = await store.sync(SESSION_ID);
    if (!sync.reset) throw new Error("Expected a snapshot");
    // The window holds the last ten prompts: 15 to 24.
    expect(sync.snapshot.messages).toHaveLength(20);
    const before = sync.snapshot.history!.beforeCursor!;
    const search = await store.searchHistory(SESSION_ID, before, "Retry Budget");
    expect(search).toMatchObject({
      sessionId: SESSION_ID,
      anchor: before,
      cursor: sync.cursor,
      truncated: false,
    });
    // Prompts 0, 5 and 10, and reply 3 twice. Prompts 15 and 20 are loaded.
    expect(search.matches).toEqual([
      { index: 0, count: 1 },
      { index: 7, count: 2 },
      { index: 10, count: 1 },
      { index: 20, count: 1 },
    ]);
    const older = (await store.history(SESSION_ID, before)).beforeCursor!;
    expect(
      (await store.searchHistory(SESSION_ID, older, "retry budget")).matches,
    ).toEqual([{ index: 0, count: 1 }, { index: 7, count: 2 }]);
    await expect(
      store.searchHistory(SESSION_ID, "not an anchor", "retry"),
    ).rejects.toThrow("history changed");
    await store.close();
    const restored = await reopen(directory);
    expect(
      (await restored.searchHistory(SESSION_ID, before, "retry budget")).matches,
    ).toHaveLength(4);
  });

  it("persists a rewind with a new epoch even when the native session ID stays the same", async () => {
    const { directory, store } = await createStore();
    const old = {
      ...snapshot(),
      messages: [{ role: "user", id: "old", content: "Removed prompt" }],
    };
    const cursor = await store.openSession(
      SESSION_ID,
      PROVIDER_SESSION_ID,
      old,
    );
    const replacement = await store.openSession(
      SESSION_ID,
      PROVIDER_SESSION_ID,
      snapshot(),
      true,
    );
    expect(replacement.epoch).not.toBe(cursor.epoch);
    expect(await store.sync(SESSION_ID, cursor)).toMatchObject({
      reset: true,
      snapshot: { messages: [] },
    });
    await store.close();
    const restored = await reopen(directory);
    expect(await restored.sync(SESSION_ID, cursor)).toMatchObject({
      reset: true,
      cursor: replacement,
      snapshot: { messages: [] },
    });
  });

  it("persists an event before live delivery and restores its exact cursor", async () => {
    const { directory, file, store } = await createStore();
    const initial = await store.openSession(
      SESSION_ID,
      PROVIDER_SESSION_ID,
      snapshot(),
    );
    const delivered: AgentRuntimeEnvelope[] = [];
    const subscription = await store.subscribe(
      SESSION_ID,
      initial,
      (envelope) => {
        expect(readFileSync(file, "utf8")).toContain(
          `"sequence":${envelope.sequence}`,
        );
        delivered.push(envelope);
      },
    );

    const canonical = await commit(store, {
      type: "overtchat_status",
      status: "running",
      startedAt: 42,
    });

    expect(canonical).toMatchObject({
      epoch: initial.epoch,
      sequence: 1,
      type: "runtime_event",
    });
    expect(delivered).toEqual([canonical]);
    subscription.unsubscribe();
    await store.close();

    const restored = await reopen(directory);
    await expect(restored.sync(SESSION_ID, initial)).resolves.toEqual({
      reset: false,
      cursor: { epoch: initial.epoch, sequence: 1 },
      events: [canonical],
    });
    await expect(
      restored.sync(SESSION_ID, {
        epoch: initial.epoch,
        sequence: 1,
      }),
    ).resolves.toEqual({
      reset: false,
      cursor: { epoch: initial.epoch, sequence: 1 },
      events: [],
    });
  });

  it("replays reducer-derived timestamps into a deeply identical snapshot", async () => {
    const { directory, file, store } = await createStore();
    await store.openSession(SESSION_ID, PROVIDER_SESSION_ID, snapshot());
    const source = runtimeEvent({ type: "agent_start" });
    const commits = [
      store.commit(SESSION_ID, source),
      store.commit(
        SESSION_ID,
        runtimeEvent({ type: "command_output", text: "Current model" }),
      ),
      store.commit(
        SESSION_ID,
        runtimeEvent({
          type: "tool_execution_update",
          toolCallId: "call",
          toolName: "bash",
          partialResult: {
            content: [{ type: "text", text: "partial output" }],
          },
        }),
      ),
    ];
    await store.flush(SESSION_ID);
    const canonical = await Promise.all(commits);
    const before = await store.sync(SESSION_ID);

    expect(source.data).not.toHaveProperty("overtchatRecordedAt");
    expect(canonical).toEqual([
      expect.objectContaining({
        data: expect.objectContaining({ overtchatRecordedAt: expect.any(Number) }),
      }),
      expect.objectContaining({
        data: expect.objectContaining({ overtchatRecordedAt: expect.any(Number) }),
      }),
      expect.objectContaining({
        data: expect.objectContaining({ overtchatRecordedAt: expect.any(Number) }),
      }),
    ]);
    expect(await readFile(file, "utf8")).toContain("overtchatRecordedAt");
    expect(before).toMatchObject({
      reset: true,
      cursor: { sequence: 3 },
      snapshot: {
        activeTurn: { startedAt: expect.any(Number) },
        messages: [
          expect.objectContaining({ role: "custom", timestamp: expect.any(Number) }),
          expect.objectContaining({
            role: "toolResult",
            timestamp: expect.any(Number),
          }),
        ],
      },
    });

    await store.close();
    const restored = await reopen(directory);
    const after = await restored.sync(SESSION_ID);
    expect(after).toEqual(before);
  });

  it("does not duplicate a recorded output when a later runtime snapshot includes it", async () => {
    const { store } = await createStore();
    await store.openSession(SESSION_ID, PROVIDER_SESSION_ID, snapshot());
    await commit(store, {
      type: "command_output",
      text: "Current model: GPT-5.6",
      overtchatRecordedAt: 2_345,
    });
    const pending = store.commit(SESSION_ID, {
      epoch: "provider-runtime",
      sequence: 2,
      type: "snapshot",
      data: {
        ...snapshot(),
        messages: [
          {
            role: "custom",
            content: "Current model: GPT-5.6",
            display: true,
            timestamp: 2_345,
          },
        ],
      },
    });
    await store.flush(SESSION_ID);
    await pending;

    await expect(store.sync(SESSION_ID)).resolves.toMatchObject({
      reset: true,
      snapshot: {
        messages: [
          {
            role: "custom",
            content: "Current model: GPT-5.6",
            display: true,
            timestamp: 2_345,
          },
        ],
      },
    });
  });

  it("closes the subscribe catch-up race without duplicating live events", async () => {
    const { store } = await createStore();
    const initial = await store.openSession(
      SESSION_ID,
      PROVIDER_SESSION_ID,
      snapshot(),
    );
    const firstCommit = store.commit(
      SESSION_ID,
      runtimeEvent({ type: "overtchat_status", status: "running" }),
    );
    const live: AgentRuntimeEnvelope[] = [];
    const subscriptionPromise = store.subscribe(
      SESSION_ID,
      initial,
      (envelope) => live.push(envelope),
    );

    const [first, subscription] = await Promise.all([
      firstCommit,
      subscriptionPromise,
    ]);
    expect(subscription.sync).toEqual({
      reset: false,
      cursor: { epoch: initial.epoch, sequence: 1 },
      events: [first],
    });
    expect(live).toEqual([]);

    const second = await commit(store, {
      type: "overtchat_status",
      status: "idle",
    });
    expect(second).toMatchObject({ sequence: 2 });
    expect(live).toEqual([second]);
    subscription.unsubscribe();
  });

  it("returns deltas only for a retained cursor and resets invalid cursors", async () => {
    const { store } = await createStore();
    const initial = await store.openSession(
      SESSION_ID,
      PROVIDER_SESSION_ID,
      snapshot(),
    );
    const first = await commit(store, {
      type: "overtchat_status",
      status: "running",
      startedAt: 42,
    });
    const second = await commit(store, {
      type: "overtchat_status",
      status: "idle",
    });

    await expect(
      store.sync(SESSION_ID, {
        epoch: initial.epoch,
        sequence: 1,
      }),
    ).resolves.toEqual({
      reset: false,
      cursor: { epoch: initial.epoch, sequence: 2 },
      events: [second],
    });
    await expect(store.sync(SESSION_ID, initial)).resolves.toMatchObject({
      reset: false,
      events: [first, second],
    });
    await expect(store.sync(SESSION_ID)).resolves.toMatchObject({
      reset: true,
      cursor: { epoch: initial.epoch, sequence: 2 },
      snapshot: { status: "idle" },
    });
    await expect(
      store.sync(SESSION_ID, { epoch: "stale-epoch", sequence: 2 }),
    ).resolves.toMatchObject({ reset: true });
    await expect(
      store.sync(SESSION_ID, { epoch: initial.epoch, sequence: 3 }),
    ).resolves.toMatchObject({ reset: true });
  });

  it("reads a saved session as resting without changing what is saved", async () => {
    const { directory, store } = await createStore();
    const initial = await store.openSession(
      SESSION_ID,
      PROVIDER_SESSION_ID,
      snapshot(),
    );
    await expect(
      store.storedSync("unknown-session", PROVIDER_SESSION_ID),
    ).resolves.toBeNull();
    await expect(
      store.storedSync(SESSION_ID, "another-provider-session"),
    ).resolves.toBeNull();
    // A client that already holds a resting session has nothing to catch up on.
    await expect(
      store.storedSync(SESSION_ID, PROVIDER_SESSION_ID, initial),
    ).resolves.toEqual({ reset: false, cursor: initial, events: [] });

    // The provider stopped mid-question, then was reported as exited.
    const exited = store.commit(SESSION_ID, {
      epoch: "provider-runtime",
      sequence: 1,
      type: "snapshot",
      data: {
        ...snapshot(SESSION_ID, { isStreaming: true, isCompacting: true, modeId: "full" }),
        status: "exited",
        activeTurn: { startedAt: 42 },
        pendingInteraction: { type: "interaction_request", id: "question", method: "ask" },
        error: "Pi exited.",
      },
    });
    await store.flush(SESSION_ID);
    await exited;
    await store.close();

    const restored = await reopen(directory);
    const cursor = { epoch: initial.epoch, sequence: 1 };
    for (const after of [undefined, initial, cursor]) {
      const sync = await restored.storedSync(SESSION_ID, PROVIDER_SESSION_ID, after);
      expect(sync).toMatchObject({
        reset: true,
        cursor,
        snapshot: {
          status: "idle",
          activeTurn: null,
          state: { isStreaming: false, isCompacting: false, modeId: "full" },
        },
      });
      expect(sync?.reset && sync.snapshot).not.toHaveProperty("pendingInteraction");
      expect(sync?.reset && sync.snapshot).not.toHaveProperty("error");
    }
    await expect(restored.sync(SESSION_ID)).resolves.toMatchObject({
      snapshot: {
        status: "exited",
        activeTurn: { startedAt: 42 },
        pendingInteraction: { id: "question" },
        error: "Pi exited.",
      },
    });
  });

  it("rewrites a timeline saved with tool result images without their bytes", async () => {
    const bytes = "QUJD".repeat(8_192);
    const { directory, file, store } = await createStore();
    const initial = await store.openSession(
      SESSION_ID,
      PROVIDER_SESSION_ID,
      snapshot(),
    );
    const attached = {
      id: "asked",
      role: "user",
      content: [{ type: "image", mimeType: "image/png", data: bytes }],
    };
    // Written as a connector from before the bytes were left out wrote it.
    const saved = store.commit(SESSION_ID, {
      epoch: "provider-runtime",
      sequence: 1,
      type: "snapshot",
      data: {
        ...snapshot(),
        messages: [
          attached,
          {
            role: "toolResult",
            toolCallId: "call-1",
            toolName: "Read",
            content: [
              { type: "text", text: "Read screen.png" },
              {
                type: "image",
                source: { type: "base64", media_type: "image/png", data: bytes },
              },
            ],
            timestamp: 1,
          },
        ],
      },
    });
    await store.flush(SESSION_ID);
    await saved;
    await commit(store, {
      type: "tool_execution_end",
      toolCallId: "call-2",
      toolName: "Read",
      result: {
        content: [{ type: "image", mimeType: "image/jpeg", data: bytes }],
      },
      overtchatRecordedAt: 2,
    });
    await store.close();
    const before = (await stat(file)).size;
    expect(before).toBeGreaterThan(bytes.length * 3);

    const restored = await reopen(directory);
    const sync = await restored.storedSync(SESSION_ID, PROVIDER_SESSION_ID);
    expect(sync).toMatchObject({
      reset: true,
      cursor: { epoch: initial.epoch, sequence: 2 },
    });
    expect(sync?.reset && sync.snapshot.messages).toEqual([
      attached,
      expect.objectContaining({
        toolCallId: "call-1",
        content: [
          { type: "text", text: "Read screen.png" },
          { type: "image", mimeType: "image/png" },
        ],
      }),
      expect.objectContaining({
        toolCallId: "call-2",
        content: [{ type: "image", mimeType: "image/jpeg" }],
      }),
    ]);
    // Only the image a person attached is still on disk.
    const after = (await stat(file)).size;
    expect(after).toBeGreaterThan(bytes.length);
    expect(after).toBeLessThan(bytes.length * 2);
  });

  it("rewrites a timeline saved with an oversized row once, within the limit", async () => {
    const huge = "x".repeat(AGENT_TRANSCRIPT_ROW_CHARACTERS * 4);
    const { directory, file, store } = await createStore();
    await store.openSession(SESSION_ID, PROVIDER_SESSION_ID, snapshot());
    const asked = { id: "asked", role: "user", content: "Run it" };
    const saved = store.commit(SESSION_ID, {
      epoch: "provider-runtime",
      sequence: 1,
      type: "snapshot",
      data: {
        ...snapshot(),
        messages: [
          asked,
          {
            role: "toolResult",
            toolCallId: "call-1",
            toolName: "bash",
            content: [{ type: "text", text: huge }],
            timestamp: 1,
          },
        ],
      },
    });
    await store.flush(SESSION_ID);
    await saved;
    await store.close();
    expect((await stat(file)).size).toBeGreaterThan(huge.length);

    const restored = await reopen(directory);
    const sync = await restored.storedSync(SESSION_ID, PROVIDER_SESSION_ID);
    const rows = (sync?.reset ? sync.snapshot.messages : []) as Array<{
      content: string | Array<{ text: string }>;
    }>;
    expect(rows[0]).toEqual(asked);
    const text = (rows[1]!.content as Array<{ text: string }>)[0]!.text;
    expect(text.length).toBeLessThanOrEqual(AGENT_TRANSCRIPT_ROW_CHARACTERS);
    expect(text).toMatch(/\n… \[\d+ characters truncated\]$/);
    await restored.close();
    const rewritten = await readFile(file, "utf8");
    expect(rewritten.length).toBeLessThan(AGENT_TRANSCRIPT_ROW_CHARACTERS * 2);

    // Read again, the limited timeline is left as it is.
    const again = await reopen(directory);
    await again.storedSync(SESSION_ID, PROVIDER_SESSION_ID);
    await again.close();
    expect(await readFile(file, "utf8")).toBe(rewritten);
  });

  it("does not duplicate plain provider history across repeated resumes", async () => {
    const { store } = await createStore();
    const messages = [
      { role: "user", content: "Hello" },
      { role: "assistant", content: "Hello back" },
    ];
    const providerSnapshot = { ...snapshot(), messages };

    await store.openSession(
      SESSION_ID,
      PROVIDER_SESSION_ID,
      providerSnapshot,
    );
    await store.openSession(
      SESSION_ID,
      PROVIDER_SESSION_ID,
      providerSnapshot,
    );
    await store.openSession(
      SESSION_ID,
      PROVIDER_SESSION_ID,
      providerSnapshot,
    );

    await expect(store.sync(SESSION_ID)).resolves.toMatchObject({
      reset: true,
      snapshot: { messages },
    });
  });

  it("accepts authoritative restart checkpoints and publishes provider rotation", async () => {
    const { directory, store } = await createStore();
    const durable = {
      ...snapshot(),
      messages: [
        {
          role: "user",
          content: "Queued before the provider persisted it",
          overtchatSubmissionId: "submission-1",
        },
      ],
    };
    const initial = await store.openSession(
      SESSION_ID,
      PROVIDER_SESSION_ID,
      durable,
    );
    await commit(store, {
      type: "overtchat_status",
      status: "running",
    });

    const refreshed = await store.openSession(
      SESSION_ID,
      PROVIDER_SESSION_ID,
      {
        ...snapshot(SESSION_ID, { generation: 2 }),
        messages: [
          { id: "provider-message", role: "assistant", content: "Caught up" },
        ],
      },
    );
    expect(refreshed).toEqual({ epoch: initial.epoch, sequence: 2 });
    await expect(
      store.sync(SESSION_ID),
    ).resolves.toMatchObject({
      reset: true,
      cursor: refreshed,
      snapshot: {
        state: { generation: 2 },
        status: "idle",
        messages: [expect.objectContaining({ id: "provider-message" })],
      },
    });

    const runtimeSnapshot = store.commit(SESSION_ID, {
      epoch: "replacement-runtime-ephemeral",
      sequence: 99,
      type: "snapshot",
      data: snapshot(SESSION_ID, { generation: 3 }),
    });
    await store.flush(SESSION_ID);
    await expect(runtimeSnapshot).resolves.toMatchObject({
      epoch: initial.epoch,
      sequence: 3,
      type: "snapshot",
      data: { messages: [] },
    });

    const delivered: AgentRuntimeEnvelope[] = [];
    const subscription = await store.subscribe(
      SESSION_ID,
      { epoch: initial.epoch, sequence: 3 },
      (envelope) => delivered.push(envelope),
    );

    const rotated = await store.openSession(
      SESSION_ID,
      "replacement-provider-session",
      snapshot(SESSION_ID, { generation: 3 }),
    );
    expect(rotated.sequence).toBe(1);
    expect(rotated.epoch).not.toBe(initial.epoch);
    expect(delivered).toEqual([
      expect.objectContaining({
        ...rotated,
        type: "snapshot",
        data: expect.objectContaining({ state: { generation: 3 } }),
      }),
    ]);
    subscription.unsubscribe();
    await store.close();

    const restored = await reopen(directory);
    await expect(restored.sync(SESSION_ID, refreshed)).resolves.toMatchObject({
      reset: true,
      cursor: rotated,
      snapshot: { state: { generation: 3 } },
    });
  });

  it("checkpoints an oversized tail and resets stale cursors after reopen", async () => {
    const { directory, file, store } = await createStore();
    const initial = await store.openSession(
      SESSION_ID,
      PROVIDER_SESSION_ID,
      snapshot(),
    );
    const commits = Array.from({ length: 501 }, (_, index) =>
      store.commit(
        SESSION_ID,
        runtimeEvent({
          type: "overtchat_status",
          status: index % 2 === 0 ? "running" : "idle",
          startedAt: index,
        }),
      ),
    );
    await store.flush(SESSION_ID);
    await Promise.all(commits);

    expect((await readFile(file, "utf8")).trim().split("\n")).toHaveLength(1);
    await expect(store.sync(SESSION_ID, initial)).resolves.toMatchObject({
      reset: true,
      cursor: { epoch: initial.epoch, sequence: 501 },
    });
    await store.close();

    const restored = await reopen(directory);
    await expect(restored.sync(SESSION_ID, initial)).resolves.toMatchObject({
      reset: true,
      cursor: { epoch: initial.epoch, sequence: 501 },
    });
  });

  it.each([
    {
      name: "a partial final record",
      damage: (raw: string) =>
        `${raw}{"format":1,"type":"event","envelope":`,
    },
    {
      name: "a complete record missing its final newline",
      damage: (raw: string) => raw.slice(0, -1),
    },
  ])("repairs $name before accepting another event", async ({ damage }) => {
    const { directory, file, store } = await createStore();
    const initial = await store.openSession(
      SESSION_ID,
      PROVIDER_SESSION_ID,
      snapshot(),
    );
    const first = await commit(store, {
      type: "overtchat_status",
      status: "running",
      startedAt: 42,
    });
    await store.close();
    const raw = await readFile(file, "utf8");
    await writeFile(file, damage(raw), "utf8");

    const restored = await reopen(directory);
    await expect(restored.sync(SESSION_ID, initial)).resolves.toMatchObject({
      reset: true,
      cursor: { epoch: initial.epoch, sequence: 1 },
      snapshot: { status: "running" },
    });
    const repaired = await readFile(file, "utf8");
    expect(repaired.endsWith("\n")).toBe(true);
    expect(repaired.trim().split("\n")).toHaveLength(1);

    const second = await commit(restored, {
      type: "overtchat_status",
      status: "idle",
    });
    expect(first).toMatchObject({ sequence: 1 });
    expect(second).toMatchObject({ sequence: 2 });
    await restored.close();

    const reopened = await reopen(directory);
    await expect(
      reopened.sync(SESSION_ID, {
        epoch: initial.epoch,
        sequence: 1,
      }),
    ).resolves.toEqual({
      reset: false,
      cursor: { epoch: initial.epoch, sequence: 2 },
      events: [second],
    });
  });

  it("makes an append failure terminal and never publishes the event", async () => {
    const { file, store } = await createStore();
    const initial = await store.openSession(
      SESSION_ID,
      PROVIDER_SESSION_ID,
      snapshot(),
    );
    const delivered: AgentRuntimeEnvelope[] = [];
    await store.subscribe(SESSION_ID, initial, (envelope) => {
      delivered.push(envelope);
    });
    await rm(file);
    await mkdir(file);

    const pending = store.commit(
      SESSION_ID,
      runtimeEvent({ type: "overtchat_status", status: "running" }),
    );
    const flushing = store.flush(SESSION_ID);
    const failure = await pending.catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toContain(
      "timeline persistence failed",
    );
    await expect(flushing).rejects.toBe(failure);
    expect(delivered).toEqual([]);
    expect(() =>
      store.commit(
        SESSION_ID,
        runtimeEvent({ type: "overtchat_status", status: "idle" }),
      ),
    ).toThrow(failure as Error);
    await expect(store.sync(SESSION_ID, initial)).rejects.toBe(failure);
    await expect(store.close()).rejects.toBe(failure);
  });

  it("cleans its temporary checkpoint when atomic replacement fails", async () => {
    const { directory, file, store } = await createStore();
    await mkdir(file);

    await expect(
      store.openSession(SESSION_ID, PROVIDER_SESSION_ID, snapshot()),
    ).rejects.toThrow("timeline persistence failed");
    expect((await readdir(directory)).filter((name) => name.endsWith(".tmp"))).toEqual(
      [],
    );
    await expect(store.close()).rejects.toThrow("timeline persistence failed");
  });

  it("serializes a pending commit ahead of deletion and durably rotates on reopen", async () => {
    const { directory, file, store } = await createStore();
    const initial = await store.openSession(
      SESSION_ID,
      PROVIDER_SESSION_ID,
      snapshot(),
    );
    const pending = store.commit(
      SESSION_ID,
      runtimeEvent({ type: "overtchat_status", status: "running" }),
    );
    const deletion = store.deleteSession(SESSION_ID);
    const late = store.commit(
      SESSION_ID,
      runtimeEvent({ type: "overtchat_status", status: "idle" }),
    );
    const lateRejection = expect(late).rejects.toThrow(
      "timeline has been deleted",
    );

    await expect(pending).resolves.toMatchObject({ sequence: 1 });
    await lateRejection;
    await deletion;
    await expect(stat(file)).rejects.toMatchObject({ code: "ENOENT" });
    await store.close();

    const restored = await reopen(directory);
    await expect(restored.sync(SESSION_ID)).rejects.toThrow(
      "timeline is not initialized",
    );
    const rotated = await restored.openSession(
      SESSION_ID,
      PROVIDER_SESSION_ID,
      snapshot(SESSION_ID, { generation: 2 }),
    );
    expect(rotated).toMatchObject({ sequence: 0 });
    expect(rotated.epoch).not.toBe(initial.epoch);
  });

  it("treats newline-terminated corruption as fatal instead of a torn tail", async () => {
    const { directory, file, store } = await createStore();
    await store.openSession(SESSION_ID, PROVIDER_SESSION_ID, snapshot());
    await store.close();
    await appendFile(file, "not-json\n", "utf8");

    const restored = await reopen(directory);
    await expect(restored.sync(SESSION_ID)).rejects.toThrow(
      "timeline persistence failed",
    );
    await expect(restored.close()).rejects.toThrow(
      "timeline persistence failed",
    );
  });

  it("delivers and replays live usage reductions and explicit unknown context", async () => {
    const { directory, store } = await createStore();
    const initial = await store.openSession(
      SESSION_ID,
      PROVIDER_SESSION_ID,
      snapshot(),
    );
    const delivered: AgentRuntimeEnvelope[] = [];
    const subscription = await store.subscribe(SESSION_ID, initial, (envelope) =>
      delivered.push(envelope),
    );
    for (const tokens of [90000, null, 12000]) {
      await commit(store, {
        type: "usage_update",
        usage: {
          contextUsage: {
            tokens,
            contextWindow: 100000,
            percent: tokens === null ? null : tokens / 1000,
          },
        },
      });
    }
    expect(delivered).toHaveLength(3);
    await expect(store.sync(SESSION_ID)).resolves.toMatchObject({
      reset: true,
      snapshot: { stats: { contextUsage: { tokens: 12000 } } },
    });
    subscription.unsubscribe();
    await store.close();
    const restored = await reopen(directory);
    await expect(restored.sync(SESSION_ID)).resolves.toMatchObject({
      reset: true,
      snapshot: { stats: { contextUsage: { tokens: 12000 } } },
    });
    await expect(restored.sync(SESSION_ID, initial)).resolves.toMatchObject({
      reset: false,
      events: delivered,
    });
  });
});

describe("session state updates", () => {
  const rows = [
    { role: "user", content: "hello", timestamp: 1 },
    { role: "assistant", content: [{ type: "text", text: "hi" }], timestamp: 2 },
  ];

  function withRows(
    state: Record<string, unknown> = { isStreaming: false },
  ): AgentRuntimeSnapshot {
    return {
      ...snapshot(SESSION_ID, state),
      messages: rows,
      commands: [{ name: "help", source: "builtin" }],
    } as AgentRuntimeSnapshot;
  }

  /** A snapshot the runtime publishes after a change that left its rows alone. */
  function stateOnly(data: AgentRuntimeSnapshot): AgentRuntimeEnvelope {
    return {
      epoch: "provider-runtime",
      sequence: 1,
      type: "snapshot",
      data,
      rows: "unchanged",
    };
  }

  async function commitEnvelope(
    store: ConnectorTimelineStore,
    envelope: AgentRuntimeEnvelope,
  ): Promise<AgentRuntimeEnvelope | null> {
    const pending = store.commit(SESSION_ID, envelope);
    await store.flush(SESSION_ID);
    return pending;
  }

  it("records a state change as the changed fields and keeps the rows out of it", async () => {
    const { directory, file, store } = await createStore();
    const initial = await store.openSession(
      SESSION_ID,
      PROVIDER_SESSION_ID,
      withRows({ isStreaming: true, sessionName: "Draft", scratch: 1 }),
    );
    const checkpoint = await readFile(file, "utf8");
    const current: AgentRuntimeEnvelope[] = [];
    const older: AgentRuntimeEnvelope[] = [];
    const subscriptions = [
      await store.subscribe(SESSION_ID, initial, (envelope) => current.push(envelope), true),
      await store.subscribe(SESSION_ID, initial, (envelope) => older.push(envelope)),
    ];

    const next = {
      ...withRows({ isStreaming: false, sessionName: "Named" }),
      commands: [{ name: "help", source: "builtin" }, { name: "review", source: "skill" }],
      error: "The provider reported a problem.",
    } as AgentRuntimeSnapshot;
    const committed = await commitEnvelope(store, stateOnly(next));

    expect(committed).toEqual({
      epoch: initial.epoch,
      sequence: 1,
      type: "runtime_event",
      data: {
        type: "overtchat_session_state",
        session: { commands: next.commands, error: next.error, queuedMessages: [] },
        state: { isStreaming: false, sessionName: "Named" },
        removedState: ["scratch"],
      },
    });
    expect(current).toEqual([committed]);
    // A subscriber that did not ask for state events is sent the session.
    expect(older).toEqual([
      { epoch: initial.epoch, sequence: 1, type: "snapshot", data: next },
    ]);
    // The change is appended; the saved rows are not written again.
    const saved = await readFile(file, "utf8");
    expect(saved.startsWith(checkpoint)).toBe(true);
    expect(saved.slice(checkpoint.length)).not.toContain('"hello"');

    for (const subscription of subscriptions) subscription.unsubscribe();
    await store.close();
    const restored = await reopen(directory);
    await expect(restored.sync(SESSION_ID)).resolves.toEqual({
      reset: true,
      cursor: { epoch: initial.epoch, sequence: 1 },
      snapshot: next,
    });
    // Catching up: the events for a reader that applies them, a reset otherwise.
    await expect(restored.sync(SESSION_ID, initial, true)).resolves.toEqual({
      reset: false,
      cursor: { epoch: initial.epoch, sequence: 1 },
      events: [committed],
    });
    await expect(restored.sync(SESSION_ID, initial)).resolves.toMatchObject({
      reset: true,
      snapshot: next,
    });
  });

  it("clears a field the session no longer has", async () => {
    const { store } = await createStore();
    const initial = await store.openSession(SESSION_ID, PROVIDER_SESSION_ID, {
      ...withRows(),
      error: "The provider reported a problem.",
    });

    const committed = await commitEnvelope(store, stateOnly(withRows()));

    expect(committed).toMatchObject({
      type: "runtime_event",
      data: { type: "overtchat_session_state", session: { error: null } },
    });
    const sync = await store.sync(SESSION_ID);
    expect(sync).toMatchObject({ reset: true, cursor: { epoch: initial.epoch, sequence: 1 } });
    expect(sync.reset && "error" in sync.snapshot).toBe(false);
  });

  it("commits nothing when the state is already the saved one", async () => {
    const { file, store } = await createStore();
    const initial = await store.openSession(SESSION_ID, PROVIDER_SESSION_ID, withRows());
    const saved = await readFile(file, "utf8");
    const delivered: AgentRuntimeEnvelope[] = [];
    const subscription = await store.subscribe(SESSION_ID, initial, (envelope) =>
      delivered.push(envelope),
    );

    await expect(commitEnvelope(store, stateOnly(withRows()))).resolves.toBeNull();

    expect(delivered).toEqual([]);
    await expect(readFile(file, "utf8")).resolves.toBe(saved);
    await expect(store.sync(SESSION_ID, initial)).resolves.toEqual({
      reset: false,
      cursor: initial,
      events: [],
    });
    subscription.unsubscribe();
  });

  it("applies a state change after the row events committed with it", async () => {
    const { store } = await createStore();
    const initial = await store.openSession(SESSION_ID, PROVIDER_SESSION_ID, withRows());
    const reply = { role: "assistant", content: [{ type: "text", text: "done" }], timestamp: 3 };
    const delivered: AgentRuntimeEnvelope[] = [];
    const subscription = await store.subscribe(
      SESSION_ID,
      initial,
      (envelope) => delivered.push(envelope),
      true,
    );

    void store.commit(SESSION_ID, runtimeEvent({ type: "message_end", message: reply }));
    void store.commit(
      SESSION_ID,
      stateOnly({ ...withRows({ isStreaming: false, turns: 1 }), messages: [...rows, reply] }),
    );
    await store.flush(SESSION_ID);

    expect(
      delivered.map((envelope) =>
        envelope.type === "runtime_event" ? envelope.data.type : envelope.type,
      ),
    ).toEqual(["message_end", "overtchat_session_state"]);
    expect(delivered[1]!.data).toEqual({
      type: "overtchat_session_state",
      session: { queuedMessages: [] },
      state: { turns: 1 },
    });
    await expect(store.readTranscript(SESSION_ID, PROVIDER_SESSION_ID)).resolves.toEqual([
      ...rows,
      reply,
    ]);
    subscription.unsubscribe();
  });

  it("answers a reader far behind with the session once that is smaller than the events", async () => {
    const { store } = await createStore();
    const initial = await store.openSession(SESSION_ID, PROVIDER_SESSION_ID, withRows());
    // A reply streamed as three updates, each carrying the text so far.
    for (const length of [30_000, 60_000, 90_000]) {
      await commit(store, {
        type: "message_update",
        message: { id: "reply", role: "assistant", content: [{ type: "text", text: "x".repeat(length) }] },
      });
    }
    const two = { epoch: initial.epoch, sequence: 2 };

    // All three updates outweigh the session, which holds the reply once.
    await expect(store.sync(SESSION_ID, initial, true)).resolves.toMatchObject({
      reset: true,
      cursor: { sequence: 3 },
    });
    // A larger catch-up that is still smaller than the session is sent as events.
    const behind = await store.sync(SESSION_ID, two, true);
    expect(behind.reset).toBe(false);
    expect(!behind.reset && behind.events.map((event) => event.sequence)).toEqual([3]);
  });

  it("takes the snapshot whole when its rows are not the saved ones", async () => {
    const { file, store } = await createStore();
    const initial = await store.openSession(SESSION_ID, PROVIDER_SESSION_ID, withRows());
    const delivered: AgentRuntimeEnvelope[] = [];
    const subscription = await store.subscribe(
      SESSION_ID,
      initial,
      (envelope) => delivered.push(envelope),
      true,
    );
    const drifted = { ...withRows({ isStreaming: false, turns: 1 }), messages: [rows[0]] };

    await commitEnvelope(store, stateOnly(drifted));

    expect(delivered).toEqual([
      { epoch: initial.epoch, sequence: 1, type: "snapshot", data: drifted },
    ]);
    expect(await readFile(file, "utf8")).not.toContain('"hi"');
    subscription.unsubscribe();
  });

  it("takes the snapshot whole when one committed with it replaced the rows", async () => {
    const { store } = await createStore();
    const initial = await store.openSession(SESSION_ID, PROVIDER_SESSION_ID, withRows());
    const delivered: AgentRuntimeEnvelope[] = [];
    const subscription = await store.subscribe(
      SESSION_ID,
      initial,
      (envelope) => delivered.push(envelope),
      true,
    );
    const replaced = [
      { role: "user", content: "other", timestamp: 5 },
      { role: "assistant", content: [{ type: "text", text: "branch" }], timestamp: 6 },
    ];
    const next = { ...withRows({ isStreaming: false, turns: 1 }), messages: replaced };

    void store.commit(SESSION_ID, {
      epoch: "provider-runtime",
      sequence: 1,
      type: "snapshot",
      data: { ...withRows(), messages: replaced },
    });
    void store.commit(SESSION_ID, stateOnly(next));
    await store.flush(SESSION_ID);

    expect(delivered).toEqual([
      { epoch: initial.epoch, sequence: 1, type: "snapshot", data: next },
    ]);
    subscription.unsubscribe();
  });
});
