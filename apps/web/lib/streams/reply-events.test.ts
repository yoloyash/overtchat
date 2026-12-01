import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ after: vi.fn() }));

import {
  holdsReply,
  KEEPALIVE_AFTER_SILENCE_MS,
  KEPT_AFTER_END_MS,
  publishReply,
  readReply,
  resetReplyEventsForTests,
} from "./reply-events";

/** A source the test feeds by hand. */
function source() {
  let controller!: ReadableStreamDefaultController<string>;
  const stream = new ReadableStream<string>({
    start(c) {
      controller = c;
    },
  });
  return {
    stream,
    push: (frame: string) => controller.enqueue(frame),
    end: () => controller.close(),
    fail: (error: unknown) => controller.error(error),
  };
}

const frame = (text: string) => `data: ${text}\n\n`;
const numbered = (n: number, text: string) => `id: ${n}\n${frame(text)}`;
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
/** What every read starts with, so its response's headers leave at once. */
const OPENING = ":\n\n";

/** A reader past the opening frame. */
async function attach(stream: ReadableStream<string>) {
  const reader = stream.getReader();
  expect((await reader.read()).value).toBe(OPENING);
  return reader;
}

/** The reply's frames to its end, after the opening one. */
async function drain(stream: ReadableStream<string>): Promise<string[]> {
  const frames: string[] = [];
  const reader = await attach(stream);
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return frames;
    frames.push(value);
  }
}

