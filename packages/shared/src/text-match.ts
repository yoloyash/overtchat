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

/** Text prepared for looking words up in it, with nothing kept to mark them by. */
export type FoldedText = { readonly folded: string };

/** Text prepared for matching and for marking what matched. */
export type MatchText = FoldedText & {
  readonly source: string;
  /** Where each folded character came from; null when the two line up. */
  readonly starts: readonly number[] | null;
  readonly ends: readonly number[] | null;
};

// Plain text needs no folding beyond lower case, and its offsets line up. A
// caret and a backtick are accents standing alone, and fold away like one on
// a letter.
const PLAIN = "\\t\\n\\r -\\]_a-~";
const BEYOND_PLAIN = new RegExp(`[^${PLAIN}]`);
// Runs of plain text, and between them one character at a time, with the
// marks written over it. Marks are put in a set order when they are folded,
// so a character and its marks fold together, as they do in a whole text.
const CHARACTERS = new RegExp(`([${PLAIN}]+)|[^${PLAIN}]\\p{M}*`, "gu");
const COMBINING = /\p{M}/u;
const WORD_CHARACTER = /[\p{L}\p{N}]/u;
const WORDS = /[\p{L}\p{N}]+/gu;
// Written without spaces between words, so a run of it is a sentence, not a word.
const UNSPACED_SCRIPT =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;

function foldWhole(text: string): string {
  return (
    text
      .normalize("NFKD")
      .replace(/\p{Diacritic}/gu, "")
      .toLowerCase()
      // A final sigma is the same letter as any other.
      .replace(/ς/g, "σ")
  );
}

// A text uses few distinct characters, so each, with its marks, is folded once.
const FOLDED_CHARACTERS_LIMIT = 20_000;
const foldedCharacters = new Map<string, string>();

function foldCharacter(character: string): string {
  let folded = foldedCharacters.get(character);
  if (folded === undefined) {
    folded = foldWhole(character);
    if (foldedCharacters.size >= FOLDED_CHARACTERS_LIMIT) foldedCharacters.clear();
    foldedCharacters.set(character, folded);
  }
  return folded;
}

/** Lower case without accents, for both the query and the text it searches. */
function fold(text: string): string {
  return BEYOND_PLAIN.test(text) ? foldWhole(text) : text.toLowerCase();
}

/** A text prepared for `textHasWord`, cheaper to make and to keep than `matchText`. */
export function foldText(source: string): FoldedText {
  return { folded: fold(source) };
}

export function matchText(source: string): MatchText {
  if (!BEYOND_PLAIN.test(source)) {
    return { source, folded: source.toLowerCase(), starts: null, ends: null };
  }
  let folded = "";
  const starts: number[] = [];
  const ends: number[] = [];
  let offset = 0;
  for (const match of source.matchAll(CHARACTERS)) {
    const end = offset + match[0].length;
    if (match[1] !== undefined) {
      // Most text is plain even where some of it is not.
      folded += match[1].toLowerCase();
      for (let index = offset; index < end; index += 1) {
        starts.push(index);
        ends.push(index + 1);
      }
    } else {
      const piece = foldCharacter(match[0]);
      for (let index = 0; index < piece.length; index += 1) {
        starts.push(offset);
        ends.push(end);
      }
      // Marks that fold to nothing belong to the letter before them.
      if (!piece && ends.length && COMBINING.test(match[0])) {
        ends[ends.length - 1] = end;
      }
      folded += piece;
    }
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
function typoBudget(word: string): { edits: number; swapOnly: boolean } | null {
  // A misspelling is told apart from another word by the word's length, which
  // a script without spaces does not give.
  if (word.length <= 3 || UNSPACED_SCRIPT.test(word)) return null;
  if (word.length === 4) return { edits: 1, swapOnly: true };
  return { edits: word.length <= 7 ? 1 : 2, swapOnly: false };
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
  const budget = typoBudget(word);
  if (!budget) return null;
  for (const match of text.matchAll(WORDS)) {
    const candidate = match[0];
    const lengths = new Set([
      candidate.length,
      Math.min(candidate.length, word.length),
      Math.min(candidate.length, word.length + budget.edits),
    ]);
    const close = [...lengths].some((length) => {
      const part = candidate.slice(0, length);
      return budget.swapOnly
        ? isNeighbourSwap(word, part)
        : isWithinEdits(word, part, budget.edits);
    });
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
  text: string | FoldedText,
  options: TextMatchOptions = {},
): boolean {
  const folded = typeof text === "string" ? fold(text) : text.folded;
  return findWord(word, folded, options) !== null;
}

/**
 * Where one word of a query (see `textMatchWords`) is found in the text, or
 * null when it is not there.
 */
export function textWordRanges(
  word: string,
  text: string | MatchText,
  options: TextMatchOptions = {},
): TextMatchRange[] | null {
  const { folded, starts, ends } = prepared(text);
  const found = findWord(word, folded, options);
  if (!found || !starts || !ends) return found;
  return found.map(({ start, end }) => ({ start: starts[start], end: ends[end - 1] }));
}

/** The ranges in reading order, with those that touch or overlap joined. */
export function mergeTextMatchRanges(
  found: readonly TextMatchRange[],
): TextMatchRange[] {
  const ranges: TextMatchRange[] = [];
  for (const range of [...found].sort((left, right) => left.start - right.start)) {
    const last = ranges.at(-1);
    if (last && range.start <= last.end) last.end = Math.max(last.end, range.end);
    else ranges.push({ ...range });
  }
  return ranges;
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
  const field = prepared(text);
  return mergeTextMatchRanges(
    textMatchWords(query).flatMap(
      (word) => textWordRanges(word, field, options) ?? [],
    ),
  );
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
