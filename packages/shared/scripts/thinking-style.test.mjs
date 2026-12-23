import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEFAULT_THINKING_STYLE,
  SETTLED_THINKING_STAR,
  THINKING_STARS,
  THINKING_VERBS,
  THINKING_VERB_MS,
  blobFrame,
  decodeDuration,
  decodeText,
  parseThinkingStyle,
  thinkingStarAt,
  thinkingVerbAt,
} from "../src/thinking-style.ts";

const read = (runs) => runs.map((run) => run.text).join("");
const scrambled = (runs) => runs.filter((run) => run.scrambled).map((run) => run.text).join("");

test("an unknown or missing style falls back to the plain one", () => {
  assert.equal(DEFAULT_THINKING_STYLE, "plain");
  assert.equal(parseThinkingStyle("blob"), "blob");
  assert.equal(parseThinkingStyle("sparkle"), "plain");
  assert.equal(parseThinkingStyle(null), "plain");
});

test("verbs take turns and two neighbours never repeat", () => {
  assert.equal(thinkingVerbAt(0), THINKING_VERBS[0]);
  assert.equal(thinkingVerbAt(THINKING_VERB_MS - 1), THINKING_VERBS[0]);
  assert.equal(thinkingVerbAt(THINKING_VERB_MS), THINKING_VERBS[1]);
  for (let step = 0; step < THINKING_VERBS.length * 2; step++) {
    assert.notEqual(
      thinkingVerbAt(step * THINKING_VERB_MS, 5),
      thinkingVerbAt((step + 1) * THINKING_VERB_MS, 5),
    );
  }
});

test("the seed picks where the verbs start, also for large or negative seeds", () => {
  assert.equal(thinkingVerbAt(0, 2), THINKING_VERBS[2]);
  assert.equal(thinkingVerbAt(0, THINKING_VERBS.length + 3), THINKING_VERBS[3]);
  assert.equal(thinkingVerbAt(0, -1), THINKING_VERBS[THINKING_VERBS.length - 1]);
});

test("the star grows to its last frame and shrinks back", () => {
  const frames = Array.from({ length: 12 }, (_, i) => thinkingStarAt(i * 125));
  assert.deepEqual(frames.slice(0, 6), [...THINKING_STARS]);
  assert.deepEqual(frames.slice(6, 10), [...THINKING_STARS].reverse().slice(1, 5));
  assert.equal(frames[10], THINKING_STARS[0]);
  assert.ok(THINKING_STARS.includes(SETTLED_THINKING_STAR));
});

test("a decoded label starts scrambled and locks from the left", () => {
  const label = "Searching the web";
  const start = decodeText(label, 0);
  assert.equal(read(start).length, label.length);
  assert.equal(read(start).split(" ").length, 3, "spaces stay in place");
  assert.notEqual(read(start), label);

  const halfway = decodeText(label, decodeDuration(label) / 2);
  assert.equal(halfway[0].scrambled, false);
  assert.ok(label.startsWith(halfway[0].text));
  assert.ok(scrambled(halfway).length > 0);

  assert.deepEqual(decodeText(label, decodeDuration(label) + 200), [
    { text: label, scrambled: false },
  ]);
});

test("a long label still locks within a second", () => {
  const label = "Reading example.com/a/very/long/path/that/goes/on/and/on";
  assert.ok(decodeDuration(label) <= 900);
  assert.equal(read(decodeText(label, 950)), label);
});

test("scrambled characters change over time but repeat for the same moment", () => {
  assert.deepEqual(decodeText("Thinking", 10), decodeText("Thinking", 10));
  assert.notDeepEqual(decodeText("Thinking", 0), decodeText("Thinking", 90));
});

test("after locking one character flickers now and then, unless the run settled", () => {
  const label = "Thinking";
  const glitches = [];
  for (let ms = 1000; ms < 1000 + 850 * 6; ms += 20) {
    const runs = decodeText(label, ms);
    if (scrambled(runs)) glitches.push(scrambled(runs));
  }
  assert.ok(glitches.length > 0, "flickers while the run is live");
  assert.ok(glitches.every((text) => text.length === 1), "one character at a time");
  for (let ms = 1000; ms < 1000 + 850 * 6; ms += 20) {
    assert.equal(read(decodeText(label, ms, { settled: true })), label);
  }
});

test("decoding keeps characters outside Latin whole", () => {
  assert.equal(read(decodeText("思考中", 2000, { settled: true })), "思考中");
  assert.equal(Array.from(read(decodeText("思考中", 0))).length, 3);
});

test("the blob is a closed path that changes shape and moves faster for tools", () => {
  const a = blobFrame(0);
  const b = blobFrame(0.5);
  assert.match(a.path, /^M[-\d.,]+C.*Z$/);
  assert.notEqual(a.path, b.path);
  const coordinates = a.path.match(/-?\d+\.\d+/g).map(Number);
  assert.ok(coordinates.every((value) => Math.abs(value) < 12), "stays inside its box");
  assert.ok(blobFrame(2, "tool").rotate > blobFrame(2, "think").rotate);
  assert.ok(Math.abs(blobFrame(1).scale - 1) <= 0.07);
});