describe("reply events", () => {
  beforeEach(() => {
    resetReplyEventsForTests();
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("holds a reply from the moment it is published", () => {
    const reply = source();
    void publishReply("reply", reply.stream);

    expect(holdsReply("reply")).toBe(true);
    expect(readReply("reply")).not.toBeNull();
    expect(readReply("another")).toBeNull();
  });

  it("gives a reader the events so far, then the live ones, numbered", async () => {
    const reply = source();
    const published = publishReply("reply", reply.stream);
    reply.push(frame("one"));
    reply.push(frame("two"));
    await settle();

    const reader = await attach(readReply("reply")!);
    expect((await reader.read()).value).toBe(numbered(1, "one"));
    expect((await reader.read()).value).toBe(numbered(2, "two"));

    const next = reader.read();
    reply.push(frame("three"));
    expect((await next).value).toBe(numbered(3, "three"));

    reply.end();
    expect((await reader.read()).done).toBe(true);
    await published;
  });

  it("opens every read with a frame, before the reply has any event", async () => {
    const reply = source();
    const published = publishReply("reply", reply.stream);

    // Nothing to send yet: the frame is what tells the reader it is attached.
    const reader = readReply("reply")!.getReader();
    expect((await reader.read()).value).toBe(OPENING);

    reply.end();
    expect((await reader.read()).done).toBe(true);
    await published;
  });

  it("continues after the event a reader names", async () => {
    const reply = source();
    const published = publishReply("reply", reply.stream);
    for (const text of ["one", "two", "three"]) reply.push(frame(text));
    await settle();

    const frames = drain(readReply("reply", 2)!);
    reply.push(frame("four"));
    reply.end();

    expect(await frames).toEqual([numbered(3, "three"), numbered(4, "four")]);
    await published;
  });

  it("waits for the next event when a reader has them all", async () => {
    const reply = source();
    const published = publishReply("reply", reply.stream);
    reply.push(frame("one"));
    await settle();

    // A number past the end is treated as the end: nothing is skipped.
    const frames = drain(readReply("reply", 99)!);
    reply.push(frame("two"));
    reply.end();

    expect(await frames).toEqual([numbered(2, "two")]);
    await published;
  });

  it("serves several readers at their own positions", async () => {
    const reply = source();
    const published = publishReply("reply", reply.stream);
    reply.push(frame("one"));
    reply.push(frame("two"));
    await settle();

    const fromStart = drain(readReply("reply")!);
    const fromOne = drain(readReply("reply", 1)!);
    reply.push(frame("three"));
    reply.end();

    expect(await fromStart).toEqual([
      numbered(1, "one"),
      numbered(2, "two"),
      numbered(3, "three"),
    ]);
    expect(await fromOne).toEqual([numbered(2, "two"), numbered(3, "three")]);
    await published;
  });

  it("runs the reply to its end with nobody reading", async () => {
    const reply = source();
    const published = publishReply("reply", reply.stream);
    for (let index = 0; index < 500; index += 1) reply.push(frame(`${index}`));
    reply.end();

    await published;
    // Whoever reads next gets all of it.
    expect((await drain(readReply("reply")!)).length).toBe(500);
  });

  it("gives a reader that attaches after the end the whole reply, then closes", async () => {
    const reply = source();
    const published = publishReply("reply", reply.stream);
    reply.push(frame("one"));
    await settle();
    const attached = readReply("reply")!;

    reply.push(frame("two"));
    reply.end();
    await published;

    expect(holdsReply("reply")).toBe(true);
    expect(await drain(readReply("reply")!)).toEqual([
      numbered(1, "one"),
      numbered(2, "two"),
    ]);
    expect(await drain(readReply("reply", 1)!)).toEqual([numbered(2, "two")]);
    // A reader that has every event is told the reply is over.
    expect(await drain(readReply("reply", 2)!)).toEqual([]);
    expect(await drain(attached)).toEqual([
      numbered(1, "one"),
      numbered(2, "two"),
    ]);
  });

  it("drops the events five minutes after the reply ends", async () => {
    vi.useFakeTimers();
    const reply = source();
    const published = publishReply("reply", reply.stream);
    reply.push(frame("one"));
    reply.end();
    await vi.advanceTimersByTimeAsync(0);
    await published;

    await vi.advanceTimersByTimeAsync(KEPT_AFTER_END_MS - 1);
    expect(holdsReply("reply")).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(holdsReply("reply")).toBe(false);
    expect(readReply("reply")).toBeNull();
  });

  it("ends the reply for its readers when the source fails", async () => {
    const reply = source();
    const published = publishReply("reply", reply.stream);
    reply.push(frame("one"));
    await settle();
    const frames = drain(readReply("reply")!);

    reply.fail(new Error("provider went away"));

    await expect(published).resolves.toBeUndefined();
    expect(await frames).toEqual([numbered(1, "one")]);
    // What it produced is kept like any other reply's.
    expect(await drain(readReply("reply")!)).toEqual([numbered(1, "one")]);
  });

  it("forgets a reader that goes away", async () => {
    const reply = source();
    const published = publishReply("reply", reply.stream);
    const reader = await attach(readReply("reply")!);
    const pending = reader.read();
    await settle();

    await reader.cancel();
    expect((await pending).done).toBe(true);

    // The reply carries on without it.
    reply.push(frame("one"));
    await settle();
    expect(await drain(readReply("reply", 0)!.pipeThrough(firstOnly()))).toEqual([
      numbered(1, "one"),
    ]);
    reply.end();
    await published;
  });

  it("keeps a second reply under the same id apart from the first", async () => {
    vi.useFakeTimers();
    const first = source();
    const firstPublished = publishReply("reply", first.stream);
    first.push(frame("first"));
    first.end();
    await vi.advanceTimersByTimeAsync(0);
    await firstPublished;

    await vi.advanceTimersByTimeAsync(KEPT_AFTER_END_MS - 1_000);
    const second = source();
    const secondPublished = publishReply("reply", second.stream);
    second.push(frame("second"));
    second.end();
    await vi.advanceTimersByTimeAsync(0);
    await secondPublished;

    // The first reply's time running out does not drop the second's events.
    await vi.advanceTimersByTimeAsync(1_000);
    expect(holdsReply("reply")).toBe(true);
    await vi.advanceTimersByTimeAsync(KEPT_AFTER_END_MS);
    expect(holdsReply("reply")).toBe(false);
  });

  it("writes a comment after a silence so the connection is not dropped", async () => {
    vi.useFakeTimers();
    const reply = source();
    const published = publishReply("reply", reply.stream);
    reply.push(frame("one"));
    await vi.advanceTimersByTimeAsync(0);

    const reader = await attach(readReply("reply")!);
    expect((await reader.read()).value).toBe(numbered(1, "one"));

    const waiting = reader.read();
    await vi.advanceTimersByTimeAsync(KEEPALIVE_AFTER_SILENCE_MS - 1);
    reply.push(frame("two"));
    expect((await waiting).value).toBe(numbered(2, "two"));

    // The silence is counted from the last event, not from the attach.
    const silent = reader.read();
    await vi.advanceTimersByTimeAsync(KEEPALIVE_AFTER_SILENCE_MS - 1);
    let settled = false;
    void silent.then(() => {
      settled = true;
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect((await silent).value).toBe(":\n\n");

    reply.end();
    await vi.advanceTimersByTimeAsync(0);
    expect((await reader.read()).done).toBe(true);
    await published;
  });
});

/** Passes the first event on and stops reading, as a client that hangs up does. */
function firstOnly(): TransformStream<string, string> {
  return new TransformStream<string, string>({
    transform(chunk, controller) {
      controller.enqueue(chunk);
      if (chunk !== OPENING) controller.terminate();
    },
  });
}
