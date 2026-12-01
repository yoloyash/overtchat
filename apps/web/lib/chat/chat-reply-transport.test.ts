import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ChatReplyTransport,
  REPLY_CONNECT_TIMEOUT_MS,
  REPLY_RETRY_MAX_MS,
  REPLY_SILENCE_TIMEOUT_MS,
  REPLY_STATUS_POLL_MS,
  type ChatGenerationState,
} from "@overtchat/shared";
import type { UIMessage, UIMessageChunk } from "ai";

// A server the test answers by hand, one request at a time.
interface Call {
  method: string;
  url: string;
  path: string;
  query: URLSearchParams;
  headers: Record<string, string>;
  body: unknown;
  signal: AbortSignal;
  respond(response: Response): void;
  fail(error?: unknown): void;
  /** Answers with an event stream the test writes to. */
  stream(): LiveStream;
}

interface LiveStream {
  write(text: string): void;
  /** Writes a numbered event. */
  event(id: number, chunk: object): void;
  done(id?: number): void;
  end(): void;
  /** Breaks the connection the way a dropped socket does. */
  drop(): void;
}

function fakeServer() {
  const calls: Call[] = [];
  const fetch = (
    url: string,
    init: {
      method: string;
      headers?: Record<string, string>;
      body?: string;
      signal: AbortSignal;
    },
  ) =>
    new Promise<Response>((resolve, reject) => {
      const parsed = new URL(url);
      const aborted = () =>
        reject(new DOMException("The request was aborted.", "AbortError"));
      if (init.signal.aborted) return aborted();
      init.signal.addEventListener("abort", aborted, { once: true });
      calls.push({
        method: init.method,
        url,
        path: parsed.pathname,
        query: parsed.searchParams,
        headers: init.headers ?? {},
        body: init.body === undefined ? undefined : JSON.parse(init.body),
        signal: init.signal,
        respond: resolve,
        fail: (error = new TypeError("Network request failed")) =>
          reject(error),
        stream() {
          let controller!: ReadableStreamDefaultController<Uint8Array>;
          const encoder = new TextEncoder();
          const body = new ReadableStream<Uint8Array>({
            start(c) {
              controller = c;
            },
          });
          const broken = () => {
            try {
              controller.error(
                new DOMException("The request was aborted.", "AbortError"),
              );
            } catch {
              // Already closed.
            }
          };
          init.signal.addEventListener("abort", broken, { once: true });
          resolve(
            new Response(body, {
              headers: { "Content-Type": "text/event-stream" },
            }),
          );
          const write = (text: string) =>
            controller.enqueue(encoder.encode(text));
          return {
            write,
            event: (id, chunk) =>
              write(`id: ${id}\ndata: ${JSON.stringify(chunk)}\n\n`),
            done: (id) =>
              write(`${id === undefined ? "" : `id: ${id}\n`}data: [DONE]\n\n`),
            end: () => controller.close(),
            drop: () =>
              controller.error(new TypeError("Software caused connection abort")),
          };
        },
      });
    });
  return {
    fetch,
    calls,
    /** The request the transport is waiting on. */
    get pending(): Call {
      const call = calls.at(-1);
      if (!call) throw new Error("No request was made.");
      return call;
    },
  };
}

function fakeLifecycle() {
  let active = true;
  const listeners = new Set<(change: { reconnect: boolean }) => void>();
  const emit = (reconnect: boolean) => {
    for (const listener of [...listeners]) listener({ reconnect });
  };
  return {
    active: () => active,
    subscribe(listener: (change: { reconnect: boolean }) => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    /** The app goes to the background. */
    sleep() {
      active = false;
      emit(true);
    },
    /** The app comes back, or the network does. */
    wake() {
      active = true;
      emit(true);
    },
    /** The person looks at the page again. */
    nudge: () => emit(false),
    get listeners() {
      return listeners.size;
    },
  };
}

/** Reads the stream the chat would read, recording what it sees. */
function collect(stream: ReadableStream<UIMessageChunk>) {
  const seen = {
    chunks: [] as UIMessageChunk[],
    state: "open" as "open" | "closed" | "failed",
    error: undefined as unknown,
  };
  const reader = stream.getReader();
  void (async () => {
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        seen.chunks.push(value);
      }
      seen.state = "closed";
    } catch (error) {
      seen.state = "failed";
      seen.error = error;
    }
  })();
  return seen;
}

