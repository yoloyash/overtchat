import { act, createElement, useLayoutEffect, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { AgentTranscriptItem } from "@/lib/agents/presentation";

// React selects its input-event implementation when the renderer loads.
// Install the DOM first so keyboard events use the browser path.
await vi.hoisted(async () => {
  const { parseHTML } = await import("linkedom");
  const { window } = parseHTML("<html><body></body></html>");
  Object.defineProperty(window.document, "oninput", { value: null });
  vi.stubGlobal("window", window);
  vi.stubGlobal("document", window.document);
  vi.stubGlobal("Element", window.Element);
  vi.stubGlobal("HTMLElement", window.HTMLElement);
  vi.stubGlobal("MutationObserver", window.MutationObserver);
  vi.stubGlobal("CSS", { escape: (value: string) => value });
  vi.stubGlobal("requestAnimationFrame", () => 0);
  vi.stubGlobal("cancelAnimationFrame", () => {});
  Object.assign(window, { getSelection: () => null });
  Object.assign(window.Element.prototype, {
    getBoundingClientRect: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  });
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
});

// The connector's answers, by anchor and query; a search with none is in flight.
const searches = vi.hoisted(() => new Map<string, unknown>());
vi.mock("@/lib/queries/agentSessions", () => ({
  useAgentSessionSearch: (_id: string, anchor: string | null, query: string) => {
    const data =
      anchor && query ? searches.get(`${anchor}|${query}`) : undefined;
    return {
      data,
      isSuccess: data !== undefined,
      isError: false,
      refetch: () => {},
    };
  },
}));

const { useAgentFind } = await import("@/components/agents/useAgentFind");

const reply = (key: string, text: string) =>
  ({ type: "assistant_text", key, text }) as AgentTranscriptItem;
const anchorOf = (before: number) =>
  JSON.stringify({ epoch: "e", before, id: `m${before}` });
/** What the connector found in the messages older than `before`. */
function found(
  before: number,
  query: string,
  matches: Array<{ index: number; count: number }>,
) {
  searches.set(`${anchorOf(before)}|${query}`, {
    sessionId: "s",
    cursor: { epoch: "e", sequence: 1 },
    anchor: anchorOf(before),
    matches,
    truncated: false,
  });
}

/** `before` is where the loaded messages begin; null when nothing is older. */
type Transcript = {
  items: AgentTranscriptItem[];
  before: number | null;
  liveKey?: string;
};
let transcript: Transcript;
let loading: boolean;
const load = vi.fn();
let find: ReturnType<typeof useAgentFind>;
let root: Root;
let scroll: HTMLElement;

function Harness() {
  const scrollRef = useRef<HTMLElement | null>(scroll);
  const current = useAgentFind({
    sessionId: "s",
    items: transcript.items,
    liveKey: transcript.liveKey,
    anchor: transcript.before === null ? null : anchorOf(transcript.before),
    history: { loading, load },
    scrollRef,
    onSelect: () => {},
  });
  useLayoutEffect(() => {
    find = current;
  });
  return null;
}

async function render(next?: Partial<Transcript>) {
  transcript = { ...transcript, ...next };
  await act(async () => root.render(createElement(Harness)));
}
async function wait(ms = 0) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}
async function open(items: AgentTranscriptItem[], before: number | null) {
  transcript = { items, before };
  await render();
  await act(async () => {
    const event = new window.Event("keydown", { bubbles: true, cancelable: true });
    Object.assign(event, { key: "f", ctrlKey: true });
    window.dispatchEvent(event);
  });
}
async function type(query: string, settle = true) {
  await act(async () => find.setQuery(query));
  if (settle) await wait(120);
}
/** The history load a step asked for brings a page of older rows. */
async function page(items: AgentTranscriptItem[], before: number) {
  loading = true;
  await render();
  loading = false;
  await render({ items: [...items, ...transcript.items], before });
  await wait();
}
const position = () => [find.activeIndex + 1, find.total];

beforeEach(() => {
  vi.useFakeTimers();
  searches.clear();
  load.mockClear();
  loading = false;
  scroll = document.createElement("div") as unknown as HTMLElement;
  root = createRoot(document.createElement("div") as unknown as HTMLElement);
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.useRealTimers();
});

const newest = [reply("a", "foo one"), reply("b", "foo two")];

it("steps back from the first loaded match into older history", async () => {
  found(50, "foo", [{ index: 40, count: 1 }]);
  await open(newest, 50);
  await type("foo");
  expect(position()).toEqual([2, 3]);
  await act(async () => find.previous());
  expect(load).toHaveBeenCalledTimes(1);
  expect(find.pending).toBe(true);
  await page([reply("old", "foo old")], 30);
  expect(position()).toEqual([1, 3]);
  expect(find.pending).toBe(false);
});

it("holds a step past the loaded matches until older messages are searched", async () => {
  await open(newest, 50);
  await type("foo");
  expect(find.counting).toBe(true);
  // Which match is before the first loaded one is not known yet.
  await act(async () => find.previous());
  expect(find.pending).toBe(true);
  expect(load).not.toHaveBeenCalled();
  found(50, "foo", [{ index: 40, count: 3 }]);
  await render();
  await wait();
  expect(load).toHaveBeenCalledTimes(1);
  await page([reply("old", "foo foo foo")], 30);
  expect(position()).toEqual([3, 5]);
});

