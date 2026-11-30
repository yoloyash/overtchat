/**
 * Text matching for search boxes that narrow a list as you type. Every word of
 * the query must be found. A word is found as written, or, where the caller
 * allows it, as letters in order inside one word or as a misspelled word.
 * Case and accents never matter.
 */

/** A span of the searched text, in its own UTF-16 offsets. */
export type TextMatchRange = { start: number; end: number };

export type TextMatchOptions = {
  /**
   * Also find a word's letters in order inside one whitespace-delimited word,
   * so "relnot" finds "release-notes". For names; prose holds too many words
   * for this to mean anything.
   */
  subsequence?: boolean;
  /** Also find a misspelled word. Shorter words are forgiven less. */
  typos?: boolean;
};

/** Text prepared for matching, so several words can be looked up in it. */
export type MatchText = {
  readonly source: string;
  readonly folded: string;
  /** Where each folded character came from; null when the two line up. */
  readonly starts: readonly number[] | null;
  readonly ends: readonly number[] | null;
};

// Plain text needs no folding beyond lower case, and its offsets line up.
const BEYOND_ASCII = /[^\t\n\r -~]/;
const WORD_CHARACTER = /[\p{L}\p{N}]/u;
const WORDS = /[\p{L}\p{N}]+/gu;

function foldCharacter(character: string): string {
  return character
    .normalize("NFKD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

/** Lower case without accents, for both the query and the text it searches. */
function fold(text: string): string {
  if (!BEYOND_ASCII.test(text)) return text.toLowerCase();
  let folded = "";
  for (const character of text) folded += foldCharacter(character);
  return folded;
}

export function matchText(source: string): MatchText {
  if (!BEYOND_ASCII.test(source)) {
    return { source, folded: source.toLowerCase(), starts: null, ends: null };
  }
  let folded = "";
  const starts: number[] = [];
  const ends: number[] = [];
  let offset = 0;
  for (const character of source) {
    const piece = foldCharacter(character);
    const end = offset + character.length;
    for (let index = 0; index < piece.length; index += 1) {
      starts.push(offset);
      ends.push(end);
    }
    // A combining mark folds to nothing; it belongs to the letter before it.
    if (!piece && ends.length) ends[ends.length - 1] = end;
    folded += piece;
    offset = end;
  }
  return { source, folded, starts, ends };
}

function prepared(text: string | MatchText): MatchText {
  return typeof text === "string" ? matchText(text) : text;
}

/** The query's words, as they are compared. */
export function textMatchWords(query: string): string[] {
  return fold(query).split(/\s+/).filter(Boolean);
}

function isWordCharacter(character: string | undefined): boolean {
  return character !== undefined && WORD_CHARACTER.test(character);
}

/** The word as written: a whole word if there is one, else a word's start, else anywhere. */
function findSubstring(word: string, text: string): TextMatchRange | null {
  let best: TextMatchRange | null = null;
  let bestRank = 3;
  for (
    let start = text.indexOf(word);
    start !== -1 && bestRank > 0;
    start = text.indexOf(word, start + 1)
  ) {
    const end = start + word.length;
    const startsWord = !isWordCharacter(text[start - 1]);
    const rank = !startsWord ? 2 : isWordCharacter(text[end]) ? 1 : 0;
    if (rank < bestRank) {
      best = { start, end };
      bestRank = rank;
    }
  }
  return best;
}

/** The word's letters in order, all inside one whitespace-delimited word. */
function findSubsequence(word: string, text: string): TextMatchRange[] | null {
  let found: TextMatchRange[] = [];
  let next = 0;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (/\s/.test(character)) {
      found = [];
      next = 0;
      continue;
    }
    if (character !== word[next]) continue;
    const last = found.at(-1);
    if (last?.end === index) last.end = index + 1;
    else found.push({ start: index, end: index + 1 });
    next += 1;
    if (next === word.length) return found;
  }
  return null;
}

/**
 * How many mistakes a word of this length may hold. A four-letter word gets
 * only swapped neighbours: any other single change turns "main" into "mail",
 * "maid" or "rain".
 */
function typoBudget(length: number): { edits: number; swapOnly: boolean } | null {
  if (length <= 3) return null;
  if (length === 4) return { edits: 1, swapOnly: true };
  return { edits: length <= 7 ? 1 : 2, swapOnly: false };
}

/** Whether the two differ by exactly one swap of neighbouring characters. */
function isNeighbourSwap(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let index = 0;
  while (index < left.length && left[index] === right[index]) index += 1;
  return (
    index < left.length - 1 &&
    left[index] === right[index + 1] &&
    left[index + 1] === right[index] &&
    left.slice(index + 2) === right.slice(index + 2)
  );
}

/**
 * Whether `left` becomes `right` within `budget` insertions, deletions,
 * substitutions and neighbour swaps. It stops at the first row that is already
 * over budget, which is what makes it cheap enough for every word of a list.
 */
function isWithinEdits(left: string, right: string, budget: number): boolean {
  if (Math.abs(left.length - right.length) > budget) return false;
  let beforePrevious: number[] = [];
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let row = 1; row <= left.length; row += 1) {
    const current = [row];
    let lowest = row;
    for (let column = 1; column <= right.length; column += 1) {
      let cost = Math.min(
        current[column - 1] + 1,
        previous[column] + 1,
        previous[column - 1] + (left[row - 1] === right[column - 1] ? 0 : 1),
      );
      if (
        row > 1 &&
        column > 1 &&
        left[row - 1] === right[column - 2] &&
        left[row - 2] === right[column - 1]
      ) {
        cost = Math.min(cost, beforePrevious[column - 2] + 1);
      }
      current.push(cost);
      lowest = Math.min(lowest, cost);
    }
    if (lowest > budget) return false;
    beforePrevious = previous;
    previous = current;
  }
  return previous[right.length] <= budget;
}

