import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { I18nextProvider } from "react-i18next";
import { i18n } from "@overtchat/shared/i18n";
import { THINKING_VERBS, type ThinkingStyle } from "@overtchat/shared/thinking-style";
import type { SearchFilesPart } from "@overtchat/shared";
import { ChainOfThought, type ActivityPart } from "@/components/chat/ChainOfThought";
import { THINKING_STYLE_STORAGE_KEY } from "./thinking-style";

let root: Root;
let container: HTMLElement;
let stored: Record<string, string>;

beforeEach(() => {
  vi.useFakeTimers();
  const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
  stored = {};
  Object.assign(window, {
    localStorage: {
      getItem: (key: string) => stored[key] ?? null,
      setItem: (key: string, value: string) => {
        stored[key] = value;
      },
      removeItem: (key: string) => {
        delete stored[key];
      },
    },
    matchMedia: () => ({
      matches: false,
      addEventListener: () => {},
      removeEventListener: () => {},
    }),
    setInterval,
    clearInterval,
  });
  for (const [key, value] of Object.entries({
    window,
    document: window.document,
    navigator: { language: "en-US", languages: ["en-US"] },
    HTMLElement: window.HTMLElement,
    Event: window.Event,
    IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    vi.stubGlobal(key, value);
  }
  container = window.document.getElementById("root") as unknown as HTMLElement;
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const thinking: ActivityPart = { type: "reasoning", text: "Let me see.", state: "streaming" };
const searching: SearchFilesPart = {
  type: "tool-search_files",
  toolCallId: "search",
  state: "input-available",
  input: { query: "zebra protocol" },
};

async function show(style: ThinkingStyle | null, parts: ActivityPart[], active: boolean) {
  if (style) stored[THINKING_STYLE_STORAGE_KEY] = JSON.stringify(style);
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <ChainOfThought parts={parts} active={active} />
      </I18nextProvider>,
    );
  });
}

const advance = (ms: number) =>
  act(async () => {
    vi.advanceTimersByTime(ms);
  });
const verbs = (form: "active" | "settled") =>
  THINKING_VERBS.map((verb) => i18n.t(`chat.activity.verbs.${verb}.${form}`));
/** The status line's words, without the wordplay star in front. */
const status = () =>
  (container.querySelector("button")?.textContent ?? "").replace(/^[·✢✳✶✻✽]/u, "");

it("keeps the plain status line when nothing was chosen or the choice is unknown", async () => {
  await show(null, [thinking], true);
  expect(status()).toBe("Thinking");
  expect(container.querySelector("[data-thinking-blob], [data-thinking-star]")).toBeNull();

  stored[THINKING_STYLE_STORAGE_KEY] = JSON.stringify("sparkle");
  await show(null, [thinking], true);
  expect(status()).toBe("Thinking");
});

it("plays with verbs while thinking and names tools as they are", async () => {
  await show("words", [thinking], true);
  expect(container.querySelector("[data-thinking-star]")).not.toBeNull();
  const first = container.querySelector("[data-thinking-verb]")?.getAttribute("data-thinking-verb");
  expect(THINKING_VERBS).toContain(first);
  expect(verbs("active")).toContain(status());

  await advance(2500);
  expect(container.querySelector("[data-thinking-verb]")?.getAttribute("data-thinking-verb")).not.toBe(
    first,
  );

  await show("words", [thinking, searching], true);
  expect(status()).toBe('Searching files for "zebra protocol"');
  expect(container.querySelector("[data-thinking-verb]")).toBeNull();
});

it("sums up wordplay thinking with a verb in the past and its seconds", async () => {
  await show("words", [thinking], true);
  await advance(3000);
  await show("words", [{ ...thinking, state: "done" }], false);
  expect(verbs("settled").map((verb) => `${verb} for 3s`)).toContain(status());
});

it("draws a blob that keeps changing shape while live", async () => {
  await show("blob", [thinking], true);
  const shape = () => container.querySelector("[data-thinking-blob] path")?.getAttribute("d");
  const before = shape();
  expect(before).toMatch(/^M.*Z$/);
  await advance(500);
  expect(shape()).not.toBe(before);
  expect(status()).toBe("Thinking");

  await show("blob", [{ ...thinking, state: "done" }], false);
  expect(container.querySelector("[data-thinking-blob]")).toBeNull();
});

it("decodes the live label, keeps the real text for screen readers and starts over for a new step", async () => {
  await show("decode", [thinking], true);
  const shown = () => container.querySelector("[data-thinking-decoded]")?.textContent;
  expect(shown()).toHaveLength("Thinking".length);
  expect(shown()).not.toBe("Thinking");
  expect(container.querySelector(".sr-only")?.textContent).toBe("Thinking");
  await advance(1000);
  expect(shown()).toBe("Thinking");

  await show("decode", [thinking, searching], true);
  expect(shown()).not.toBe('Searching files for "zebra protocol"');
  await advance(1000);
  expect(shown()).toBe('Searching files for "zebra protocol"');
});
