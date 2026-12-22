import { foldText, textHasWord, textMatchWords } from "./text-match";
import { ACCENT_OPTIONS, type AccentId } from "./theme/tokens";

/**
 * The symbols a project can wear. Each client maps an id to its own icon set
 * (Ionicons on mobile, Lucide on the web), so the ids name the meaning, not a
 * glyph. Saved projects keep their id, so an id is never renamed or removed.
 */
export const PROJECT_ICON_IDS = [
  "folder",
  "briefcase",
  "home",
  "code",
  "terminal",
  "server",
  "chip",
  "book",
  "school",
  "library",
  "flask",
  "idea",
  "rocket",
  "sparkles",
  "chat",
  "mail",
  "calendar",
  "cart",
  "money",
  "wallet",
  "heart",
  "health",
  "fitness",
  "food",
  "coffee",
  "travel",
  "car",
  "bike",
  "map",
  "nature",
  "pet",
  "music",
  "camera",
  "film",
  "game",
  "palette",
  "brush",
  "tools",
  "build",
  "globe",
  "team",
  "person",
  "document",
  "news",
  "analytics",
  "chart",
  "trophy",
  "gift",
  "security",
  "key",
  "cloud",
  "energy",
  "space",
  "medical",
  "climate",
] as const;

export type ProjectIconId = (typeof PROJECT_ICON_IDS)[number];

/** A project's color is one of the accent colors, which suit light and dark. */
export type ProjectColorId = AccentId;

export const PROJECT_COLOR_IDS: readonly ProjectColorId[] = ACCENT_OPTIONS.map(
  (option) => option.id,
);

/** The symbol of a project that has none of its own. */
export const DEFAULT_PROJECT_ICON: ProjectIconId = "folder";

export function isProjectIconId(value: unknown): value is ProjectIconId {
  return (
    typeof value === "string" &&
    (PROJECT_ICON_IDS as readonly string[]).includes(value)
  );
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

/** What a project is drawn with: its own choices, or the defaults for it. */
export function resolveProjectAppearance(project: {
  id: string;
  icon?: string | null;
  color?: string | null;
}): { icon: ProjectIconId; color: ProjectColorId } {
  return {
    icon: isProjectIconId(project.icon) ? project.icon : DEFAULT_PROJECT_ICON,
    color: isProjectColorId(project.color)
      ? project.color
      : autoProjectColor(project.id),
  };
}

/**
 * The words an icon is found by, in the reader's language: its name and the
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
 * The icons a search box finds: every word of the query must match one. The
 * English id counts as a term too, so "rocket" finds the launch icon.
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
 * Icons that fit a project's name, best first. A term fits when the name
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
