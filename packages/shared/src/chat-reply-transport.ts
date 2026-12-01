import type { ChatTransport, UIMessage, UIMessageChunk } from "ai";
import type { ChatGenerationState } from "./chat";
import { createSseParser } from "./sse";

// A reply is a job on the server; this is the one reader of it. Sending a
// message returns a receipt naming the reply, and the reply is then read from
// the server by event number. When the connection breaks the reader waits and
// asks for the events after the last one it received, for as long as it takes.
// The stream it hands to the chat stays open through all of that, so a broken
// connection is never a failed reply: only the server says how a reply ended.

/**
 * "reconnecting" while the reader is trying to get its connection back.
 * A reader parked in the background is not trying, so that time does not
 * count: the app shows this state only once a break has lasted a while.
 */
export type ReplyConnection = "connected" | "reconnecting";

/** What the reader needs to know about the app around it. */
export interface ReplyLifecycle {
  /**
   * Whether the reader may use the network. False parks it: a phone takes
   * the sockets of an app in the background, so there is nothing to retry.
   */
  active(): boolean;
  /**
   * Reports a change the reader should act on at once instead of waiting to
   * retry. `reconnect` says the connection held until now is not to be
   * trusted (the app was away, the network changed) and must be replaced.
   */
  subscribe(listener: (change: { reconnect: boolean }) => void): () => void;
}

interface ReplyResponse {
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  body: ReadableStream<Uint8Array> | null;
  text(): Promise<string>;
  json(): Promise<unknown>;
}

type ReplyFetch = (
  url: string,
  init: {
    method: "GET" | "POST";
    headers?: Record<string, string>;
    body?: string;
    signal: AbortSignal;
  },
) => Promise<ReplyResponse>;

export interface ChatReplyTransportOptions {
  /** The chat API, such as `https://server.example/api/chat`. */
  api: string;
  /** Carries the session; defaults to the platform's `fetch`. */
  fetch?: ReplyFetch;
  lifecycle: ReplyLifecycle;
  /** The body of a send. */
  prepareBody(request: {
    chatId: string;
    messages: UIMessage[];
    body: Record<string, unknown> | undefined;
    trigger: "submit-message" | "regenerate-message";
    messageId: string | undefined;
  }): Record<string, unknown>;
}

/** First wait before reading again; doubles up to the cap while nothing arrives. */
export const REPLY_RETRY_BASE_MS = 1_000;
export const REPLY_RETRY_MAX_MS = 30_000;
/** How long a request may take to be answered before it counts as lost. */
export const REPLY_CONNECT_TIMEOUT_MS = 15_000;
/**
 * The server writes at least a comment every 25 seconds; a connection silent
 * for this long is dead without having said so.
 */
export const REPLY_SILENCE_TIMEOUT_MS = 60_000;
/** How often a reply that cannot be read live is asked after. */
export const REPLY_STATUS_POLL_MS = 1_500;
/** How many times a send that got no answer is tried before it fails. */
export const REPLY_SEND_ATTEMPTS = 3;

/** Answers that will not change by asking again. */
const REFUSED = new Set([401, 403, 404]);

function abortError(): Error {
  const error = new Error("The reply reader was stopped.");
  error.name = "AbortError";
  return error;
}

async function refusal(response: ReplyResponse): Promise<Error> {
  const text = await response.text().catch(() => "");
  return new Error(text.trim() || `The server answered ${response.status}.`);
}

function isJson(response: ReplyResponse): boolean {
  return (response.headers.get("content-type") ?? "")
    .toLowerCase()
    .includes("application/json");
}

/** Waiting that the app's lifecycle and the caller's abort can cut short. */
class Pacer {
  private failures = 0;
  private hurried = false;
  private skip: (() => void) | null = null;
  private readonly unsubscribe: () => void;
  /** Called with whether the connection in use must be replaced. */
  onChange: ((reconnect: boolean) => void) | null = null;

  constructor(
    private readonly lifecycle: ReplyLifecycle,
    readonly signal: AbortSignal,
  ) {
    this.unsubscribe = lifecycle.subscribe(({ reconnect }) => {
      this.hurried = true;
      this.onChange?.(reconnect || !lifecycle.active());
      this.skip?.();
    });
  }

