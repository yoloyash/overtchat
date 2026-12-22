import assert from "node:assert/strict";
import { test } from "node:test";
import { LOCALE_RESOURCES } from "../src/i18n/i18n.ts";
import {
  autoProjectColor,
  isProjectColorId,
  isProjectIconId,
  PROJECT_ICON_IDS,
  resolveProjectAppearance,
  searchProjectIcons,
  suggestProjectIcons,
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
  assert.ok(!isProjectIconId(null));
  assert.ok(isProjectColorId("blue"));
  assert.ok(!isProjectColorId("#4081d2"));
});

test("a project without choices gets the folder and a color that never changes", () => {
  const color = autoProjectColor("project-1");
  assert.equal(autoProjectColor("project-1"), color);
  assert.notEqual(color, "neutral");
  assert.deepEqual(resolveProjectAppearance({ id: "project-1" }), {
    icon: "folder",
    color,
  });
  assert.deepEqual(
    resolveProjectAppearance({ id: "project-1", icon: "server", color: "rose" }),
    { icon: "server", color: "rose" },
  );
  // A value a newer client saved and this one does not know falls back.
  assert.equal(resolveProjectAppearance({ id: "p", icon: "unicorn" }).icon, "folder");
});

test("search finds icons by name and terms in the reader's language", () => {
  assert.deepEqual(searchProjectIcons("", en).length, PROJECT_ICON_IDS.length);
  assert.ok(searchProjectIcons("reise", de).includes("travel"));
  assert.ok(searchProjectIcons("Küche", de).includes("food"));
  assert.ok(searchProjectIcons("kuche", de).includes("food"));
  assert.deepEqual(searchProjectIcons("xyzzy", de), []);
  assert.ok(searchProjectIcons("rocket", de).includes("rocket"));
});

test("suggestions follow the project's name", () => {
  assert.equal(suggestProjectIcons("Homeserver", de)[0], "server");
  assert.ok(suggestProjectIcons("Homeserver", de).includes("home"));
  assert.equal(suggestProjectIcons("Urlaub Japan", de)[0], "travel");
  assert.equal(suggestProjectIcons("Gym workouts", en)[0], "fitness");
  assert.equal(suggestProjectIcons("日本旅行", termsIn("ja"))[0], "travel");
  assert.deepEqual(suggestProjectIcons("", en), []);
  assert.deepEqual(suggestProjectIcons("Qwrtz", en), []);
  assert.ok(suggestProjectIcons("Haushalt Steuern Konto", de).length <= 4);
});
