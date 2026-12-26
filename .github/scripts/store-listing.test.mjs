/* global URL */
// Keeps the committed store listing within what App Store Connect and Google
// Play accept, so a listing update never fails at upload time.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const store = new URL("../../apps/mobile/store/", import.meta.url).pathname;
const text = (file) => readFileSync(join(store, "listing", file), "utf8").trim();
const length = (value) => [...value].length;

const limits = {
  "app-store/en-US/name.txt": 30,
  "app-store/en-US/subtitle.txt": 30,
  "app-store/en-US/promotional-text.txt": 170,
  "app-store/en-US/description.txt": 4000,
  "app-store/en-US/keywords.txt": 100,
  "play/en-US/title.txt": 30,
  "play/en-US/short-description.txt": 80,
  "play/en-US/full-description.txt": 4000,
};

test("listing text fits each store's limits", () => {
  for (const [file, limit] of Object.entries(limits)) {
    const value = text(file);
    assert.ok(value.length > 0, `${file} is empty`);
    assert.ok(length(value) <= limit, `${file} is ${length(value)} characters; the limit is ${limit}`);
  }
});

test("App Store keywords are one comma-separated line", () => {
  const keywords = text("app-store/en-US/keywords.txt");
  assert.doesNotMatch(keywords, /\n/);
  assert.doesNotMatch(keywords, /,\s|\s,/, "spaces around commas use up the 100-character limit");
  const words = keywords.split(",");
  assert.equal(new Set(words).size, words.length, "a keyword is repeated");
});

// Width and height from a baseline or progressive JPEG's frame header.
function jpegSize(file) {
  const jpeg = readFileSync(file);
  let offset = 2;
  while (offset < jpeg.length) {
    const marker = jpeg[offset + 1];
    const size = jpeg.readUInt16BE(offset + 2);
    if (marker >= 0xc0 && marker <= 0xc2) {
      return { width: jpeg.readUInt16BE(offset + 7), height: jpeg.readUInt16BE(offset + 5), components: jpeg[offset + 9] };
    }
    offset += 2 + size;
  }
  throw new Error(`${file} has no frame header`);
}

const screenshots = {
  "app-store/iphone-6.9": { width: 1320, height: 2868, min: 1, max: 10 },
  "app-store/ipad-13": { width: 2064, height: 2752, min: 1, max: 10 },
  "play/phone": { width: 1440, height: 2560, min: 2, max: 8 },
  "play/tablet": { width: 2560, height: 1440, min: 1, max: 8 },
};

test("screenshots match each store's size and count", () => {
  for (const [dir, spec] of Object.entries(screenshots)) {
    const files = readdirSync(join(store, "screenshots", dir)).filter((file) => file.endsWith(".jpg"));
    assert.ok(files.length >= spec.min && files.length <= spec.max, `${dir} has ${files.length} screenshots`);
    for (const file of files) {
      const size = jpegSize(join(store, "screenshots", dir, file));
      assert.deepEqual(size, { width: spec.width, height: spec.height, components: 3 }, `${dir}/${file}`);
    }
  }
  assert.deepEqual(jpegSize(join(store, "screenshots/play/feature-graphic.jpg")), { width: 1024, height: 500, components: 3 });
});

test("Play screenshots stay within Google's aspect limit", () => {
  for (const { width, height } of [screenshots["play/phone"], screenshots["play/tablet"]]) {
    assert.ok(Math.max(width, height) <= 2 * Math.min(width, height));
    assert.ok(Math.max(width, height) <= 3840 && Math.min(width, height) >= 320);
  }
});