  dispose() {
    this.unsubscribe();
  }

  /** Something arrived: the next wait starts short again. */
  progressed() {
    this.failures = 0;
    this.hurried = false;
  }

  /** Resolves after `ms`, or sooner when the lifecycle reports a change. */
  wait(ms: number): Promise<void> {
    return new Promise((resolve, reject) => {
      if (this.signal.aborted) return reject(abortError());
      const finish = () => {
        clearTimeout(timer);
        this.signal.removeEventListener("abort", aborted);
        this.skip = null;
      };
      const aborted = () => {
        finish();
        reject(abortError());
      };
      const timer = Number.isFinite(ms)
        ? setTimeout(() => {
            finish();
            resolve();
          }, ms)
        : undefined;
      this.signal.addEventListener("abort", aborted, { once: true });
      this.skip = () => {
        finish();
        resolve();
      };
    });
  }

  /** Resolves once the app may use the network. */
  async whenActive(): Promise<void> {
    if (this.signal.aborted) throw abortError();
    while (!this.lifecycle.active()) await this.wait(Infinity);
  }

  /** The wait after a failure: none after a wake, else 1 s doubling to 30 s. */
  async backOff(): Promise<void> {
    if (this.hurried) {
      this.hurried = false;
      return;
    }
    const delay = Math.min(
      REPLY_RETRY_BASE_MS * 2 ** this.failures,
      REPLY_RETRY_MAX_MS,
    );
    this.failures += 1;
    await this.wait(delay);
    this.hurried = false;
  }
}

type ReadOutcome =
  /** The reply ran to its end. */
  | "done"
  /** The stream closed without the reply's end. */
  | "ended"
  /** The server holds no events for the reply. */
  | "empty"
  /** The connection failed or was replaced. */
  | "lost";

export class ChatReplyTransport implements ChatTransport<UIMessage> {
  private readonly api: string;
  private readonly fetch: ReplyFetch;
  private readonly lifecycle: ReplyLifecycle;
  private readonly prepareBody: ChatReplyTransportOptions["prepareBody"];
  private connection: ReplyConnection = "connected";
  /** Sends awaiting their answer, and replies being read. */
  private sending = 0;
  private reading = 0;
  private readonly connectionListeners = new Set<() => void>();
  private readonly settledListeners = new Set<
    (state: ChatGenerationState) => void
  >();

  constructor(options: ChatReplyTransportOptions) {
    this.api = options.api;
    this.fetch =
      options.fetch ??
      ((url, init) => globalThis.fetch(url, init) as Promise<ReplyResponse>);
    this.lifecycle = options.lifecycle;
    this.prepareBody = options.prepareBody;
  }

  /** For `useSyncExternalStore`: whether the reader is between connections. */
  getConnection = (): ReplyConnection => this.connection;
  subscribeConnection = (listener: () => void): (() => void) => {
    this.connectionListeners.add(listener);
    return () => this.connectionListeners.delete(listener);
  };

  /**
   * Hears how a reply ended when that was learned from the server's record
   * instead of from the reply's own events: the server no longer had them to
   * give. The state carries the saved message.
   */
  onSettled(listener: (state: ChatGenerationState) => void): () => void {
    this.settledListeners.add(listener);
    return () => this.settledListeners.delete(listener);
  }

  /**
   * Whether this transport has a send awaiting its answer or a reply being
   * read. The chat must not be asked to join a reply meanwhile.
   */
  get busy(): boolean {
    return this.sending > 0 || this.reading > 0;
  }

  private setConnection(connection: ReplyConnection) {
    if (this.connection === connection) return;
    this.connection = connection;
    for (const listener of [...this.connectionListeners]) listener();
  }

  private settled(state: ChatGenerationState) {
    for (const listener of [...this.settledListeners]) listener(state);
  }