const flush = () => vi.advanceTimersByTimeAsync(0);
const text = (delta: string) => ({ type: "text-delta", id: "t", delta });
const deltas = (seen: { chunks: UIMessageChunk[] }) =>
  seen.chunks.map((chunk) => (chunk as { delta?: string }).delta).join("");
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
const state = (
  overrides: Partial<ChatGenerationState> = {},
): ChatGenerationState => ({
  active: false,
  streamId: "reply",
  status: "complete",
  startedAt: 1,
  completedAt: 2,
  ...overrides,
});
const saved = {
  id: "assistant",
  role: "assistant",
  parts: [{ type: "text", text: "The whole reply." }],
} as UIMessage;

describe("ChatReplyTransport", () => {
  let server: ReturnType<typeof fakeServer>;
  let lifecycle: ReturnType<typeof fakeLifecycle>;
  let transport: ChatReplyTransport;
  let settled: ChatGenerationState[];
  let stop: AbortController;

  beforeEach(() => {
    vi.useFakeTimers();
    server = fakeServer();
    lifecycle = fakeLifecycle();
    transport = new ChatReplyTransport({
      api: "http://server.test/api/chat",
      fetch: server.fetch as never,
      lifecycle,
      prepareBody: ({ body, messages, trigger, messageId }) => ({
        ...body,
        messages,
        trigger,
        messageId,
      }),
    });
    settled = [];
    transport.onSettled((value) => settled.push(value));
    stop = new AbortController();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const send = (body: Record<string, unknown> = { clientRequestId: "request" }) =>
    transport.sendMessages({
      chatId: "chat",
      messages: [],
      abortSignal: stop.signal,
      trigger: "submit-message",
      messageId: undefined,
      body,
    } as never);
  const resume = () =>
    transport.reconnectToStream({ chatId: "chat", abortSignal: stop.signal } as never);

  /** Sends, takes the receipt, and returns the reply's first connection. */
  async function started() {
    const sending = send();
    await flush();
    server.pending.respond(json({ streamId: "reply" }));
    const seen = collect(await sending);
    await flush();
    return { seen, live: server.pending.stream() };
  }

  describe("sending", () => {
    it("asks for a receipt and reads the reply it names from the start", async () => {
      const sending = send({ clientRequestId: "request", chatId: "chat" });
      await flush();

      const post = server.pending;
      expect(post.method).toBe("POST");
      expect(post.url).toBe("http://server.test/api/chat");
      expect(post.headers).toEqual({
        "Content-Type": "application/json",
        Accept: "application/json",
      });
      expect(post.body).toEqual({
        clientRequestId: "request",
        chatId: "chat",
        messages: [],
        trigger: "submit-message",
      });

      post.respond(json({ streamId: "reply" }));
      const seen = collect(await sending);
      await flush();

      const read = server.pending;
      expect(read.method).toBe("GET");
      expect(read.path).toBe("/api/chat/chat/stream");
      expect(Object.fromEntries(read.query)).toEqual({
        stream: "reply",
        after: "0",
      });

      const live = read.stream();
      live.event(1, text("Hello"));
      live.event(2, text(" there"));
      await flush();
      expect(deltas(seen)).toBe("Hello there");
      expect(seen.state).toBe("open");

      live.done(3);
      await flush();
      expect(seen.state).toBe("closed");
      expect(settled).toEqual([]);
      expect(server.calls).toHaveLength(2);
    });

    it("fails with what the server said when the send is refused", async () => {
      const sending = send();
      await flush();
      server.pending.respond(
        new Response("Stream already in progress for this chat", { status: 409 }),
      );

      await expect(sending).rejects.toThrow(
        "Stream already in progress for this chat",
      );
      expect(server.calls).toHaveLength(1);
    });

    it("sends again when a send gets no answer, and takes the receipt it missed", async () => {
      const sending = send();
      await flush();
      server.pending.fail();
      await vi.advanceTimersByTimeAsync(1_000);

      expect(server.calls).toHaveLength(2);
      expect(server.calls[1].body).toEqual(server.calls[0].body);
      server.pending.respond(json({ streamId: "reply" }));
      const seen = collect(await sending);
      await flush();

      expect(server.pending.query.get("stream")).toBe("reply");
      expect(seen.state).toBe("open");
    });

    it("gives up on a send the server never answers", async () => {
      const sending = send();
      const outcome = sending.catch((error: unknown) => error);
      await flush();
      server.pending.fail();
      await vi.advanceTimersByTimeAsync(1_000);
      server.pending.fail();
      await vi.advanceTimersByTimeAsync(2_000);
      server.pending.fail(new TypeError("Still unreachable"));

      expect(await outcome).toEqual(new TypeError("Still unreachable"));
      expect(server.calls).toHaveLength(3);
    });

    it("does not repeat a send the server could not tell from a new message", async () => {
      const unnamed = send({}).catch((error: unknown) => error);
      await flush();
      server.pending.fail();
      expect(await unnamed).toBeInstanceOf(TypeError);

      const temporary = send({ clientRequestId: "request", temporary: true }).catch(
        (error: unknown) => error,
      );
      await flush();
      server.pending.fail();
      expect(await temporary).toBeInstanceOf(TypeError);

      await vi.advanceTimersByTimeAsync(60_000);
      expect(server.calls).toHaveLength(2);
    });

    it("holds a send cut off by the background until the app is back", async () => {
      const sending = send();
      await flush();
      lifecycle.sleep();
      // Each of these would use up the attempts in the foreground.
      server.pending.fail();
      await vi.advanceTimersByTimeAsync(120_000);
      expect(server.calls).toHaveLength(1);

      lifecycle.wake();
      await flush();
      expect(server.calls).toHaveLength(2);
      server.pending.respond(json({ streamId: "reply" }));
      collect(await sending);
      await flush();
      expect(server.pending.query.get("stream")).toBe("reply");
    });

    it("stops with the request when the chat stops it", async () => {
      const sending = send().catch((error: unknown) => error);
      await flush();
      stop.abort();

      expect(await sending).toMatchObject({ name: "AbortError" });
      expect(lifecycle.listeners).toBe(0);
    });
  });

  describe("a lost connection", () => {
    it("is not an error: the reader continues after the last event it has", async () => {
      const { seen, live } = await started();
      live.event(1, text("One "));
      live.event(2, text("two "));
      await flush();
      expect(transport.getConnection()).toBe("connected");

      live.drop();
      await flush();
      expect(seen.state).toBe("open");
      expect(transport.getConnection()).toBe("reconnecting");
      expect(server.calls).toHaveLength(2);

      await vi.advanceTimersByTimeAsync(1_000);
      expect(server.calls).toHaveLength(3);
      expect(Object.fromEntries(server.pending.query)).toEqual({
        stream: "reply",
        after: "2",
      });

      const again = server.pending.stream();
      await flush();
      expect(transport.getConnection()).toBe("connected");
      again.event(3, text("three"));
      again.done(4);
      await flush();

      expect(deltas(seen)).toBe("One two three");
      expect(seen.state).toBe("closed");
      expect(settled).toEqual([]);
    });

    it("tells its listeners when the connection changes", async () => {
      const changes: string[] = [];
      transport.subscribeConnection(() => changes.push(transport.getConnection()));
      const { live } = await started();

      live.drop();
      await vi.advanceTimersByTimeAsync(1_000);
      server.pending.stream().done(1);
      await flush();

      expect(changes).toEqual(["reconnecting", "connected"]);
    });

    it("waits longer after each failure, up to half a minute", async () => {
      const { seen, live } = await started();
      live.drop();
      await flush();

      const waits: number[] = [];
      for (let attempt = 0; attempt < 7; attempt += 1) {
        const before = server.calls.length;
        let waited = 0;
        while (server.calls.length === before) {
          await vi.advanceTimersByTimeAsync(500);
          waited += 500;
        }
        waits.push(waited);
        server.pending.fail();
        await flush();
      }

      expect(waits).toEqual([1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000]);
      expect(Math.max(...waits)).toBe(REPLY_RETRY_MAX_MS);
      expect(seen.state).toBe("open");
    });

    it("starts from a short wait again once events arrive", async () => {
      const { live } = await started();
      live.drop();
      await vi.advanceTimersByTimeAsync(1_000);
      server.pending.fail();
      await vi.advanceTimersByTimeAsync(2_000);
      const again = server.pending.stream();
      again.event(1, text("One"));
      await flush();

      again.drop();
      await flush();
      const before = server.calls.length;
      await vi.advanceTimersByTimeAsync(999);
      expect(server.calls).toHaveLength(before);
      await vi.advanceTimersByTimeAsync(1);
      expect(server.calls).toHaveLength(before + 1);
      expect(server.pending.query.get("after")).toBe("1");
    });

    it("treats an answer that is not the reply as a failed attempt", async () => {
      const { seen, live } = await started();
      live.event(1, text("One"));
      await flush();
      live.drop();
      await vi.advanceTimersByTimeAsync(1_000);

      server.pending.respond(new Response("Bad gateway", { status: 502 }));
      await flush();
      expect(seen.state).toBe("open");
      await vi.advanceTimersByTimeAsync(1_000);
      expect(server.pending.query.get("after")).toBe("1");
    });

    it("counts a request that is never answered as lost", async () => {
      const { seen, live } = await started();
      live.drop();
      await vi.advanceTimersByTimeAsync(1_000);
      const hung = server.pending;

      await vi.advanceTimersByTimeAsync(REPLY_CONNECT_TIMEOUT_MS);
      expect(hung.signal.aborted).toBe(true);
      await vi.advanceTimersByTimeAsync(2_000);
      expect(server.pending).not.toBe(hung);
      expect(seen.state).toBe("open");
    });

    it("replaces a connection that has gone silent", async () => {
      const { seen, live } = await started();
      live.event(1, text("One"));
      await flush();
      const silent = server.pending;

      // The server's own comments count as signs of life.
      await vi.advanceTimersByTimeAsync(REPLY_SILENCE_TIMEOUT_MS - 1);
      live.write(":\n\n");
      await vi.advanceTimersByTimeAsync(REPLY_SILENCE_TIMEOUT_MS - 1);
      expect(silent.signal.aborted).toBe(false);

      await vi.advanceTimersByTimeAsync(1);
      expect(silent.signal.aborted).toBe(true);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(server.pending.query.get("after")).toBe("1");
      expect(seen.state).toBe("open");
    });

    it("skips events it already has", async () => {
      const { seen, live } = await started();
      live.event(1, text("One "));
      live.event(2, text("two "));
      await flush();
      live.drop();
      await vi.advanceTimersByTimeAsync(1_000);

      const again = server.pending.stream();
      again.event(2, text("two "));
      again.event(3, text("three"));
      again.done(4);
      await flush();

      expect(deltas(seen)).toBe("One two three");
    });

    it("fails the reply when the server refuses the reader", async () => {
      const { seen, live } = await started();
      live.drop();
      await vi.advanceTimersByTimeAsync(1_000);
      server.pending.respond(new Response("Unauthorized", { status: 401 }));
      await flush();

      expect(seen.state).toBe("failed");
      expect(seen.error).toEqual(new Error("Unauthorized"));
      expect(transport.getConnection()).toBe("connected");
      expect(lifecycle.listeners).toBe(0);
    });

    it("fails the reply on an event it cannot read", async () => {
      const { seen, live } = await started();
      live.write("id: 1\ndata: {not json\n\n");
      await flush();

      expect(seen.state).toBe("failed");
      expect(seen.error).toEqual(new Error("The reply could not be read."));
    });
  });

  describe("the app's lifecycle", () => {
    it("lets go of the connection in the background and waits there", async () => {
      const { seen, live } = await started();
      live.event(1, text("One "));
      await flush();
      const held = server.pending;

      lifecycle.sleep();
      await flush();
      expect(held.signal.aborted).toBe(true);
      await vi.advanceTimersByTimeAsync(10 * 60_000);
      expect(server.calls).toHaveLength(2);
      expect(seen.state).toBe("open");

      lifecycle.wake();
      await flush();
      expect(server.calls).toHaveLength(3);
      expect(server.pending.query.get("after")).toBe("1");
      const again = server.pending.stream();
      again.event(2, text("two"));
      again.done(3);
      await flush();
      expect(deltas(seen)).toBe("One two");
      expect(seen.state).toBe("closed");
    });

    it("is not reconnecting while it waits in the background, only once it is back", async () => {
      const changes: string[] = [];
      transport.subscribeConnection(() => changes.push(transport.getConnection()));
      const { live } = await started();
      live.event(1, text("One"));
      await flush();

      lifecycle.sleep();
      await flush();
      // Nobody is trying to connect, so the time away is not time spent
      // reconnecting.
      expect(transport.getConnection()).toBe("connected");
      await vi.advanceTimersByTimeAsync(60_000);
      expect(transport.getConnection()).toBe("connected");

      lifecycle.wake();
      await flush();
      expect(transport.getConnection()).toBe("reconnecting");
      server.pending.stream();
      await flush();
      expect(transport.getConnection()).toBe("connected");
      expect(changes).toEqual([
        "reconnecting",
        "connected",
        "reconnecting",
        "connected",
      ]);
    });

    it("waits in the background when the system takes the connection first", async () => {
      const { seen, live } = await started();
      live.event(1, text("One"));
      await flush();

      // The phone locks: the app is in the background, then its socket dies.
      lifecycle.sleep();
      await flush();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(server.calls).toHaveLength(2);

      lifecycle.wake();
      await flush();
      expect(server.calls).toHaveLength(3);
      expect(seen.state).toBe("open");
    });

    it("reads again at once when the app is back, without sitting out the wait", async () => {
      const { live } = await started();
      live.drop();
      await vi.advanceTimersByTimeAsync(1_000);
      server.pending.fail();
      await vi.advanceTimersByTimeAsync(2_000);
      server.pending.fail();
      await flush();
      const before = server.calls.length;

      // Four seconds of waiting are ahead; the app coming back ends them.
      lifecycle.wake();
      await flush();
      expect(server.calls).toHaveLength(before + 1);
    });

    it("replaces a connection that may have died while the app was away", async () => {
      const { seen, live } = await started();
      live.event(1, text("One"));
      await flush();
      const held = server.pending;

      lifecycle.wake();
      await flush();
      expect(held.signal.aborted).toBe(true);
      expect(server.calls).toHaveLength(3);
      expect(server.pending.query.get("after")).toBe("1");
      expect(seen.state).toBe("open");
    });

    it("leaves a working connection alone when the page is looked at again", async () => {
      const { seen, live } = await started();
      live.event(1, text("One "));
      await flush();
      const held = server.pending;

      lifecycle.nudge();
      await flush();
      expect(held.signal.aborted).toBe(false);
      expect(server.calls).toHaveLength(2);

      live.event(2, text("two"));
      live.done(3);
      await flush();
      expect(deltas(seen)).toBe("One two");
    });

    it("ends its wait when the page is looked at again", async () => {
      const { live } = await started();
      live.drop();
      await vi.advanceTimersByTimeAsync(1_000);
      server.pending.fail();
      await flush();
      const before = server.calls.length;

      lifecycle.nudge();
      await flush();
      expect(server.calls).toHaveLength(before + 1);
    });
  });

  describe("a reply that ended out of sight", () => {
    it("ends with the saved reply when the server holds no more events", async () => {
      const { seen, live } = await started();
      live.event(1, text("One"));
      await flush();
      live.drop();
      await vi.advanceTimersByTimeAsync(1_000);

      server.pending.respond(new Response(null, { status: 204 }));
      await flush();
      const status = server.pending;
      expect(status.path).toBe("/api/chat/chat/stream/status");
      expect(Object.fromEntries(status.query)).toEqual({ stream: "reply" });

      const finished = state({ responseMessage: saved });
      status.respond(json(finished));
      await flush();

      expect(seen.state).toBe("closed");
      expect(settled).toEqual([finished]);
      expect(transport.getConnection()).toBe("connected");
      expect(lifecycle.listeners).toBe(0);
    });

    it("asks how the reply stands when its stream closes without an end", async () => {
      const { seen, live } = await started();
      live.event(1, text("One"));
      live.end();
      await flush();

      expect(server.pending.path).toBe("/api/chat/chat/stream/status");
      server.pending.respond(json(state({ status: "aborted" })));
      await flush();
      expect(seen.state).toBe("closed");
      expect(settled).toHaveLength(1);
    });

    it("fails the reply with the server's reason when it failed", async () => {
      const { seen, live } = await started();
      live.drop();
      await vi.advanceTimersByTimeAsync(1_000);
      server.pending.respond(new Response(null, { status: 204 }));
      await flush();

      const failed = state({
        status: "error",
        error: "The provider refused the request.",
        responseMessage: saved,
      });
      server.pending.respond(json(failed));
      await flush();

      expect(seen.state).toBe("failed");
      expect(seen.error).toEqual(new Error("The provider refused the request."));
      // The part of the reply that was saved is still handed over.
      expect(settled).toEqual([failed]);
    });

    it("keeps asking until the server can be reached", async () => {
      const { seen, live } = await started();
      live.drop();
      await vi.advanceTimersByTimeAsync(1_000);
      server.pending.respond(new Response(null, { status: 204 }));
      await flush();

      server.pending.fail();
      await flush();
      expect(transport.getConnection()).toBe("reconnecting");
      expect(seen.state).toBe("open");
      await vi.advanceTimersByTimeAsync(2_000);
      expect(server.pending.path).toBe("/api/chat/chat/stream/status");

      const hung = server.pending;
      await vi.advanceTimersByTimeAsync(REPLY_CONNECT_TIMEOUT_MS);
      expect(hung.signal.aborted).toBe(true);
      await vi.advanceTimersByTimeAsync(4_000);
      expect(server.pending).not.toBe(hung);

      server.pending.respond(json(state()));
      await flush();
      expect(seen.state).toBe("closed");
    });

    it("waits for a reply that is running but has nothing to read yet", async () => {
      const { seen, live } = await started();
      live.drop();
      await vi.advanceTimersByTimeAsync(1_000);
      server.pending.respond(new Response(null, { status: 204 }));
      await flush();
      server.pending.respond(json(state({ active: true, status: "running" })));
      await flush();
      const before = server.calls.length;

      await vi.advanceTimersByTimeAsync(REPLY_STATUS_POLL_MS - 1);
      expect(server.calls).toHaveLength(before);
      await vi.advanceTimersByTimeAsync(1);
      expect(server.pending.path).toBe("/api/chat/chat/stream");
      expect(server.pending.query.get("after")).toBe("0");

      const again = server.pending.stream();
      again.event(1, text("One"));
      again.done(2);
      await flush();
      expect(deltas(seen)).toBe("One");
      expect(seen.state).toBe("closed");
    });

    it("hands over what the server says when another reply runs by now", async () => {
      const { seen, live } = await started();
      live.drop();
      await vi.advanceTimersByTimeAsync(1_000);
      server.pending.respond(new Response(null, { status: 204 }));
      await flush();

      // A server from before per-reply status answers for the chat.
      const other = state({ active: true, status: "running", streamId: "newer" });
      server.pending.respond(json(other));
      await flush();

      expect(seen.state).toBe("closed");
      expect(settled).toEqual([other]);
    });
  });

  describe("a chat that is opened", () => {
    it("has nothing to read when no reply is running, and hands over the last one", async () => {
      const resuming = resume();
      await flush();
      expect(server.pending.path).toBe("/api/chat/chat/stream/status");
      expect([...server.pending.query]).toEqual([]);

      const finished = state({ responseMessage: saved });
      server.pending.respond(json(finished));

      expect(await resuming).toBeNull();
      expect(settled).toEqual([finished]);
      expect(lifecycle.listeners).toBe(0);
    });

    it("reads a running reply from its start", async () => {
      const resuming = resume();
      await flush();
      server.pending.respond(json(state({ active: true, status: "running" })));
      const seen = collect((await resuming)!);
      await flush();

      expect(Object.fromEntries(server.pending.query)).toEqual({
        stream: "reply",
        after: "0",
      });
      const live = server.pending.stream();
      live.event(1, text("One "));
      await flush();
      live.drop();
      await vi.advanceTimersByTimeAsync(1_000);
      expect(server.pending.query.get("after")).toBe("1");
      const again = server.pending.stream();
      again.event(2, text("two"));
      again.done(3);
      await flush();

      expect(deltas(seen)).toBe("One two");
      expect(seen.state).toBe("closed");
      expect(settled).toEqual([]);
    });

    it("never fails for want of a connection", async () => {
      const resuming = resume();
      let answered = false;
      void resuming.then(() => {
        answered = true;
      });
      await flush();
      server.pending.fail();
      await vi.advanceTimersByTimeAsync(1_000);
      server.pending.respond(new Response("Bad gateway", { status: 502 }));
      await vi.advanceTimersByTimeAsync(2_000);
      expect(answered).toBe(false);
      expect(server.calls).toHaveLength(3);

      lifecycle.sleep();
      server.pending.fail();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(server.calls).toHaveLength(3);
      lifecycle.wake();
      await flush();
      server.pending.respond(json(state()));

      expect(await resuming).toBeNull();
    });

    it("has nothing to read in a chat that does not exist or is not allowed", async () => {
      const missing = resume();
      await flush();
      server.pending.respond(new Response("Not found", { status: 404 }));
      expect(await missing).toBeNull();

      const refused = resume();
      await flush();
      server.pending.respond(new Response("Unauthorized", { status: 401 }));
      expect(await refused).toBeNull();
      expect(settled).toEqual([]);
    });

    it("leaves a reply alone that is already being sent or read", async () => {
      const sending = send();
      await flush();
      expect(await resume()).toBeNull();
      expect(server.calls).toHaveLength(1);

      server.pending.respond(json({ streamId: "reply" }));
      collect(await sending);
      await flush();
      const live = server.pending.stream();
      expect(await resume()).toBeNull();
      expect(server.calls).toHaveLength(2);

      // Once the reply has ended there is something to ask about again.
      live.done(1);
      await flush();
      const resuming = resume();
      await flush();
      expect(server.pending.path).toBe("/api/chat/chat/stream/status");
      server.pending.respond(json(state()));
      expect(await resuming).toBeNull();
    });

    it("does not read a reply that a send started while it was asking", async () => {
      const resuming = resume();
      await flush();
      const status = server.pending;
      const sending = send();
      await flush();

      status.respond(json(state({ active: true, status: "running" })));
      expect(await resuming).toBeNull();
      expect(settled).toEqual([]);

      server.pending.respond(json({ streamId: "reply" }));
      collect(await sending);
      await flush();
      expect(server.calls.filter((call) => call.path.endsWith("/stream"))).toHaveLength(1);
    });

    it("stops asking when the chat is closed", async () => {
      const resuming = resume().catch((error: unknown) => error);
      await flush();
      server.pending.fail();
      await flush();
      stop.abort();

      expect(await resuming).toMatchObject({ name: "AbortError" });
      await vi.advanceTimersByTimeAsync(60_000);
      expect(server.calls).toHaveLength(1);
      expect(lifecycle.listeners).toBe(0);
    });
  });

  describe("asking what the chat's reply is doing", () => {
    it("answers with the server's record, running or ended", async () => {
      const asking = transport.find("chat", stop.signal);
      await flush();
      expect(server.pending.path).toBe("/api/chat/chat/stream/status");
      expect([...server.pending.query]).toEqual([]);

      const running = state({ active: true, status: "running" });
      server.pending.respond(json(running));

      expect(await asking).toEqual(running);
      // Asking reads nothing and tells nobody.
      expect(transport.busy).toBe(false);
      expect(settled).toEqual([]);
      expect(lifecycle.listeners).toBe(0);
    });

    it("keeps asking until it is answered, and waits out the background", async () => {
      const asking = transport.find("chat", stop.signal);
      await flush();
      server.pending.fail();
      await vi.advanceTimersByTimeAsync(1_000);
      server.pending.respond(new Response("Bad gateway", { status: 502 }));
      lifecycle.sleep();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(server.calls).toHaveLength(2);

      lifecycle.wake();
      await flush();
      server.pending.respond(json(state()));
      expect(await asking).toEqual(state());
    });

    it("answers null for a chat that does not exist or is not allowed", async () => {
      const missing = transport.find("chat", stop.signal);
      await flush();
      server.pending.respond(new Response("Not found", { status: 404 }));
      expect(await missing).toBeNull();

      const refused = transport.find("chat", stop.signal);
      await flush();
      server.pending.respond(new Response("Forbidden", { status: 403 }));
      expect(await refused).toBeNull();
    });

    it("stops asking with its signal", async () => {
      const asking = transport.find("chat", stop.signal).catch((error: unknown) => error);
      await flush();
      stop.abort();

      expect(await asking).toMatchObject({ name: "AbortError" });
      expect(lifecycle.listeners).toBe(0);
    });
  });

  describe("joining a reply that was named", () => {
    const join = (streamId: string) =>
      transport.reconnectToStream({
        chatId: "chat",
        abortSignal: stop.signal,
        body: { streamId },
      } as never);

    it("reads it from its start without asking the server which reply to read", async () => {
      const seen = collect((await join("reply"))!);
      // Taken up in the same turn: nothing can start in between.
      expect(transport.busy).toBe(true);
      await flush();

      expect(server.calls).toHaveLength(1);
      expect(server.pending.path).toBe("/api/chat/chat/stream");
      expect(Object.fromEntries(server.pending.query)).toEqual({
        stream: "reply",
        after: "0",
      });
      const live = server.pending.stream();
      live.event(1, text("Joined"));
      live.done(2);
      await flush();

      expect(deltas(seen)).toBe("Joined");
      expect(seen.state).toBe("closed");
      expect(transport.busy).toBe(false);
    });

    it("ends with the saved reply when the named one has ended by then", async () => {
      const seen = collect((await join("reply"))!);
      await flush();
      server.pending.respond(new Response(null, { status: 204 }));
      await flush();
      expect(Object.fromEntries(server.pending.query)).toEqual({ stream: "reply" });
      const finished = state({ responseMessage: saved });
      server.pending.respond(json(finished));
      await flush();

      expect(seen.state).toBe("closed");
      expect(settled).toEqual([finished]);
    });

    it("is refused while a message is being sent or a reply read", async () => {
      expect(transport.busy).toBe(false);
      const sending = send();
      await flush();
      expect(transport.busy).toBe(true);
      expect(await join("reply")).toBeNull();

      server.pending.respond(json({ streamId: "reply" }));
      collect(await sending);
      await flush();
      expect(transport.busy).toBe(true);
      expect(await join("reply")).toBeNull();
      expect(server.calls.filter((call) => call.path.endsWith("/stream"))).toHaveLength(1);
    });
  });

  describe("stopping", () => {
    it("ends the stream quietly and lets go of the connection", async () => {
      const { seen, live } = await started();
      live.event(1, text("One"));
      await flush();
      const held = server.pending;

      stop.abort();
      await flush();

      expect(held.signal.aborted).toBe(true);
      expect(seen.state).toBe("closed");
      expect(lifecycle.listeners).toBe(0);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(server.calls).toHaveLength(2);
    });

    it("ends a reader that is waiting to retry", async () => {
      const { seen, live } = await started();
      live.drop();
      await flush();

      stop.abort();
      await flush();
      expect(seen.state).toBe("closed");
      await vi.advanceTimersByTimeAsync(60_000);
      expect(server.calls).toHaveLength(2);
      expect(transport.getConnection()).toBe("connected");
    });
  });

  describe("a reply that is the send's own response", () => {
    /** A temporary chat, or a server from before receipts. */
    async function answeredWithReply(body?: Record<string, unknown>) {
      const sending = send(body);
      await flush();
      const live = server.pending.stream();
      const seen = collect(await sending);
      await flush();
      return { seen, live };
    }

    it("is read as it comes", async () => {
      const { seen, live } = await answeredWithReply();
      live.write(`data: ${JSON.stringify(text("Hello"))}\n\n`);
      live.done();
      await flush();

      expect(deltas(seen)).toBe("Hello");
      expect(seen.state).toBe("closed");
      expect(server.calls).toHaveLength(1);
    });

    it("is not replaced when the app comes back", async () => {
      const { live } = await answeredWithReply();
      live.write(`data: ${JSON.stringify(text("Hello"))}\n\n`);
      await flush();

      lifecycle.wake();
      await flush();
      expect(server.pending.signal.aborted).toBe(false);
      expect(server.calls).toHaveLength(1);
    });

    it("ends with the saved reply when its connection is lost", async () => {
      const { seen, live } = await answeredWithReply();
      live.write(`data: ${JSON.stringify(text("Hel"))}\n\n`);
      await flush();
      live.drop();
      await flush();

      // The reply cannot be read again, so the server is asked how it stands.
      expect(seen.state).toBe("open");
      expect(transport.getConnection()).toBe("reconnecting");
      expect(server.pending.path).toBe("/api/chat/chat/stream/status");
      expect([...server.pending.query]).toEqual([]);
      server.pending.respond(json(state({ active: true, status: "running" })));
      await flush();
      expect(transport.getConnection()).toBe("connected");
      await vi.advanceTimersByTimeAsync(REPLY_STATUS_POLL_MS);
      expect(server.pending.path).toBe("/api/chat/chat/stream/status");

      const finished = state({ responseMessage: saved });
      server.pending.respond(json(finished));
      await flush();
      expect(seen.state).toBe("closed");
      expect(settled).toEqual([finished]);
    });

    it("fails at once when a temporary chat loses its connection: there is no other copy", async () => {
      const { seen, live } = await answeredWithReply({ temporary: true });
      live.write(`data: ${JSON.stringify(text("Hel"))}\n\n`);
      await flush();
      live.drop();
      await flush();

      expect(seen.state).toBe("failed");
      expect(seen.error).toEqual(new TypeError("Software caused connection abort"));
      expect(transport.getConnection()).toBe("connected");
      expect(server.calls).toHaveLength(1);
      expect(settled).toEqual([]);
    });

    it("ends a saved chat's reply quietly when the chat is gone by then", async () => {
      const { seen, live } = await answeredWithReply();
      live.drop();
      await flush();
      server.pending.respond(new Response("Not found", { status: 404 }));
      await flush();

      expect(seen.state).toBe("closed");
      expect(settled).toEqual([]);
    });
  });

  describe("a server from before numbered events", () => {
    it("is not asked to continue a reply it would replay from the start", async () => {
      const resuming = resume();
      await flush();
      server.pending.respond(json(state({ active: true, status: "running" })));
      const seen = collect((await resuming)!);
      await flush();
      const live = server.pending.stream();
      live.write(`data: ${JSON.stringify(text("Hello"))}\n\n`);
      await flush();

      live.drop();
      await vi.advanceTimersByTimeAsync(5_000);
      expect(server.pending.path).toBe("/api/chat/chat/stream/status");
      server.pending.respond(json(state({ active: true, status: "running" })));
      await vi.advanceTimersByTimeAsync(REPLY_STATUS_POLL_MS);
      expect(server.pending.path).toBe("/api/chat/chat/stream/status");

      const finished = state({ responseMessage: saved });
      server.pending.respond(json(finished));
      await flush();
      expect(deltas(seen)).toBe("Hello");
      expect(seen.state).toBe("closed");
      expect(settled).toEqual([finished]);
    });

    it("is asked again when nothing had arrived", async () => {
      const resuming = resume();
      await flush();
      server.pending.respond(json(state({ active: true, status: "running" })));
      collect((await resuming)!);
      await flush();
      server.pending.fail();
      await vi.advanceTimersByTimeAsync(1_000);

      expect(server.pending.path).toBe("/api/chat/chat/stream");
      expect(server.pending.query.get("after")).toBe("0");
    });

    it("has no silence limit: it sends nothing while the model thinks", async () => {
      const resuming = resume();
      await flush();
      server.pending.respond(json(state({ active: true, status: "running" })));
      const seen = collect((await resuming)!);
      await flush();
      const live = server.pending.stream();
      live.write(`data: ${JSON.stringify(text("Hello"))}\n\n`);
      await vi.advanceTimersByTimeAsync(10 * REPLY_SILENCE_TIMEOUT_MS);

      expect(server.pending.signal.aborted).toBe(false);
      expect(seen.state).toBe("open");
    });
  });
});
