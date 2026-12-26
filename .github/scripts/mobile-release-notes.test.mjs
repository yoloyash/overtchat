import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { main, readReleaseNotes, RELEASE_NOTES_LIMIT } from "./mobile-release-notes.mjs";

describe("mobile release notes", () => {
  let root;
  const notes = (version, text) =>
    writeFileSync(path.join(root, "apps/mobile/store/release-notes", `${version}.txt`), text);

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), "release-notes-"));
    mkdirSync(path.join(root, "apps/mobile/store/release-notes"), { recursive: true });
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it("names the file to add when a version has no notes", () => {
    assert.throws(
      () => readReleaseNotes("1.33.0", root),
      /Missing release notes for mobile 1\.33\.0\. Add apps\/mobile\/store\/release-notes\/1\.33\.0\.txt/,
    );
  });

  it("trims the text and normalizes Windows line endings", () => {
    notes("1.33.0", "\r\nShare photos into a chat.\r\nPin projects.\r\n\r\n");
    assert.equal(readReleaseNotes("1.33.0", root), "Share photos into a chat.\nPin projects.");
  });

  it("rejects an empty file", () => {
    notes("1.33.0", " \n\n");
    assert.throws(() => readReleaseNotes("1.33.0", root), /is empty/);
  });

  it("counts characters, not bytes, against Play's limit", () => {
    notes("1.33.0", "é".repeat(RELEASE_NOTES_LIMIT));
    assert.equal([...readReleaseNotes("1.33.0", root)].length, RELEASE_NOTES_LIMIT);
    notes("1.33.0", "é".repeat(RELEASE_NOTES_LIMIT + 1));
    assert.throws(() => readReleaseNotes("1.33.0", root), /has 501 characters; Google Play accepts at most 500/);
  });

  it("reads the version from app.json relative to the repository root", () => {
    const appJson = path.join(root, "apps/mobile/app.json");
    writeFileSync(appJson, JSON.stringify({ expo: { version: "1.33.0" } }));
    notes("1.33.0", "Share photos into a chat.");
    const lines = [];
    assert.equal(main([appJson], (line) => lines.push(line)), "Share photos into a chat.");
    assert.match(lines[0], /Release notes for mobile 1\.33\.0 \(25\/500 characters\)/);
    assert.throws(() => main([]), /Usage/);
  });
});
