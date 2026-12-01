import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

await vi.hoisted(async () => {
  const { parseHTML } = await import("linkedom");
  const { window } = parseHTML("<html><body></body></html>");
  vi.stubGlobal("window", window);
  vi.stubGlobal("document", window.document);
  vi.stubGlobal("Element", window.Element);
  vi.stubGlobal("HTMLElement", window.HTMLElement);
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
});

// What the palette is handed: its rows, and whether Enter must wait.
type Handed = {
  rows: Array<{ kind: string; id: string }>;
  pending: boolean;
  onQueryChange: (query: string) => void;
  children: ReactNode;
};
const handed = vi.hoisted(() => ({ props: null as Handed | null }));
vi.mock("@/components/Palette", () => ({
  Palette: (props: Handed) => {
    handed.props = props;
    return createElement("div", null, props.children);
  },
}));
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => () => {} }));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("@/lib/queries/chats", () => ({ useChats: () => ({ data: [] }) }));
vi.mock("@/lib/api-url", () => ({ apiUrl: (path: string) => path }));

const { QueryClient, QueryClientProvider, onlineManager } = await import(
  "@tanstack/react-query"
);
const { SearchChatsPalette } = await import("@/components/SearchChatsPalette");

const SEARCHING = "common.states.searching";
const FAILED = "common.errors.requestFailed";
const NO_MATCHES = "sidebar.searchPalette.noMatches";

let root: Root;
let container: HTMLElement;
// The server's answer per query; a query with none stays in flight.
const answers = new Map<string, "fail" | string[]>();

beforeEach(async () => {
  vi.useFakeTimers();
  answers.clear();
  vi.stubGlobal("fetch", (url: string) => {
    const answer = answers.get(decodeURIComponent(url.split("q=")[1]));
    if (!answer) return new Promise(() => {});
    if (answer === "fail") return Promise.resolve({ ok: false, status: 500 });
    const hits = answer.map((chatId) => ({
      chatId,
      messageId: null,
      title: chatId,
      snippet: null,
    }));
    return Promise.resolve({ ok: true, json: async () => ({ hits }) });
  });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  container = document.createElement("div") as unknown as HTMLElement;
  root = createRoot(container);
  await act(async () =>
    root.render(
      createElement(
        QueryClientProvider,
        { client },
        createElement(SearchChatsPalette, { open: true, onOpenChange: () => {} }),
      ),
    ),
  );
});
afterEach(async () => {
  await act(async () => root.unmount());
  onlineManager.setOnline(true);
  vi.useRealTimers();
});

async function wait(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}
/** Types a query and lets its search start, and end if it has an answer. */
async function type(query: string) {
  await act(async () => handed.props!.onQueryChange(query));
  await wait(200);
  await wait(20);
}
const shown = () => ({
  hits: handed
    .props!.rows.filter((row) => row.kind === "item")
    .map((row) => row.id),
  pending: handed.props!.pending,
  says: container.textContent,
});

it("says it is searching, then lists the hits or says there are none", async () => {
  await type("ab");
  expect(shown()).toEqual({ hits: [], pending: true, says: SEARCHING });
  answers.set("abc", ["one"]);
  await type("abc");
  expect(shown()).toMatchObject({ pending: false, says: "" });
  expect(shown().hits).toHaveLength(1);
  answers.set("abcd", []);
  await type("abcd");
  expect(shown()).toEqual({ hits: [], pending: false, says: NO_MATCHES });
});

it("keeps the last hits in view, unselectable, while the next search runs", async () => {
  answers.set("ab", ["one"]);
  await type("ab");
  await type("abc");
  expect(shown()).toMatchObject({ pending: true, says: "" });
  expect(shown().hits).toHaveLength(1);
});

it("says a failed search failed, without the last search's hits", async () => {
  answers.set("ab", ["one"]);
  await type("ab");
  answers.set("abc", "fail");
  await type("abc");
  expect(shown()).toEqual({ hits: [], pending: false, says: FAILED });
});

it("says so when there is no connection to search over", async () => {
  onlineManager.setOnline(false);
  await type("ab");
  expect(shown()).toEqual({ hits: [], pending: false, says: FAILED });
  // The search runs once the connection is back.
  answers.set("ab", ["one"]);
  await act(async () => onlineManager.setOnline(true));
  await wait(20);
  expect(shown()).toMatchObject({ pending: false, says: "" });
  expect(shown().hits).toHaveLength(1);
});

it("lists the hits it already has when searching again fails", async () => {
  answers.set("foo", ["one"]);
  await type("foo");
  await type("fooz");
  await wait(6_000);
  answers.set("foo", "fail");
  await type("foo");
  expect(shown()).toMatchObject({ pending: false, says: "" });
  expect(shown().hits).toHaveLength(1);
});
