import { PROJECT_ICON_PATHS } from "./project-icons";
import { foldText, textHasWord, textMatchWords } from "./text-match";
import { ACCENT_OPTIONS, type AccentId } from "./theme/tokens";

export { PROJECT_ICON_PATHS };

/**
 * A symbol a project can wear. Both clients draw it from the same path in
 * `PROJECT_ICON_PATHS`. Saved projects keep their id, so an id is never
 * renamed or removed.
 */
export type ProjectIconId = keyof typeof PROJECT_ICON_PATHS;

export const PROJECT_ICON_IDS = Object.keys(PROJECT_ICON_PATHS) as ProjectIconId[];

/** A project's color is one of the accent colors, which suit light and dark. */
export type ProjectColorId = AccentId;

export const PROJECT_COLOR_IDS: readonly ProjectColorId[] = ACCENT_OPTIONS.map(
  (option) => option.id,
);

/** The symbol of a project that has none of its own. */
export const DEFAULT_PROJECT_ICON: ProjectIconId = "folder";

/** Emoji offered before the person types their own. */
export const PROJECT_EMOJI_CHOICES = [
  "👨‍👩‍👧", "👶", "🧒", "❤️", "🏠", "🐷", "💰", "🎂",
  "🎁", "🎄", "🐶", "🐱", "🌱", "🌻", "✈️", "🏖️",
  "🚗", "🚲", "⛰️", "🏕️", "🍳", "☕", "🛒", "🍷",
  "💼", "🎓", "📚", "✏️", "💡", "🚀", "🎯", "🏆",
  "🏋️", "⚽", "🧘", "💊", "🎵", "📷", "🎮", "🎨",
  "🔧", "🖥️", "🤖", "🔒", "☁️", "⚡", "🌍", "📅",
] as const;

/**
 * One emoji as a person sees it: a pictograph with its presentation and skin
 * tone, joined ones such as a family, a flag, or a keycap.
 */
const EMOJI_SOURCE =
  "\\p{Regional_Indicator}{2}" +
  "|[#*0-9]\\uFE0F?\\u20E3" +
  "|\\p{Extended_Pictographic}(?:\\uFE0F|\\p{Emoji_Modifier})?" +
  "(?:\\u200D\\p{Extended_Pictographic}(?:\\uFE0F|\\p{Emoji_Modifier})?)*";
const ONE_EMOJI = new RegExp(`^(?:${EMOJI_SOURCE})$`, "u");
const ANY_EMOJI = new RegExp(EMOJI_SOURCE, "gu");

export function isProjectEmoji(value: unknown): value is string {
  return typeof value === "string" && value.length <= 32 && ONE_EMOJI.test(value);
}

/** The last emoji in what was typed or pasted, or null when there is none. */
export function lastProjectEmoji(text: string): string | null {
  const found = text.match(ANY_EMOJI);
  return found ? found[found.length - 1]! : null;
}

export function isProjectIconId(value: unknown): value is ProjectIconId {
  return (
    typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(PROJECT_ICON_PATHS, value)
  );
}

/** What a project's `icon` may hold: a symbol's id or one emoji. */
export function isProjectIcon(value: unknown): value is string {
  return isProjectIconId(value) || isProjectEmoji(value);
}

export function isProjectColorId(value: unknown): value is ProjectColorId {
  return (
    typeof value === "string" &&
    (PROJECT_COLOR_IDS as readonly string[]).includes(value)
  );
}

// Grey says nothing about a project, so it is only ever picked by hand.
const AUTO_COLORS = PROJECT_COLOR_IDS.filter((id) => id !== "neutral");

/**
 * A color that always comes out the same for the same text, for a project
 * without one of its own: its id once it exists, its name while it is being
 * named.
 */
export function autoProjectColor(seed: string): ProjectColorId {
  let hash = 0;
  for (const char of seed) hash = (hash * 31 + char.codePointAt(0)!) >>> 0;
  return AUTO_COLORS[hash % AUTO_COLORS.length]!;
}

/** What a project's tile shows: one of the symbols, or an emoji. */
export type ProjectGlyph =
  | { kind: "symbol"; id: ProjectIconId }
  | { kind: "emoji"; emoji: string };

/** The glyph a saved `icon` stands for; anything unknown draws the folder. */
export function projectGlyph(icon: string | null | undefined): ProjectGlyph {
  if (isProjectIconId(icon)) return { kind: "symbol", id: icon };
  if (isProjectEmoji(icon)) return { kind: "emoji", emoji: icon };
  return { kind: "symbol", id: DEFAULT_PROJECT_ICON };
}

/** What a project is drawn with: its own choices, or the defaults for it. */
export function resolveProjectAppearance(project: {
  id: string;
  icon?: string | null;
  color?: string | null;
}): { icon: string; color: ProjectColorId } {
  return {
    icon: isProjectIcon(project.icon) ? project.icon : DEFAULT_PROJECT_ICON,
    color: isProjectColorId(project.color)
      ? project.color
      : autoProjectColor(project.id),
  };
}

/**
 * The words a symbol is found by, in the reader's language: its name and the
 * comma-separated terms the catalog gives it.
 */
export type ProjectIconTerms = (id: ProjectIconId) => {
  label: string;
  keywords: string;
};

function termsOf(id: ProjectIconId, terms: ProjectIconTerms): string[] {
  const { label, keywords } = terms(id);
  return [label, ...keywords.split(",")]
    .map((term) => foldText(term.trim()).folded)
    .filter(Boolean);
}

/**
 * The symbols a search box finds: every word of the query must match one. The
 * English id counts as a term too, so "piggy" finds the piggy bank.
 */
export function searchProjectIcons(
  query: string,
  terms: ProjectIconTerms,
): ProjectIconId[] {
  const words = textMatchWords(query);
  if (!words.length) return [...PROJECT_ICON_IDS];
  return PROJECT_ICON_IDS.filter((id) => {
    const text = foldText([id, ...termsOf(id, terms)].join(" "));
    return words.every((word) => textHasWord(word, text));
  });
}

const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;

/**
 * Symbols that fit a project's name, best first. A term fits when the name
 * contains it ("Homeserver" holds "server"), or when a word of the name
 * begins it ("Reis" for "Reise").
 */
export function suggestProjectIcons(
  name: string,
  terms: ProjectIconTerms,
  limit = 4,
): ProjectIconId[] {
  const folded = foldText(name).folded;
  const words = textMatchWords(name).filter((word) => word.length >= 4);
  if (!folded.trim()) return [];
  // A longer term says more, so "Homeserver" is a server before it is a home.
  const scored: { id: ProjectIconId; score: number }[] = [];
  for (const id of PROJECT_ICON_IDS) {
    let score = 0;
    for (const term of termsOf(id, terms)) {
      // Han and kana are written without spaces, so a term is looked for
      // inside the name; a single character is too common to mean much.
      const minimum = UNSPACED.test(term) ? 2 : 3;
      if (term.length >= minimum && folded.includes(term)) {
        score = Math.max(score, term.length);
      } else {
        const word = words.find((w) => term.startsWith(w));
        if (word) score = Math.max(score, word.length);
      }
    }
    if (score > 0) scored.push({ id, score });
  }
  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((entry) => entry.id);
}
