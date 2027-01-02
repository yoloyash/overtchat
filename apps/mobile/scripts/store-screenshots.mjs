/* global console, document, process */
// Frames raw app captures into the App Store and Google Play images under
// store/screenshots/: a two-line headline over the capture in a slim device
// frame, at each store's exact size, plus Google Play's feature graphic.
//
// Run from apps/mobile/:
//   node scripts/store-screenshots.mjs <captures dir> [target] [frame id]
//
// <captures dir> holds one folder per capture set named in
// store/screenshots.json (iphone, ipad, android, android-tablet), each with
// the raw screenshots that file names. The captures are not committed.

import { chromium } from "@playwright/test";
import sharp from "sharp";
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const config = JSON.parse(readFileSync(join(root, "store/screenshots.json"), "utf8"));
const [capturesArg, onlyTarget, onlyFrame] = process.argv.slice(2);
if (!capturesArg) {
  console.error("Usage: node scripts/store-screenshots.mjs <captures dir> [target] [frame id]");
  process.exit(1);
}
const captures = resolve(capturesArg);
const outRoot = join(root, "store/screenshots");

const dataUrl = (file, type) => `data:${type};base64,${readFileSync(file).toString("base64")}`;
const font = (pkg, file) => dataUrl(require.resolve(`@fontsource-variable/${pkg}/files/${file}`), "font/woff2");
const fontCss = `
@font-face { font-family: Fraunces; font-weight: 100 900; src: url(${font("fraunces", "fraunces-latin-full-normal.woff2")}) format("woff2"); }
@font-face { font-family: Fraunces; font-style: italic; font-weight: 100 900; src: url(${font("fraunces", "fraunces-latin-full-italic.woff2")}) format("woff2"); }
@font-face { font-family: Jakarta; font-weight: 200 800; src: url(${font("plus-jakarta-sans", "plus-jakarta-sans-latin-wght-normal.woff2")}) format("woff2"); }`;

const background = (w, h) => `
  radial-gradient(ellipse ${0.95 * w}px ${0.42 * h}px at 50% 0%, oklch(0.40 0.065 120 / 0.55), transparent 72%),
  radial-gradient(ellipse ${1.1 * w}px ${0.35 * h}px at 50% 100%, oklch(0.28 0.04 120 / 0.55), transparent 70%),
  oklch(0.165 0.014 120)`;
const frameCss = (u) => `
  .device {
    position: absolute;
    background: linear-gradient(160deg, oklch(0.30 0.01 120), oklch(0.12 0.006 120) 30%, oklch(0.10 0.006 120) 70%, oklch(0.24 0.01 120));
    box-shadow: inset 0 0 0 ${0.18 * u}px oklch(1 0 0 / 0.12), 0 ${2.5 * u}px ${9 * u}px oklch(0 0 0 / 0.5), 0 0 ${18 * u}px oklch(0.55 0.08 120 / 0.10);
  }
  .device img { display: block; }
  .cutout { position: absolute; left: 50%; transform: translateX(-50%); background: #000; border-radius: 999px; }
  h1 { font-family: Fraunces, serif; font-weight: 560; font-optical-sizing: auto; letter-spacing: -0.012em; font-variation-settings: "SOFT" 30, "WONK" 0; }
  h1 em { font-style: italic; font-weight: 470; color: oklch(0.86 0.09 118); padding-right: 0.04em; }`;

const escape = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
// "\n" breaks the headline; *word* sets a word in the accent italic.
const headlineHtml = (text, oneLine) =>
  escape(oneLine ? text.replace(/\n/g, " ") : text)
    .split("\n")
    .map((line) => `<span class="line">${line.replace(/\*([^*]+)\*/g, "<em>$1</em>")}</span>`)
    .join("");

function pngSize(file) {
  const png = readFileSync(file);
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}

// Phone and tablet cutouts, as fractions of the screen width.
function cutout(kind, screenW, bezel) {
  if (kind === "island") return `<div class="cutout" style="width:${0.286 * screenW}px;height:${0.084 * screenW}px;top:${bezel + 0.027 * screenW}px"></div>`;
  if (kind === "camera") return `<div class="cutout" style="width:${0.04 * screenW}px;height:${0.04 * screenW}px;top:${bezel + 0.037 * screenW}px"></div>`;
  return "";
}

// One store image. Layout units (u) are 1% of the canvas's short side; the
// device takes whatever height is left below the headline.
function frameHtml(target, frame, image, raw, headlineSize) {
  const { width: W, height: H } = target;
  const u = Math.min(W, H) / 100;
  const lineHeight = 1.06;
  const headTop = target.top * u;
  const deviceTop = headTop + headlineSize * lineHeight * (target.oneLine ? 1 : 2) + target.gap * u;
  const bezel = target.bezel * u;
  let screenH = H - deviceTop - target.bottom * u - 2 * bezel;
  let screenW = screenH * (raw.width / raw.height);
  const maxScreenW = W - 2 * target.side * u - 2 * bezel;
  if (screenW > maxScreenW) {
    screenW = maxScreenW;
    screenH = screenW * (raw.height / raw.width);
  }
  const radius = (target.radius * screenW) / 100;
  return `<!doctype html><html><head><style>${fontCss}
  * { box-sizing: border-box; margin: 0; }
  html, body { width: ${W}px; height: ${H}px; overflow: hidden; }
  body { position: relative; background: ${background(W, H)}; color: oklch(0.96 0.006 110); }
  ${frameCss(u)}
  h1 { position: absolute; left: 0; right: 0; top: ${headTop}px; font-size: ${headlineSize}px; line-height: ${lineHeight}; text-align: center; }
  h1 .line { display: block; width: fit-content; margin: 0 auto; white-space: nowrap; }
  .device { top: ${deviceTop}px; left: ${(W - screenW) / 2 - bezel}px; padding: ${bezel}px; border-radius: ${radius + bezel}px; }
  .device img { width: ${screenW}px; height: ${screenH}px; border-radius: ${radius}px; }
  </style></head><body>
  <h1>${headlineHtml(frame.headline, target.oneLine)}</h1>
  <div class="device"><img src="${image}">${cutout(target.cutout, screenW, bezel)}</div>
  </body></html>`;
}

