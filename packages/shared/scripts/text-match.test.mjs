import assert from "node:assert/strict";
import { test } from "node:test";
import {
  foldText,
  matchText,
  mergeTextMatchRanges,
  splitTextMatch,
  textHasWord,
  textMatchRanges,
  textMatchWords,
  textWordRanges,
} from "../src/text-match.ts";

const NAME = { subsequence: true, typos: true };
const PROSE = { typos: true };

/** The marked parts of a text, as the reader sees them. */
const marked = (query, text, options) =>
  textMatchRanges(query, text, options).map(({ start, end }) => text.slice(start, end));

test("a query is compared word by word, without case or accents", () => {
  assert.deepEqual(textMatchWords("  Fix   RÉGLAGES\tpage "), ["fix", "reglages", "page"]);
  assert.deepEqual(textMatchWords("   "), []);
});

test("a word as written is found anywhere, whatever its case or accents", () => {
  for (const [word, text] of [
    ["pagination", "Add cursor pagination"],
    ["pagin", "Add cursor pagination"],
    ["inatio", "Add cursor pagination"],
    ["reglages", "Document the Réglages page"],
    ["socket", "Retried the SOCKET handshake"],
    ["home-server", "home-server"],
    ["日本", "日本語のテスト"],
  ]) {
    assert.equal(textHasWord(word, text), true, `${word} in ${text}`);
  }
  assert.equal(textHasWord("pagination", "Fix the flaky test"), false);
});

test("the mark sits on a whole word, else a word's start, else the first place", () => {
  assert.deepEqual(marked("test", "latest tests test"), ["test"]);
  assert.deepEqual(textMatchRanges("test", "latest tests test"), [{ start: 13, end: 17 }]);
  assert.deepEqual(textMatchRanges("test", "latest tests"), [{ start: 7, end: 11 }]);
  assert.deepEqual(textMatchRanges("es", "latest tests"), [{ start: 3, end: 5 }]);
});

test("letters in order are found inside one word, only where allowed", () => {
  assert.deepEqual(marked("relnot", "release-notes notes", NAME), ["rel", "not"]);
  assert.deepEqual(marked("ovc", "overtchat", NAME), ["ov", "c"]);
  // The letters may not come from two words.
  assert.equal(textHasWord("labdes", "Label as Design", NAME), false);
  assert.equal(textHasWord("relnot", "release-notes notes", PROSE), false);
  assert.equal(textHasWord("relnot", "release-notes notes"), false);
});

test("how much of a misspelling is forgiven depends on the word's length", () => {
  const typo = (word, text) => textHasWord(word, text, PROSE);
  // Three letters or fewer: nothing.
  assert.equal(typo("fxi", "fix the test"), false);
  // Four letters: swapped neighbours only.
  assert.equal(typo("mian", "the main branch"), true);
  assert.equal(typo("maim", "the main branch"), false);
  // Five to seven letters: one mistake of any kind.
  assert.equal(typo("flakey", "Fix the flaky test"), true);
  assert.equal(typo("sockte", "Retried the socket handshake"), true);
  assert.equal(typo("socet", "Retried the socket handshake"), true);
  assert.equal(typo("sokcte", "Retried the socket handshake"), false);
  // Eight or more: two.
  assert.equal(typo("pagenatoin", "Add cursor pagination"), true);
  assert.equal(typo("handsake", "Retried the socket handshake"), true);
  assert.equal(typo("pegenatoin", "Add cursor pagination"), false);
  // Off unless asked for.
  assert.equal(textHasWord("flakey", "Fix the flaky test"), false);
});

test("a misspelling of a word's opening letters is found, and marks the word", () => {
  assert.deepEqual(marked("confug", "Update the configuration file", PROSE), ["configuration"]);
  assert.deepEqual(marked("flakey", "Fix the flaky test", PROSE), ["flaky"]);
  assert.deepEqual(marked("Reglagse", "Document the Réglages page", PROSE), ["Réglages"]);
});

test("a script written without spaces gets no misspellings", () => {
  // The run is a sentence, so one changed character is another sentence.
  assert.equal(textHasWord("删除用户数据", "删除用户数组的重复项", PROSE), false);
  assert.equal(textHasWord("修复登陆问题", "修复登录问题", PROSE), false);
  assert.equal(textHasWord("登录问题", "请修复登录问题", PROSE), true);
});

test("capitals fold to the letter a query types", () => {
  assert.equal(textHasWord(textMatchWords("οδός")[0], "ΟΔΟΣ"), true);
  assert.equal(textHasWord(textMatchWords("ΟΔΟΣ")[0], "η οδός"), true);
  // Plain letters beside others are folded the same way.
  assert.deepEqual(marked("fix", "Réglages — FIX the page"), ["FIX"]);
});

