import "server-only";
import { after } from "next/server";

// A reply is a job in this process, not a response to one request. The
// generation publishes its events here as it produces them, whoever is or is
// not reading, and any number of readers attach at an event number: they get
// the events after it, then the live ones. A reader that lost its connection
// asks for the events after the last one it received.
//
// The events of a reply are kept for a few minutes after it ends, so a reader
// that attaches late still reads the reply as it ran: one whose request
// arrives after a short reply is already over, or a phone unlocked just after
// the reply finished. After that the saved message is the record: a reader is
// told there is nothing to read and loads the saved result.
//
// The map hangs off globalThis for the reason given in cancel-registry.ts:
// the server's startup code is built apart from its routes, and a generation
// the scheduler starts must be one the routes can read.

interface Reply {
  /** Server-sent event frames, in order. Event `n` is `events[n - 1]`. */
  events: string[];
  ended: boolean;
  /** Readers waiting for the next event or for the end. */
  waiting: Set<() => void>;
}

const globalForReplies = globalThis as typeof globalThis & {
  overtchatReplyEvents?: Map<string, Reply>;
};
const replies = (globalForReplies.overtchatReplyEvents ??= new Map<
  string,
  Reply
>());

/** A comment frame; event-stream parsers skip it. */
const KEEPALIVE_FRAME = ":\n\n";
/** Proxies and phones drop a connection that stays silent for too long. */
export const KEEPALIVE_AFTER_SILENCE_MS = 25_000;
/** How long a reply's events are kept after it ends. */
export const KEPT_AFTER_END_MS = 5 * 60_000;

/**
 * Reads the generation's event frames to the end and keeps them for readers,
 * during the reply and for `KEPT_AFTER_END_MS` after it. Resolves when the
 * reply has ended. Never rejects: a failed source ends the reply, and what
 * happened is recorded with the generation.
 */
export async function publishReply(
  streamId: string,
  frames: ReadableStream<string>,
): Promise<void> {
  const reply: Reply = { events: [], ended: false, waiting: new Set() };
  replies.set(streamId, reply);
  const wake = () => {
    for (const resume of [...reply.waiting]) resume();
  };
  const reader = frames.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      reply.events.push(value);
      wake();
    }
  } catch (error) {
    console.warn("[reply-events] the reply ended with a stream failure", error);
  } finally {
    reply.ended = true;
    wake();
    const drop = setTimeout(() => {
      if (replies.get(streamId) === reply) replies.delete(streamId);
    }, KEPT_AFTER_END_MS);
    drop.unref?.();
  }
}

/**
 * Ties the work to the request that started the reply. A reply the server
 * starts itself, such as a scheduled task, has no request; this long-lived
 * process finishes the work either way.
 */
export function keepReplyAlive(work: Promise<unknown>): void {
  try {
    after(work);
  } catch {
    void work.catch(() => undefined);
  }
}

/** Whether this process holds the events of a reply, running or just ended. */
export function holdsReply(streamId: string): boolean {
  return replies.has(streamId);
}

/**
 * The events after number `after` (0 reads from the start), each carrying its
 * number as the frame's `id`, followed by the live ones until the reply ends.
 * Null when this process holds no events for the reply: it never ran here, or
 * it ended too long ago.
 */
export function readReply(
  streamId: string,
  after = 0,
): ReadableStream<string> | null {
  const reply = replies.get(streamId);
  if (!reply) return null;

  let next = Math.min(Math.max(0, Math.trunc(after)), reply.events.length);
  let resume: (() => void) | undefined;
  let keepalive: ReturnType<typeof setTimeout> | undefined;
  let lastWrite = Date.now();
  let closed = false;

  const close = () => {
    closed = true;
    clearTimeout(keepalive);
    resume?.();
  };

  return new ReadableStream<string>({
    start(controller) {
      // The response's headers leave with its first bytes. A reader that
      // attaches while the reply is quiet must still learn at once that it is
      // attached, or it takes the silence for a connection that never opened.
      controller.enqueue(KEEPALIVE_FRAME);
      const scheduleKeepalive = () => {
        const wait = Math.max(
          0,
          lastWrite + KEEPALIVE_AFTER_SILENCE_MS - Date.now(),
        );
        keepalive = setTimeout(() => {
          if (closed) return;
          // A reader that is not taking what it was sent gets nothing more.
          const reading = (controller.desiredSize ?? 0) > 0;
          if (reading && Date.now() - lastWrite >= KEEPALIVE_AFTER_SILENCE_MS) {
            try {
              controller.enqueue(KEEPALIVE_FRAME);
              lastWrite = Date.now();
            } catch {
              close();
              return;
            }
          }
          scheduleKeepalive();
        }, wait);
        keepalive.unref?.();
      };
      scheduleKeepalive();
    },
    async pull(controller) {
      while (!closed) {
        if (next < reply.events.length) {
          next += 1;
          lastWrite = Date.now();
          controller.enqueue(`id: ${next}\n${reply.events[next - 1]}`);
          return;
        }
        if (reply.ended) {
          close();
          controller.close();
          return;
        }
        await new Promise<void>((resolve) => {
          const waiter = () => {
            reply.waiting.delete(waiter);
            resume = undefined;
            resolve();
          };
          resume = waiter;
          reply.waiting.add(waiter);
        });
      }
    },
    cancel() {
      close();
    },
  });
}

/** Test seam: forget every reply. */
export function resetReplyEventsForTests(): void {
  replies.clear();
}
