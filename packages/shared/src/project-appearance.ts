import { PROJECT_ICON_PATHS } from "./project-icons";
import { foldText, textHasWord, textMatchWords } from "./text-match";

export { PROJECT_ICON_PATHS };

/**
 * A symbol a project can wear. Both clients draw it from the same path in
 * `PROJECT_ICON_PATHS`. Saved projects keep their id, so an id is never
 * renamed or removed.
 */
export type ProjectIconId = keyof typeof PROJECT_ICON_PATHS;

export const PROJECT_ICON_IDS = Object.keys(PROJECT_ICON_PATHS) as ProjectIconId[];

/**
 * The colors a project can wear, in rainbow order, each bright enough to tint
 * a tile in light and dark. Saved projects keep their id, so an id is never
 * renamed or removed.
 */
export const PROJECT_COLORS = [
  { id: "red", swatch: "#e5484d" },
  { id: "orange", swatch: "#f07a2f" },
  { id: "amber", swatch: "#e9a21b" },
  { id: "yellow", swatch: "#d9c01e" },
  { id: "olive", swatch: "#8fa83a" },
  { id: "green", swatch: "#3fb067" },
  { id: "mint", swatch: "#22b598" },
  { id: "teal", swatch: "#14a3a3" },
  { id: "cyan", swatch: "#1fb0d4" },
  { id: "sky", swatch: "#3b9ee8" },
  { id: "blue", swatch: "#4f74e8" },
  { id: "indigo", swatch: "#6b63e6" },
  { id: "violet", swatch: "#8b5cf0" },
  { id: "purple", swatch: "#b05ae0" },
  { id: "pink", swatch: "#e055b5" },
  { id: "rose", swatch: "#e5527a" },
  { id: "brown", swatch: "#a87850" },
  { id: "neutral", swatch: "#7d8794" },
] as const;

export type ProjectColorId = (typeof PROJECT_COLORS)[number]["id"];

export const PROJECT_COLOR_IDS: readonly ProjectColorId[] = PROJECT_COLORS.map(
  (color) => color.id,
);

/** A project color as a `#rrggbb` hex string. */
export function projectColorSwatch(color: ProjectColorId): string {
  return PROJECT_COLORS.find((entry) => entry.id === color)!.swatch;
}

/** The symbol of a project that has none of its own. */
export const DEFAULT_PROJECT_ICON: ProjectIconId = "folder";

/** The color of a project that has none of its own. */
export const DEFAULT_PROJECT_COLOR: ProjectColorId = "neutral";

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
  // A flag spelled with tag characters, such as Scotland's.
  "|\\u{1F3F4}[\\u{E0020}-\\u{E007E}]+\\u{E007F}" +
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

/**
 * What a project is drawn with: its own choices, or a gray folder until it has
 * them.
 */
export function resolveProjectAppearance(project: {
  icon?: string | null;
  color?: string | null;
}): { icon: string; color: ProjectColorId } {
  return {
    icon: isProjectIcon(project.icon) ? project.icon : DEFAULT_PROJECT_ICON,
    color: isProjectColorId(project.color)
      ? project.color
      : DEFAULT_PROJECT_COLOR,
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