  async sendMessages({
    chatId,
    messages,
    abortSignal,
    body,
    trigger,
    messageId,
  }: Parameters<ChatTransport<UIMessage>["sendMessages"]>[0]): Promise<
    ReadableStream<UIMessageChunk>
  > {
    const signal = abortSignal ?? new AbortController().signal;
    const request = this.prepareBody({
      chatId,
      messages,
      body: body as Record<string, unknown> | undefined,
      trigger,
      messageId,
    });
    this.sending += 1;
    let response: ReplyResponse;
    try {
      response = await this.send(request, signal);
    } finally {
      this.sending -= 1;
    }
    if (!response.ok) throw await refusal(response);
    if (isJson(response)) {
      const receipt = (await response.json()) as { streamId?: unknown } | null;
      if (typeof receipt?.streamId !== "string") {
        throw new Error("The server did not name the reply.");
      }
      return this.read({
        chatId,
        streamId: receipt.streamId,
        numbered: true,
        saved: true,
        body: null,
        signal,
      });
    }
    // No receipt: the reply is this response's body. That is a temporary
    // chat, which has no other copy, or a server from before receipts.
    if (!response.body) throw new Error("The response body is empty.");
    return this.read({
      chatId,
      streamId: null,
      numbered: false,
      saved: request.temporary !== true,
      body: response.body,
      signal,
    });
  }

  /**
   * The chat's reply as the server has it now: running, or how the last one
   * ended. Asks until it is answered, waiting out the background. Null when
   * the server has no such chat for this session.
   */
  async find(
    chatId: string,
    signal: AbortSignal,
  ): Promise<ChatGenerationState | null> {
    const pacer = new Pacer(this.lifecycle, signal);
    try {
      for (;;) {
        await pacer.whenActive();
        let answer: ChatGenerationState | null | "lost";
        try {
          answer = await this.status(chatId, null, signal);
        } catch (error) {
          if (signal.aborted) throw error;
          // Refused: there is nothing here for this session to read.
          return null;
        }
        if (answer !== "lost") return answer;
        await pacer.backOff();
      }
    } finally {
      pacer.dispose();
    }
  }

  /**
   * Joins a reply this transport is not reading. The chat's `resumeStream`
   * ends here, and the chat is left idle when this answers null, whatever it
   * was doing: call it only for a reply `find` reported running, named in
   * the request's body as `streamId`, and only while the transport is not
   * `busy`. Named like that, the reply is joined without asking again.
   */
  async reconnectToStream({
    chatId,
    abortSignal,
    body,
  }: Parameters<ChatTransport<UIMessage>["reconnectToStream"]>[0]): Promise<
    ReadableStream<UIMessageChunk> | null
  > {
    const signal = abortSignal ?? new AbortController().signal;
    // The reply this would find is the one already being sent or read.
    if (this.busy) return null;
    let streamId = (body as { streamId?: unknown } | undefined)?.streamId;
    if (typeof streamId !== "string") {
      const state = await this.find(chatId, signal);
      if (!state || this.busy) return null;
      if (!state.active || !state.streamId) {
        this.settled(state);
        return null;
      }
      streamId = state.streamId;
    }
    return this.read({
      chatId,
      streamId: streamId as string,
      // Known once its events arrive: a server from before numbered events
      // replays the reply from its start instead.
      numbered: false,
      saved: true,
      body: null,
      signal,
    });
  }

