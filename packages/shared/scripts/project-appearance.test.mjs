import assert from "node:assert/strict";
import { test } from "node:test";
import { LOCALE_RESOURCES } from "../src/i18n/i18n.ts";
import {
  isProjectEmoji,
  isProjectIcon,
  lastProjectEmoji,
  PROJECT_EMOJI_CHOICES,
  PROJECT_ICON_PATHS,
  projectGlyph,
  isProjectColorId,
  isProjectIconId,
  PROJECT_COLOR_IDS,
  PROJECT_COLORS,
  PROJECT_ICON_IDS,
  projectColorSwatch,
  resolveProjectAppearance,
  searchProjectIcons,
} from "../src/project-appearance.ts";

const termsIn = (locale) => (id) => LOCALE_RESOURCES[locale].projects.appearance.icons[id];
const en = termsIn("en");
const de = termsIn("de");

test("every icon has a name and search terms in every language", () => {
  for (const [locale, resources] of Object.entries(LOCALE_RESOURCES)) {
    assert.deepEqual(
      Object.keys(resources.projects.appearance.icons).sort(),
      [...PROJECT_ICON_IDS].sort(),
      locale,
    );
  }
});

test("only known icons and colors are accepted", () => {
  assert.ok(isProjectIconId("server"));
  assert.ok(!isProjectIconId("server-outline"));
  assert.ok(!isProjectIconId("toString"));
  assert.ok(!isProjectIconId(null));
  assert.ok(isProjectColorId("blue"));
  assert.ok(!isProjectColorId("#4081d2"));
});

test("every color has a swatch and a name", () => {
  assert.equal(new Set(PROJECT_COLOR_IDS).size, PROJECT_COLORS.length);
  for (const id of PROJECT_COLOR_IDS) assert.match(projectColorSwatch(id), /^#[0-9a-f]{6}$/);
  for (const [locale, resources] of Object.entries(LOCALE_RESOURCES)) {
    assert.deepEqual(
      Object.keys(resources.projects.appearance.colors).sort(),
      [...PROJECT_COLOR_IDS].sort(),
      locale,
    );
  }
});

test("a project without choices is a gray folder", () => {
  assert.deepEqual(resolveProjectAppearance({}), { icon: "folder", color: "neutral" });
  assert.deepEqual(resolveProjectAppearance({ icon: null, color: null }), {
    icon: "folder",
    color: "neutral",
  });
  // Each choice stands on its own.
  assert.deepEqual(resolveProjectAppearance({ color: "rose" }), {
    icon: "folder",
    color: "rose",
  });
  assert.deepEqual(resolveProjectAppearance({ icon: "server", color: "rose" }), {
    icon: "server",
    color: "rose",
  });
  // A value a newer client saved and this one does not know falls back.
  assert.deepEqual(resolveProjectAppearance({ icon: "unicorn", color: "#fff" }), {
    icon: "folder",
    color: "neutral",
  });
  assert.deepEqual(projectGlyph("unicorn"), { kind: "symbol", id: "folder" });
  assert.deepEqual(projectGlyph("piggy"), { kind: "symbol", id: "piggy" });
  assert.deepEqual(projectGlyph("🐷"), { kind: "emoji", emoji: "🐷" });
});

test("search finds icons by name and terms in the reader's language", () => {
  assert.deepEqual(searchProjectIcons("", en).length, PROJECT_ICON_IDS.length);
  assert.ok(searchProjectIcons("reise", de).includes("travel"));
  assert.ok(searchProjectIcons("Küche", de).includes("cooking"));
  assert.ok(searchProjectIcons("kuche", de).includes("cooking"));
  assert.ok(searchProjectIcons("Sparschwein", de).includes("piggy"));
  assert.ok(searchProjectIcons("Kinder", de).includes("kids"));
  assert.deepEqual(searchProjectIcons("xyzzy", de), []);
  assert.ok(searchProjectIcons("rocket", de).includes("rocket"));
  assert.ok(searchProjectIcons("piggy", de).includes("piggy"));
});

test("every symbol has a path, and the offered emoji are one emoji each", () => {
  for (const id of PROJECT_ICON_IDS) assert.match(PROJECT_ICON_PATHS[id], /^M/);
  for (const emoji of PROJECT_EMOJI_CHOICES) assert.ok(isProjectEmoji(emoji), emoji);
});

test("a project's icon is a symbol or exactly one emoji", () => {
  for (const emoji of ["🐷", "👨‍👩‍👧", "👍🏽", "🇩🇪", "🏴󠁧󠁢󠁳󠁣󠁴󠁿", "1️⃣", "❤️", "🏋️‍♀️"]) {
    assert.ok(isProjectEmoji(emoji), emoji);
    assert.ok(isProjectIcon(emoji), emoji);
  }
  for (const value of ["", "a", "🐷🐶", "🐷 ", "<b>", "Familie", 7, null]) {
    assert.ok(!isProjectEmoji(value), String(value));
  }
  assert.ok(isProjectIcon("family"));
  assert.ok(!isProjectIcon("unicorn"));
});

test("typing takes the last emoji written", () => {
  assert.equal(lastProjectEmoji("🐷"), "🐷");
  assert.equal(lastProjectEmoji("🐷👨‍👩‍👧"), "👨‍👩‍👧");
  assert.equal(lastProjectEmoji("Haus 🏠!"), "🏠");
  assert.equal(lastProjectEmoji("Flagge 🏴󠁧󠁢󠁳󠁣󠁴󠁿"), "🏴󠁧󠁢󠁳󠁣󠁴󠁿");
  assert.equal(lastProjectEmoji("kein Emoji"), null);
});
