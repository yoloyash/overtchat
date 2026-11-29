import { DatabaseSync } from "node:sqlite";
import { mkdtemp, rm } from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  HOST_CONNECTOR_CAPABILITIES,
  HOST_CONNECTOR_EVENT_BATCH_BYTES,
  HOST_CONNECTOR_FRAGMENT_BYTES,
  HOST_CONNECTOR_RELEASE_VERSION,
  HOST_CONNECTOR_PROTOCOL_VERSION,
  type HostConnectorEventBatch,
  type HostConnectorEventPayload,
} from "@overtchat/agent-bridge";
import { ConnectorClient } from "./client.js";
import type { ConnectorConfig } from "./config.js";
import { LINK_DOWN_MESSAGE, writeLinkPort } from "./server-link.js";

const directories: string[] = [];

async function config(): Promise<ConnectorConfig> {
  const directory = await mkdtemp(path.join(os.tmpdir(), "overtchat-client-"));
  directories.push(directory);
  // The link port is kept beside the configuration.
  process.env.OVERTCHAT_CONNECTOR_CONFIG = path.join(directory, "connector.json");
  process.env.OVERTCHAT_CONNECTOR_STATE = path.join(directory, "state.json");
  process.env.OVERTCHAT_CONNECTOR_TIMELINES = path.join(directory, "timelines");
  process.env.OVERTCHAT_CONNECTOR_LOCK = path.join(directory, "connector.lock");
  return {
    serverUrl: "http://127.0.0.1:4717",
    connectorId: "connector",
    token: "secret",
  };
}

function openCommandStream(client: ConnectorClient): Promise<void> {
  return (
    Reflect.get(client, "openCommandStream") as () => Promise<void>
  ).call(client);
}

/** A loopback port that was free a moment ago. */
async function unusedPort(): Promise<number> {
  const server = net.createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as net.AddressInfo;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
}

function emptyChannel(): Response {
  return new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        controller.close();
      },
    }),
  );
}

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  delete process.env.OVERTCHAT_CONNECTOR_CONFIG;
  delete process.env.OVERTCHAT_CONNECTOR_STATE;
  delete process.env.OVERTCHAT_CONNECTOR_TIMELINES;
  delete process.env.OVERTCHAT_CONNECTOR_LOCK;
  await Promise.all(
    directories.splice(0).map((directory) =>
      rm(directory, { recursive: true, force: true }),
    ),
  );
});

