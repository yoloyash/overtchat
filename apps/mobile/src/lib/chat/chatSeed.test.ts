import { expect, it } from "vitest";
import { nextChatSeed } from "./chatSeed";

const copy = { messages: ["saved"] };
const answer = { messages: ["saved", "newer"] };

it("seeds from the server's chat once and ignores later reads", () => {
  expect(nextChatSeed(undefined, undefined, false)).toBeUndefined();
  const seeded = nextChatSeed(undefined, answer, false);
  expect(seeded).toEqual({ from: answer, copy: false, round: 0 });
  // The messages are read again after a reply: the screen has its own by then.
  expect(nextChatSeed(seeded, { messages: ["later"] }, false)).toBe(seeded);
});

it("keeps the copy while the server has not answered", () => {
  const seeded = nextChatSeed(undefined, copy, true);
  expect(seeded).toEqual({ from: copy, copy: true, round: 0 });
  expect(nextChatSeed(seeded, copy, true)).toBe(seeded);
});

it("stays as seeded when the server answers with the same chat", () => {
  const seeded = nextChatSeed(undefined, copy, true);
  expect(nextChatSeed(seeded, copy, false)).toEqual({ from: copy, copy: false, round: 0 });
});

it("takes the server's answer once when it differs from the copy", () => {
  const seeded = nextChatSeed(undefined, copy, true);
  const taken = nextChatSeed(seeded, answer, false);
  expect(taken).toEqual({ from: answer, copy: false, round: 1 });
  expect(nextChatSeed(taken, { messages: ["later"] }, false)).toBe(taken);
});