/**
 * The first word of the text the query word misspells. A word's opening
 * letters count too, so "confug" finds "configuration", whose length alone
 * would otherwise spend the budget.
 */
function findTypo(word: string, text: string): TextMatchRange | null {
  const budget = typoBudget(word.length);
  if (!budget) return null;
  for (const match of text.matchAll(WORDS)) {
    const candidate = match[0];
    const close = [
      candidate,
      candidate.slice(0, word.length),
      candidate.slice(0, word.length + budget.edits),
    ].some((part) =>
      budget.swapOnly
        ? isNeighbourSwap(word, part)
        : isWithinEdits(word, part, budget.edits),
    );
    // The mistyped letters are not in the text to point at, so the mark is the word.
    if (close) return { start: match.index, end: match.index + candidate.length };
  }
  return null;
}

function findWord(
  word: string,
  text: string,
  options: TextMatchOptions,
): TextMatchRange[] | null {
  const written = findSubstring(word, text);
  if (written) return [written];
  const scattered = options.subsequence ? findSubsequence(word, text) : null;
  if (scattered) return scattered;
  const misspelled = options.typos ? findTypo(word, text) : null;
  return misspelled ? [misspelled] : null;
}

/** Whether one word of a query (see `textMatchWords`) is found in the text. */
export function textHasWord(
  word: string,
  text: string | MatchText,
  options: TextMatchOptions = {},
): boolean {
  return findWord(word, prepared(text).folded, options) !== null;
}

/** Whether every word of the query is found in at least one of the texts. */
export function textsMatchQuery(
  query: string,
  texts: readonly (string | MatchText)[],
  options: TextMatchOptions = {},
): boolean {
  const fields = texts.map(prepared);
  return textMatchWords(query).every((word) =>
    fields.some((field) => textHasWord(word, field, options)),
  );
}

/**
 * Where the query's words are found in this text, in order and without
 * overlaps, for marking them. Each word is looked up on its own, so a text
 * holding only some of the words still shows those. Pass the options the list
 * was matched with, or a mark claims a match the list did not make.
 */
export function textMatchRanges(
  query: string,
  text: string | MatchText,
  options: TextMatchOptions = {},
): TextMatchRange[] {
  const { folded, starts, ends } = prepared(text);
  const found = textMatchWords(query)
    .flatMap((word) => findWord(word, folded, options) ?? [])
    .map(({ start, end }) => ({
      start: starts ? starts[start] : start,
      end: ends ? ends[end - 1] : end,
    }))
    .sort((left, right) => left.start - right.start);
  const ranges: TextMatchRange[] = [];
  for (const range of found) {
    const last = ranges.at(-1);
    if (last && range.start <= last.end) last.end = Math.max(last.end, range.end);
    else ranges.push(range);
  }
  return ranges;
}

export type TextMatchSegment = { text: string; marked: boolean };

/** The text cut into marked and unmarked runs, in reading order. */
export function splitTextMatch(
  text: string,
  ranges: readonly TextMatchRange[],
): TextMatchSegment[] {
  const segments: TextMatchSegment[] = [];
  let cursor = 0;
  for (const range of ranges) {
    const start = Math.max(range.start, cursor);
    const end = Math.min(range.end, text.length);
    if (end <= start) continue;
    if (start > cursor) segments.push({ text: text.slice(cursor, start), marked: false });
    segments.push({ text: text.slice(start, end), marked: true });
    cursor = end;
  }
  if (cursor < text.length) segments.push({ text: text.slice(cursor), marked: false });
  return segments;
}