describe.sequential("connector client compatibility", () => {
  it("restarts a fragmented transfer after receiver state loss without acknowledging it early", async () => {
    const client = await ConnectorClient.create(await config());
    const indices: number[] = [];
    const chunks: Buffer[] = [];
    let restarted = false;
    const event = {
      sequence: 4,
      payload: {
        type: "response" as const,
        requestId: "large",
        success: true as const,
        data: "x".repeat(11 * 1024 * 1024),
      },
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_input: unknown, init?: RequestInit) => {
        expect(Buffer.byteLength(String(init?.body))).toBeLessThanOrEqual(
          HOST_CONNECTOR_EVENT_BATCH_BYTES,
        );
        const batch = JSON.parse(String(init?.body)) as HostConnectorEventBatch;
        const fragment = batch.fragment!;
        indices.push(fragment.index);
        if (fragment.index === 1 && !restarted) {
          restarted = true;
          chunks.length = 0;
          return Response.json({
            connectorEpoch: "epoch",
            acknowledgedSequence: 3,
            nextFragmentIndex: 0,
          });
        }
        expect(fragment.index).toBe(chunks.length);
        chunks.push(Buffer.from(fragment.data, "base64"));
        const count = Math.ceil(
          fragment.totalBytes / HOST_CONNECTOR_FRAGMENT_BYTES,
        );
        const complete = chunks.length === count;
        if (complete)
          expect(JSON.parse(Buffer.concat(chunks).toString())).toEqual(event);
        return Response.json({
          connectorEpoch: "epoch",
          acknowledgedSequence: complete ? 4 : 3,
          nextFragmentIndex: chunks.length,
        });
      }),
    );
    try {
      const deliver = Reflect.get(client, "deliverBatch") as (
        body: HostConnectorEventBatch,
        signal: AbortSignal,
      ) => Promise<unknown>;
      expect(
        await deliver.call(
          client,
          {
            protocolVersion: HOST_CONNECTOR_PROTOCOL_VERSION,
            connectorEpoch: "epoch",
            events: [event],
          },
          new AbortController().signal,
        ),
      ).toMatchObject({ acknowledgedSequence: 4 });
      expect(indices.slice(0, 4)).toEqual([0, 1, 0, 1]);
    } finally {
      await client.stop();
    }
  });

  it("persists a drained request response when shutdown has already started", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => emptyChannel()));
    const client = await ConnectorClient.create(await config());
    const daemon = Reflect.get(client, "daemon") as {
      stop(): Promise<void>;
    };
    const journal = Reflect.get(client, "journal") as {
      close(): Promise<void>;
    };
    const originalDaemonStop = daemon.stop.bind(daemon);
    const originalJournalClose = journal.close.bind(journal);
    let signalDrainStarted!: () => void;
    let finishDrain!: () => void;
    const drainStarted = new Promise<void>((resolve) => {
      signalDrainStarted = resolve;
    });
    const drainFinished = new Promise<void>((resolve) => {
      finishDrain = resolve;
    });
    vi.spyOn(daemon, "stop").mockImplementation(async () => {
      signalDrainStarted();
      await drainFinished;
      await originalDaemonStop();
    });
    let responseWasDurableBeforeClose = false;
    vi.spyOn(journal, "close").mockImplementation(async () => {
      const db = new DatabaseSync(process.env.OVERTCHAT_CONNECTOR_STATE!, { readOnly: true });
      try {
        responseWasDurableBeforeClose = db.prepare("SELECT payload_json FROM events").all().some((row) => {
          const payload = JSON.parse(String(row.payload_json)) as HostConnectorEventPayload;
          return payload.type === "response" && payload.requestId === "drained-request";
        });
      } finally { db.close(); }
      await originalJournalClose();
    });

    const stopping = client.stop();
    await drainStarted;
    const enqueue = Reflect.get(client, "enqueue") as (
      value: HostConnectorEventPayload,
    ) => void;
    enqueue.call(client, {
      type: "response",
      requestId: "drained-request",
      success: true,
      data: { accepted: true },
    });
    enqueue.call(client, {
      type: "session_event",
      subscriptionId: "disposable-live-hint",
      sessionId: "session",
      envelope: {
        epoch: "timeline",
        sequence: 1,
        type: "runtime_event",
        data: { type: "turn_start" },
      },
    });
    finishDrain();
    await stopping;

    expect(responseWasDurableBeforeClose).toBe(true);
    expect(
      Reflect.get(client, "liveEvents") as HostConnectorEventPayload[],
    ).toHaveLength(0);
  });

  it("advertises its wire protocol and build version", async () => {
    const requests: Array<{ url: string; init?: RequestInit }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
        requests.push({ url: String(input), init });
        return emptyChannel();
      }),
    );
    const client = await ConnectorClient.create(await config());
    const running = client.run();
    await vi.waitFor(() => expect(requests.length).toBeGreaterThan(0));

    const headers = new Headers(requests[0]!.init?.headers);
    expect(headers.get("x-overtchat-connector-version")).toBeNull();
    expect(headers.get("x-overtchat-connector-build-version")).toBe(HOST_CONNECTOR_RELEASE_VERSION);
    expect(headers.get("x-overtchat-connector-protocol")).toBe(
      String(HOST_CONNECTOR_PROTOCOL_VERSION),
    );
    // Everything but updating itself, which only an installed release can do.
    expect(headers.get("x-overtchat-connector-capabilities")).toBe(
      HOST_CONNECTOR_CAPABILITIES.filter(
        (capability) => capability !== "connector-update-v1",
      ).join(","),
    );
    expect(headers.get("x-overtchat-connector-capabilities")).toContain(
      "machine-links-v1",
    );
    // A connector with a route of its own uses it as it is.
    expect(Reflect.get(requests[0]!.init ?? {}, "dispatcher")).toBeUndefined();
    await client.stop();
    await running;
  });

  it.skipIf(process.platform === "win32")(
    "offers to update itself when the release installer put it on the machine",
    async () => {
      const requests: RequestInit[] = [];
      vi.stubGlobal(
        "fetch",
        vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
          requests.push(init ?? {});
          return emptyChannel();
        }),
      );
      vi.stubEnv("OVERTCHAT_CONNECTOR_LAUNCHER", "/home/test/.local/bin/overtchat-connector");
      const argv = process.argv;
      process.argv = [
        argv[0]!,
        path.join(os.homedir(), ".local", "lib", "overtchat", "connector", "0.23.0.abc", "overtchat-connector.mjs"),
      ];
      let client: ConnectorClient;
      try {
        client = await ConnectorClient.create(await config());
      } finally {
        process.argv = argv;
      }
      const running = client.run();
      await vi.waitFor(() => expect(requests.length).toBeGreaterThan(0));

      expect(
        new Headers(requests[0]!.headers).get("x-overtchat-connector-capabilities"),
      ).toBe(HOST_CONNECTOR_CAPABILITIES.join(","));
      await client.stop();
      await running;
    },
  );

  it("sends everything through its link and offers no links of its own when it is linked", async () => {
    const requests: Array<{ url: string; init?: RequestInit }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
        requests.push({ url: String(input), init });
        return emptyChannel();
      }),
    );
    const linked = { ...(await config()), linked: true as const };
    // A port nothing listens on: only where requests are sent matters here.
    await writeLinkPort(await unusedPort());
    const client = await ConnectorClient.create(linked);
    const running = client.run();
    await vi.waitFor(() => expect(requests.length).toBeGreaterThan(0));

    // The request still names the server; only where it is sent changes.
    expect(requests[0]!.url).toBe("http://127.0.0.1:4717/api/host-connectors/channel");
    expect(Reflect.get(requests[0]!.init ?? {}, "dispatcher")).toBeDefined();
    const capabilities = new Headers(requests[0]!.init?.headers)
      .get("x-overtchat-connector-capabilities")!
      .split(",");
    expect(capabilities).not.toContain("machine-links-v1");
    expect(capabilities).toContain("session-sync-v1");
    expect(Reflect.get(Reflect.get(client, "daemon") as object, "machineLinks")).toBeUndefined();
    await client.stop();
    await running;
  });

  it("waits for its link instead of dialing the server directly", async () => {
    const fetched = vi.fn(async () => emptyChannel());
    vi.stubGlobal("fetch", fetched);
    const messages: string[] = [];
    vi.spyOn(console, "error").mockImplementation((message: unknown) => {
      messages.push(String(message));
    });
    const client = await ConnectorClient.create({
      ...(await config()),
      linked: true as const,
    });
    const running = client.run();

    await vi.waitFor(() =>
      expect(messages).toContain(`Connector stream disconnected: ${LINK_DOWN_MESSAGE}`),
    );
    expect(fetched).not.toHaveBeenCalled();
    await client.stop();
    await running;
  });

  it("gives up on a server that accepts the connection and never answers", async () => {
    let signal: AbortSignal | undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_input: string | URL | Request, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            signal = init!.signal!;
            signal.addEventListener("abort", () => reject(signal!.reason as Error));
          }),
      ),
    );
    const client = await ConnectorClient.create(await config());
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      let outcome: unknown = "waiting";
      const open = openCommandStream(client).catch((error: unknown) => {
        outcome = error;
      });
      await vi.advanceTimersByTimeAsync(14_000);
      expect(signal!.aborted).toBe(false);
      expect(outcome).toBe("waiting");
      await vi.advanceTimersByTimeAsync(1_000);
      await open;
      expect(outcome).toEqual(new Error("OvertChat stopped responding."));
    } finally {
      vi.useRealTimers();
      await client.stop();
    }
  });

  it("reconnects when the channel goes quiet for longer than the server ever is", async () => {
    let channel!: ReadableStreamDefaultController<Uint8Array>;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
        const signal = init!.signal!;
        return new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              channel = controller;
              signal.addEventListener("abort", () => controller.error(signal.reason));
            },
          }),
        );
      }),
    );
    const client = await ConnectorClient.create(await config());
    // A delivery under way is stuck on the same dead route.
    const delivery = new AbortController();
    Reflect.set(client, "eventRequestAbort", delivery);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      let outcome: unknown = "open";
      const open = openCommandStream(client).catch((error: unknown) => {
        outcome = error;
      });
      const heartbeat = new TextEncoder().encode("\n");

      // The server's blank lines keep the channel open well past the limit.
      for (let beat = 0; beat < 4; beat += 1) {
        await vi.advanceTimersByTimeAsync(30_000);
        channel.enqueue(heartbeat);
      }
      await vi.advanceTimersByTimeAsync(44_000);
      expect(outcome).toBe("open");
      expect(delivery.signal.aborted).toBe(false);

      await vi.advanceTimersByTimeAsync(1_000);
      await open;
      expect(outcome).toEqual(new Error("OvertChat stopped responding."));
      expect(delivery.signal.aborted).toBe(true);
    } finally {
      vi.useRealTimers();
      Reflect.set(client, "eventRequestAbort", undefined);
      await client.stop();
    }
  });

  it("rotates recoverable live hints when a legacy server forgets its cursor", async () => {
    const batches: HostConnectorEventBatch[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith("/channel")) return emptyChannel();
        const batch = JSON.parse(String(init?.body)) as HostConnectorEventBatch;
        batches.push(batch);
        const acknowledgedSequence =
          batches.length === 1 ? 0 : batch.events.at(-1)!.sequence;
        return Response.json({
          connectorEpoch: batch.connectorEpoch,
          acknowledgedSequence,
        });
      }),
    );
    const client = await ConnectorClient.create(await config());
    const running = client.run();
    const payload: HostConnectorEventPayload = {
      type: "session_event",
      subscriptionId: "subscription",
      sessionId: "session",
      envelope: {
        epoch: "timeline",
        sequence: 1,
        type: "runtime_event",
        data: { type: "turn_start" },
      },
    };
    const enqueue = Reflect.get(client, "enqueue") as (
      value: HostConnectorEventPayload,
    ) => void;
    enqueue.call(client, payload);

    await vi.waitFor(() => expect(batches).toHaveLength(2));
    expect(batches[0]!.events.map((event) => event.sequence)).toEqual([1]);
    expect(batches[1]!.events.map((event) => event.sequence)).toEqual([1]);
    expect(batches[1]!.connectorEpoch).not.toBe(batches[0]!.connectorEpoch);
    await client.stop();
    await running;
  });

  it("delivers session-directory upserts through the event outbox", async () => {
    const batches: HostConnectorEventBatch[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
        if (String(input).endsWith("/channel")) return emptyChannel();
        const batch = JSON.parse(String(init?.body)) as HostConnectorEventBatch;
        batches.push(batch);
        return Response.json({
          connectorEpoch: batch.connectorEpoch,
          acknowledgedSequence: batch.events.at(-1)!.sequence,
        });
      }),
    );
    const client = await ConnectorClient.create(await config());
    const running = client.run();
    const enqueue = Reflect.get(client, "enqueue") as (
      value: HostConnectorEventPayload,
    ) => void;
    enqueue.call(client, {
      type: "session_update",
      session: { sessionId: "session", runtimeStatus: "running" },
    });

    await vi.waitFor(() =>
      expect(
        batches.flatMap((batch) => batch.events).some(
          (event) =>
            event.payload.type === "session_update" &&
            event.payload.session.sessionId === "session" &&
            event.payload.session.runtimeStatus === "running",
        ),
      ).toBe(true),
    );
    expect(
      Reflect.get(client, "liveEvents") as HostConnectorEventPayload[],
    ).toHaveLength(0);
    await client.stop();
    await running;
  });

  it("terminates the connector loop after an unrecoverable timeline failure", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => emptyChannel()));
    const client = await ConnectorClient.create(await config());
    const running = client.run();
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    const failure = new Error("Host Connector timeline persistence failed");

    const fail = Reflect.get(client, "fail") as (error: Error) => void;
    fail.call(client, failure);

    await expect(running).rejects.toBe(failure);
    await client.stop();
  });

  it("retains a reconciliation hint for a quiet session when live events overflow", async () => {
    const batches: HostConnectorEventBatch[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
        const batch = JSON.parse(String(init?.body)) as HostConnectorEventBatch;
        batches.push(batch);
        return Response.json({
          connectorEpoch: batch.connectorEpoch,
          acknowledgedSequence: batch.events.at(-1)!.sequence,
        });
      }),
    );
    const client = await ConnectorClient.create(await config());
    const enqueue = Reflect.get(client, "enqueue") as (
      value: HostConnectorEventPayload,
    ) => void;
    const sessionEvent = (
      subscriptionId: string,
      sessionId: string,
      sequence: number,
    ): HostConnectorEventPayload => ({
      type: "session_event",
      subscriptionId,
      sessionId,
      envelope: {
        epoch: `timeline-${sessionId}`,
        sequence,
        type: "runtime_event",
        data: { type: "turn_start" },
      },
    });
    enqueue.call(client, sessionEvent("quiet-subscription", "quiet", 1));
    for (let sequence = 1; sequence <= 2_049; sequence += 1) {
      enqueue.call(
        client,
        sessionEvent("busy-subscription", "busy", sequence),
      );
    }

    const flush = Reflect.get(client, "flush") as () => Promise<void>;
    await flush.call(client);
    await vi.waitFor(() => expect(batches.length).toBeGreaterThan(0));

    expect(
      batches.flatMap((batch) => batch.events).some(
        (event) =>
          event.payload.type === "session_event" &&
          event.payload.subscriptionId === "quiet-subscription",
      ),
    ).toBe(true);
    await client.stop();
  });
});
