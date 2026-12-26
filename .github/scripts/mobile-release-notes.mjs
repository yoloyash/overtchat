#!/usr/bin/env node
/* global console, process */

// The "What's new" text for a mobile release lives in the repository, one file
// per public version, so it is reviewed with the version bump and both stores
// receive the same words. Play caps release notes at 500 characters per
// language, which is the tighter of the two stores' limits.

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const RELEASE_NOTES_DIR = "apps/mobile/store/release-notes";
export const RELEASE_NOTES_LIMIT = 500;

export const releaseNotesPath = (version, root = ".") =>
  path.join(root, RELEASE_NOTES_DIR, `${version}.txt`);

/** Read and validate the notes for `version`; throws a message fit for CI. */
export function readReleaseNotes(version, root = ".") {
  const file = releaseNotesPath(version, root);
  if (!existsSync(file)) {
    throw new Error(
      `Missing release notes for mobile ${version}. Add ${path.join(RELEASE_NOTES_DIR, `${version}.txt`)} with the store "What's new" text.`,
    );
  }
  const text = readFileSync(file, "utf8").replace(/\r\n/g, "\n").trim();
  if (!text) {
    throw new Error(`${file} is empty; write the store "What's new" text for mobile ${version}.`);
  }
  const length = [...text].length;
  if (length > RELEASE_NOTES_LIMIT) {
    throw new Error(
      `${file} has ${length} characters; Google Play accepts at most ${RELEASE_NOTES_LIMIT}.`,
    );
  }
  return text;
}

export function main(argv = process.argv.slice(2), log = console.log) {
  const appJsonPath = argv[0];
  if (!appJsonPath) throw new Error("Usage: mobile-release-notes.mjs <app.json>");
  const version = JSON.parse(readFileSync(appJsonPath, "utf8")).expo?.version;
  if (!version) throw new Error(`${appJsonPath} does not declare expo.version.`);
  const root = path.resolve(path.dirname(appJsonPath), "../..");
  const text = readReleaseNotes(version, root);
  log(`Release notes for mobile ${version} (${[...text].length}/${RELEASE_NOTES_LIMIT} characters):\n${text}`);
  return text;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    main();
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exit(1);
  }
}