function featureHtml(feature) {
  const { width: W, height: H } = feature;
  const phone = (capture, left, top, width, opacity) => {
    const bezel = width * 0.022;
    const radius = width * 0.075;
    return `<div class="device" style="left:${left}px;top:${top}px;padding:${bezel}px;border-radius:${radius + bezel}px;opacity:${opacity}">
      <img src="${dataUrl(join(captures, capture), "image/png")}" style="width:${width}px;border-radius:${radius}px">${cutout("camera", width, bezel)}</div>`;
  };
  return `<!doctype html><html><head><style>${fontCss}
  * { box-sizing: border-box; margin: 0; }
  html, body { width: ${W}px; height: ${H}px; overflow: hidden; }
  body { position: relative; color: oklch(0.96 0.006 110);
    background:
      radial-gradient(ellipse 620px 420px at 78% 30%, oklch(0.40 0.065 120 / 0.55), transparent 70%),
      radial-gradient(ellipse 520px 380px at 10% 110%, oklch(0.30 0.045 120 / 0.5), transparent 70%),
      oklch(0.165 0.014 120); }
  ${frameCss(5)}
  .text { position: absolute; left: 64px; top: 0; bottom: 0; width: 470px; display: flex; flex-direction: column; justify-content: center; }
  .brand { display: flex; align-items: center; gap: 14px; margin-bottom: 26px; }
  .brand img { width: 52px; height: 52px; border-radius: 12px; box-shadow: 0 0 0 1px oklch(1 0 0 / 0.10); }
  .brand span { font-family: Fraunces, serif; font-weight: 600; font-size: 30px; letter-spacing: -0.01em; }
  h1 { font-size: 60px; line-height: 1.04; }
  p { margin-top: 18px; font-family: Jakarta, sans-serif; font-weight: 500; font-size: 19px; line-height: 1.4; color: oklch(0.76 0.02 115); max-width: 420px; }
  </style></head><body>
  <div class="text">
    <div class="brand"><img src="${dataUrl(join(root, "assets/icon.png"), "image/png")}"><span>OvertChat</span></div>
    <h1>${headlineHtml(feature.headline).replace(/<\/span><span class="line">/g, "<br>")}</h1>
    <p>${escape(feature.body)}</p>
  </div>
  ${phone(feature.captures[1], 790, 92, 230, 0.92)}
  ${phone(feature.captures[0], 590, 52, 250, 1)}
  </body></html>`;
}

// Store-ready JPEG: no alpha, full-resolution colour so small text stays sharp.
async function save(png, file) {
  mkdirSync(dirname(file), { recursive: true });
  await sharp(png).flatten().jpeg({ quality: 90, chromaSubsampling: "4:4:4", mozjpeg: true }).toFile(file);
  console.log(file.slice(root.length + 1));
}

const browser = await chromium.launch();
try {
  for (const [targetId, target] of Object.entries(config.targets)) {
    if (onlyTarget && targetId !== onlyTarget) continue;
    const page = await browser.newPage({ viewport: { width: target.width, height: target.height } });
    const frames = config.frames.filter((frame) => frame.captures[target.captures]);
    const capture = (frame) => join(captures, target.captures, frame.captures[target.captures]);
    // One headline size for the set: the largest at which every line fits.
    const u = Math.min(target.width, target.height) / 100;
    const base = target.headline * u;
    let headlineSize = base;
    for (const frame of frames) {
      await page.setContent(frameHtml(target, frame, "", pngSize(capture(frame)), base));
      await page.evaluate(() => document.fonts.ready);
      const widest = await page.evaluate(() =>
        Math.max(...[...document.querySelectorAll("h1 .line")].map((line) => line.getBoundingClientRect().width)),
      );
      headlineSize = Math.min(headlineSize, base * Math.min(1, (target.measure * u) / widest));
    }
    for (const [index, frame] of frames.entries()) {
      if (onlyFrame && frame.id !== onlyFrame) continue;
      const file = capture(frame);
      await page.setContent(frameHtml(target, frame, dataUrl(file, "image/png"), pngSize(file), headlineSize));
      await page.evaluate(() => document.fonts.ready);
      const name = `${String(index + 1).padStart(2, "0")}-${frame.id}.jpg`;
      await save(await page.screenshot({ type: "png" }), join(outRoot, targetId, name));
    }
    await page.close();
  }
  const feature = config.featureGraphic;
  if (feature && (!onlyTarget || onlyTarget === "feature-graphic")) {
    const page = await browser.newPage({ viewport: { width: feature.width, height: feature.height } });
    await page.setContent(featureHtml(feature));
    await page.evaluate(() => document.fonts.ready);
    await save(await page.screenshot({ type: "png" }), join(outRoot, feature.output));
    await page.close();
  }
} finally {
  await browser.close();
}