test("one word's ranges are in the text's own offsets, or null", () => {
  assert.deepEqual(textWordRanges("reglages", "Les Réglages"), [{ start: 4, end: 12 }]);
  assert.deepEqual(textWordRanges("relnot", "release-notes", NAME), [
    { start: 0, end: 3 },
    { start: 8, end: 11 },
  ]);
  assert.equal(textWordRanges("missing", "Les Réglages", NAME), null);
});

test("ranges are merged in reading order", () => {
  assert.deepEqual(
    mergeTextMatchRanges([
      { start: 8, end: 10 },
      { start: 0, end: 3 },
      { start: 3, end: 5 },
      { start: 9, end: 12 },
    ]),
    [
      { start: 0, end: 5 },
      { start: 8, end: 12 },
    ],
  );
});

test("marks follow the text's own characters, in order and without overlaps", () => {
  assert.deepEqual(marked("cursor pagination", "Add cursor pagination"), ["cursor", "pagination"]);
  assert.deepEqual(marked("pagination add", "Add cursor pagination"), ["Add", "pagination"]);
  // Words that overlap or touch share one mark.
  assert.deepEqual(marked("curs sor", "Add cursor pagination"), ["cursor"]);
  // A word the text lacks marks nothing; the others still show.
  assert.deepEqual(marked("cursor missing", "Add cursor pagination"), ["cursor"]);
  assert.deepEqual(marked("", "Add cursor pagination"), []);
  // Accents written as one character, as two, and letters that fold to several.
  assert.deepEqual(marked("reglages", "Les Réglages"), ["Réglages"]);
  assert.deepEqual(marked("reglages", "Les Réglages ici"), ["Réglages"]);
  assert.deepEqual(marked("office", "The oﬃce door"), ["oﬃce"]);
  assert.deepEqual(marked("語", "日本語のテスト"), ["語"]);
});

test("an accent standing alone is no part of a word", () => {
  // As on a letter: a query pasted with its code marks still finds the word.
  assert.equal(textHasWord(textMatchWords("`config`")[0], "Update the config file"), true);
  assert.equal(textHasWord("config", "Update the `config` file"), true);
  assert.deepEqual(marked("config", "Update the `config` file"), ["config"]);
  assert.deepEqual(textMatchWords("conf^ig"), ["config"]);
});

test("a prepared text gives the same answers as the text itself", () => {
  const text = "Document the Réglages page";
  const prepared = matchText(text);
  assert.equal(textHasWord("reglages", prepared), true);
  assert.equal(textHasWord("reglages", foldText(text)), true);
  // Folded whole or a piece at a time, a text reads the same. The last three
  // stack marks out of their set order, which folding the whole text puts right.
  const stacked = ["\u0f67\u0f74\u0f71\u0f83 notes", "o\u0358\u0325 chart", "a\u0655\u0654 b"];
  for (const sample of [
    text,
    "ΟΔΟΣ ὁδός",
    "İstanbul ﬃ ½ Straße",
    "日本語のテスト",
    "e\u0301a\u0308\u0323",
    ...stacked,
  ]) {
    assert.equal(foldText(sample).folded, matchText(sample).folded, sample);
  }
  // So a word that finds such a text can be marked in it.
  for (const sample of stacked) {
    const [word] = sample.split(" ");
    assert.equal(textHasWord(textMatchWords(word)[0], foldText(sample)), true, sample);
    assert.deepEqual(textMatchRanges(word, sample), [{ start: 0, end: word.length }], sample);
  }
  assert.deepEqual(textMatchRanges("reglages page", prepared), textMatchRanges("reglages page", text));
});

test("marked and unmarked runs rebuild the text", () => {
  const text = "Add cursor pagination";
  const segments = splitTextMatch(text, textMatchRanges("cursor", text));
  assert.deepEqual(segments, [
    { text: "Add ", marked: false },
    { text: "cursor", marked: true },
    { text: " pagination", marked: false },
  ]);
  assert.deepEqual(splitTextMatch(text, []), [{ text, marked: false }]);
  // Ranges that overlap or run past the end are cut to fit.
  assert.deepEqual(
    splitTextMatch("abcdef", [
      { start: 0, end: 3 },
      { start: 2, end: 4 },
      { start: 5, end: 99 },
    ]),
    [
      { text: "abc", marked: true },
      { text: "d", marked: true },
      { text: "e", marked: false },
      { text: "f", marked: true },
    ],
  );
});