  /**
   * Sends the message. A send that got no answer is repeated only when the
   * server can tell the repeat from a second message, which it does by the
   * request's `clientRequestId`: it then answers with the first one's receipt.
   */
  private async send(
    request: Record<string, unknown>,
    signal: AbortSignal,
  ): Promise<ReplyResponse> {
    const payload = JSON.stringify(request);
    const repeatable =
      typeof request.clientRequestId === "string" && request.temporary !== true;
    const pacer = new Pacer(this.lifecycle, signal);
    let failures = 0;
    try {
      for (;;) {
        await pacer.whenActive();
        try {
          return await this.fetch(this.api, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              // Asks for the receipt. A server from before receipts ignores
              // this and answers with the reply itself.
              Accept: "application/json",
            },
            body: payload,
            signal,
          });
        } catch (error) {
          if (signal.aborted || !repeatable) throw error;
          // A send cut off by the app going to the background says nothing
          // about the server; it is sent again when the app is back.
          if (this.lifecycle.active()) {
            failures += 1;
            if (failures >= REPLY_SEND_ATTEMPTS) throw error;
            await pacer.backOff();
          }
        }
      }
    } finally {
      pacer.dispose();
    }
  }

  /** The reply's record. Null: no such chat or reply. "lost": ask again. */
  private async status(
    chatId: string,
    streamId: string | null,
    signal: AbortSignal,
  ): Promise<ChatGenerationState | null | "lost"> {
    const attempt = new AbortController();
    const abort = () => attempt.abort();
    signal.addEventListener("abort", abort, { once: true });
    const deadline = setTimeout(abort, REPLY_CONNECT_TIMEOUT_MS);
    let response: ReplyResponse;
    try {
      const query = streamId ? `?stream=${encodeURIComponent(streamId)}` : "";
      response = await this.fetch(
        `${this.api}/${encodeURIComponent(chatId)}/stream/status${query}`,
        { method: "GET", signal: attempt.signal },
      );
      if (response.status === 404) return null;
      if (response.ok) return (await response.json()) as ChatGenerationState;
    } catch {
      if (signal.aborted) throw abortError();
      return "lost";
    } finally {
      clearTimeout(deadline);
      signal.removeEventListener("abort", abort);
    }
    if (REFUSED.has(response.status)) throw await refusal(response);
    return "lost";
  }

  private read(options: {
    chatId: string;
    streamId: string | null;
    /** The server numbers this reply's events, so it can be continued. */
    numbered: boolean;
    /** The server keeps a record of the reply. A temporary chat has none. */
    saved: boolean;
    body: ReadableStream<Uint8Array> | null;
    signal: AbortSignal;
  }): ReadableStream<UIMessageChunk> {
    // Stops the reader when the chat stops the request or drops the stream.
    const stopped = new AbortController();
    const stop = () => stopped.abort();
    if (options.signal.aborted) stop();
    else options.signal.addEventListener("abort", stop, { once: true });
    this.reading += 1;
    return new ReadableStream<UIMessageChunk>({
      start: (controller) => {
        void this.run({ ...options, signal: stopped.signal }, controller).finally(
          () => {
            this.reading -= 1;
            options.signal.removeEventListener("abort", stop);
          },
        );
      },
      cancel: stop,
    });
  }

  private async run(
    {
      chatId,
      streamId,
      numbered,
      saved,
      body,
      signal,
    }: {
      chatId: string;
      streamId: string | null;
      numbered: boolean;
      saved: boolean;
      body: ReadableStream<Uint8Array> | null;
      signal: AbortSignal;
    },
    controller: ReadableStreamDefaultController<UIMessageChunk>,
  ): Promise<void> {
    const pacer = new Pacer(this.lifecycle, signal);
    /** The number of the last event received. */
    let after = 0;
    let received = 0;
    /** The connection in use, when it is one that can be replaced. */
    let attempt: AbortController | null = null;
    /** What broke the connection last. */
    let failure: unknown;
    pacer.onChange = (reconnect) => {
      if (reconnect) attempt?.abort();
    };

    /** Waits out the background, where the reader is not trying to connect. */
    const whenActive = async () => {
      if (this.lifecycle.active()) return;
      const before = this.connection;
      this.setConnection("connected");
      await pacer.whenActive();
      this.setConnection(before);
    };

    // The reply can be read again from where this reader is: the server
    // numbers its events, or none has arrived yet.
    const canReadAgain = () => streamId !== null && (numbered || received === 0);

    const consume = async (
      source: ReadableStream<Uint8Array>,
      connection: AbortController | null,
    ): Promise<ReadOutcome> => {
      const reader = source.getReader();
      const decoder = new TextDecoder();
      let finished = false;
      let malformed: unknown;
      const parse = createSseParser(({ id, data }) => {
        if (finished || malformed) return;
        if (data === "[DONE]") {
          finished = true;
          return;
        }
        const number = id === undefined ? Number.NaN : Number(id);
        if (Number.isSafeInteger(number)) {
          // An event this reader already has.
          if (number <= after) return;
          numbered = true;
        }
        let chunk: UIMessageChunk;
        try {
          chunk = JSON.parse(data) as UIMessageChunk;
        } catch (error) {
          malformed = error;
          return;
        }
        if (Number.isSafeInteger(number)) after = number;
        received += 1;
        pacer.progressed();
        controller.enqueue(chunk);
      });
      let silence: ReturnType<typeof setTimeout> | undefined;
      const listen = () => {
        clearTimeout(silence);
        // Only a server that numbers events is known to break its silences.
        if (connection && numbered) {
          silence = setTimeout(
            () => connection.abort(),
            REPLY_SILENCE_TIMEOUT_MS,
          );
        }
      };
      try {
        listen();
        while (!finished && !malformed) {
          const { done, value } = await reader.read();
          if (done) break;
          parse(decoder.decode(value, { stream: true }));
          listen();
        }
      } catch (error) {
        if (signal.aborted) throw abortError();
        failure = error;
        return "lost";
      } finally {
        clearTimeout(silence);
        void reader.cancel().catch(() => undefined);
      }
      if (malformed) throw new Error("The reply could not be read.");
      return finished ? "done" : "ended";
    };

    const attach = async (): Promise<ReadOutcome> => {
      const connection = new AbortController();
      attempt = connection;
      const abort = () => connection.abort();
      signal.addEventListener("abort", abort, { once: true });
      const deadline = setTimeout(abort, REPLY_CONNECT_TIMEOUT_MS);
      try {
        let response: ReplyResponse;
        try {
          response = await this.fetch(
            `${this.api}/${encodeURIComponent(chatId)}/stream?stream=${encodeURIComponent(streamId!)}&after=${after}`,
            { method: "GET", signal: connection.signal },
          );
        } catch (error) {
          if (signal.aborted) throw abortError();
          failure = error;
          return "lost";
        } finally {
          clearTimeout(deadline);
        }
        if (response.status === 204) return "empty";
        if (REFUSED.has(response.status)) throw await refusal(response);
        if (!response.ok || !response.body) {
          failure = new Error(`The server answered ${response.status}.`);
          return "lost";
        }
        this.setConnection("connected");
        return await consume(response.body, connection);
      } finally {
        signal.removeEventListener("abort", abort);
        if (attempt === connection) attempt = null;
      }
    };

    /**
     * Asks the server how the reply stands when it cannot be read live.
     * Returns true to read again, false once the stream has been ended.
     */
    const settle = async (): Promise<boolean> => {
      for (;;) {
        await whenActive();
        const state = await this.status(chatId, streamId, signal);
        if (state === "lost") {
          this.setConnection("reconnecting");
          await pacer.backOff();
          continue;
        }
        if (state === null) {
          // The chat is gone, and what was read of the reply with it.
          controller.close();
          return false;
        }
        this.setConnection("connected");
        const ours = streamId === null || state.streamId === streamId;
        if (state.active && ours) {
          // Running, with no events to read: it is still being set up, or
          // this server cannot replay it. Ask again shortly.
          await pacer.wait(REPLY_STATUS_POLL_MS);
          if (canReadAgain()) return true;
          continue;
        }
        this.settled(state);
        if (ours && state.status === "error" && state.error) {
          throw new Error(state.error);
        }
        controller.close();
        return false;
      }
    };

    try {
      let source = body;
      for (;;) {
        let outcome: ReadOutcome;
        if (source) {
          // The send's own response cannot be asked for again, so nothing
          // replaces it while it lives.
          outcome = await consume(source, null);
          source = null;
        } else {
          await whenActive();
          outcome = await attach();
        }
        if (outcome === "done") {
          controller.close();
          return;
        }
        if (!saved) {
          // The only copy of this reply was the connection it came on.
          if (outcome === "lost") throw failure;
          controller.close();
          return;
        }
        if (outcome === "lost") {
          this.setConnection("reconnecting");
          if (canReadAgain()) {
            await pacer.backOff();
            continue;
          }
        }
        if (!(await settle())) return;
      }
    } catch (error) {
      try {
        // A reader the chat stopped ends quietly; anything else is what the
        // server said, and is the reply's error.
        if (signal.aborted) controller.close();
        else controller.error(error);
      } catch {
        // The chat already dropped the stream.
      }
    } finally {
      pacer.dispose();
      this.setConnection("connected");
    }
  }
}
