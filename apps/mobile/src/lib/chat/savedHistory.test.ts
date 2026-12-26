import type { UIMessage } from "ai";
import { expect, it } from "vitest";
import { sameHistory, savedHistoryStep } from "./savedHistory";

const message = (id: string, text: string): UIMessage => ({
  id,
  role: "assistant",
  parts: [{ type: "text", text }],
});

it.each([
  // The device's copy is on screen and the server is still being read.
  [{ idle: true, reading: true, readAt: 100, openedAt: 100 }, "wait"],
  // The server answered and the screen was left alone.
  [{ idle: true, reading: false, readAt: 250, openedAt: 100 }, "take"],
  // The read failed: there is nothing newer than what the chat opened from.
  [{ idle: true, reading: false, readAt: 100, openedAt: 100 }, "keep"],
  // A message went out before the server answered. Its reply is being
  // written into the list on screen, which must not be replaced under it.
  [{ idle: false, reading: true, readAt: 100, openedAt: 100 }, "keep"],
  [{ idle: false, reading: false, readAt: 250, openedAt: 100 }, "keep"],
] as const)("decides what to do with the server's history: %o is %s", (state, step) => {
  expect(savedHistoryStep(state)).toBe(step);
});

it("tells an unchanged history from one with a new or rewritten message", () => {
  const shown = [message("a", "one"), message("b", "two")];
  expect(sameHistory(shown, [message("a", "one"), message("b", "two")])).toBe(true);
  expect(sameHistory(shown, [...shown, message("c", "three")])).toBe(false);
  expect(sameHistory(shown, [message("a", "one"), message("b", "two, edited")])).toBe(false);
  expect(sameHistory(shown, [message("a", "one"), message("x", "two")])).toBe(false);
  expect(
    sameHistory(shown, [message("a", "one"), { ...message("b", "two"), metadata: { model: "m" } }]),
  ).toBe(false);
});