it("wraps forward to the oldest match once older messages are searched", async () => {
  await open(newest, 50);
  await type("foo");
  await act(async () => find.next());
  await act(async () => find.next());
  expect(find.pending).toBe(true);
  found(50, "foo", [{ index: 5, count: 1 }]);
  await render();
  await wait();
  await page([reply("mid", "nothing")], 20);
  await page([reply("oldest", "foo oldest")], 0);
  expect(position()).toEqual([1, 3]);
});

it("drops a step when the query it was made for is replaced", async () => {
  await open([reply("a", "bar one"), reply("b", "bar two")], 50);
  await type("foo");
  // The reader types on; the old query's answer lands before the new one is searched.
  await type("bar", false);
  await wait(40);
  found(50, "foo", [{ index: 40, count: 1 }]);
  await render();
  await wait();
  expect(load).not.toHaveBeenCalled();
  found(50, "bar", []);
  await wait(100);
  expect(position()).toEqual([1, 2]);
  expect(find.pending).toBe(false);
});

it("keeps stepping among loaded matches after a history load fails", async () => {
  found(50, "foo", [{ index: 40, count: 1 }]);
  await open(newest, 50);
  await type("foo");
  await act(async () => find.previous());
  // The load ends without a page.
  loading = true;
  await render();
  loading = false;
  await render();
  await wait();
  expect(find.notice?.onRetry).toBeTypeOf("function");
  await act(async () => find.next());
  expect(position()).toEqual([3, 3]);
  expect(find.notice).toBeUndefined();
  // Stepping back again asks for the page again.
  await act(async () => find.previous());
  await act(async () => find.previous());
  expect(load).toHaveBeenCalledTimes(2);
});

it("continues from a match whose page a finished turn unloaded", async () => {
  found(20, "foo", []);
  found(50, "foo", [
    { index: 25, count: 1 },
    { index: 40, count: 1 },
  ]);
  const older = [reply("older", "foo older"), reply("old", "foo old")];
  await open([...older, ...newest], 20);
  await type("foo");
  await act(async () => find.next());
  expect(position()).toEqual([2, 4]);
  // The turn ends: the window snaps back to the newest messages.
  await render({ items: newest, before: 50 });
  await wait();
  expect(position()).toEqual([0, 4]);
  // The next step is made from where the reader was, not from the newest match.
  await act(async () => find.previous());
  expect(load).toHaveBeenCalledTimes(1);
  await page(older, 20);
  expect(position()).toEqual([1, 4]);
});

it("ends a step made while a new query was still being typed", async () => {
  await open(newest, 50);
  await type("foo");
  // The reader types on, and steps before the new query is searched.
  await type("two", false);
  await act(async () => find.previous());
  await act(async () => find.previous());
  expect(load).not.toHaveBeenCalled();
  await wait(120);
  found(50, "foo", [{ index: 40, count: 1 }]);
  found(50, "two", []);
  await render();
  await wait();
  expect(load).not.toHaveBeenCalled();
  expect(position()).toEqual([1, 1]);
  expect(find.pending).toBe(false);
});

it("lets another step replace one still waiting on the older search", async () => {
  await open(newest, 50);
  await type("foo");
  await act(async () => find.previous());
  // Which match is before the first one is not known yet.
  await act(async () => find.previous());
  expect(find.pending).toBe(true);
  // Forward is known, so the reader need not wait.
  await act(async () => find.next());
  expect(find.pending).toBe(false);
  expect(position()).toEqual([2, 2]);
  found(50, "foo", [{ index: 40, count: 1 }]);
  await render();
  await wait();
  expect(load).not.toHaveBeenCalled();
  expect(position()).toEqual([3, 3]);
});

it("starts over from an end when the selected message is gone and nothing is older", async () => {
  await open([reply("gone", "foo gone"), ...newest], null);
  await type("foo");
  expect(position()).toEqual([1, 3]);
  // The message is taken out of the session, as rewinding to before it does.
  await render({ items: newest });
  await wait();
  expect(position()).toEqual([0, 2]);
  await act(async () => find.next());
  expect(load).not.toHaveBeenCalled();
  expect(find.pending).toBe(false);
  expect(position()).toEqual([1, 2]);
});

it("does not load history for a selected reply that is being written again", async () => {
  found(50, "foo", []);
  await open(newest, 50);
  await type("foo");
  await act(async () => find.next());
  expect(position()).toEqual([2, 2]);
  // The reply streams on, so it is not searched until it completes.
  await render({ liveKey: "b" });
  await wait();
  expect(position()).toEqual([0, 1]);
  await act(async () => find.previous());
  expect(load).not.toHaveBeenCalled();
  expect(find.pending).toBe(false);
  expect(position()).toEqual([1, 1]);
});

it("says when the connector cannot search older messages", async () => {
  // An older connector answers the search with nothing.
  searches.set(`${anchorOf(50)}|foo`, null);
  await open(newest, 50);
  await type("foo");
  expect(find.notice).toEqual({ title: "agents.find.olderNotSearched" });
  expect(find.counting).toBe(false);
  expect(position()).toEqual([1, 2]);
});
