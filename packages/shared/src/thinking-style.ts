/**
 * How the live status line above a reply's thinking and tool steps moves.
 * Both clients draw the same frames from the pure functions here, so a style
 * looks alike on the web and on the phone.
 */
export const THINKING_STYLES = ["plain", "words", "blob", "decode"] as const;
export type ThinkingStyle = (typeof THINKING_STYLES)[number];
export const DEFAULT_THINKING_STYLE: ThinkingStyle = "plain";

export function parseThinkingStyle(value: unknown): ThinkingStyle {
  return THINKING_STYLES.includes(value as ThinkingStyle)
    ? (value as ThinkingStyle)
    : DEFAULT_THINKING_STYLE;
}

// ---------------------------------------------------------------------------
// Words: playful verbs that take turns while the model thinks.

/** Ids of the verbs; each locale words them under `chat.activity.verbs`. */
export const THINKING_VERBS = [
  "ponder",
  "tinker",
  "muse",
  "puzzle",
  "brood",
  "philosophize",
  "mull",
  "noodle",
] as const;
export type ThinkingVerb = (typeof THINKING_VERBS)[number];

/** How long one verb stays before the next takes over. */
export const THINKING_VERB_MS = 2200;

/**
 * The verb shown `elapsedMs` into a run. `seed` picks where the list starts,
 * so two replies do not open with the same word; neighbours never repeat.
 */
export function thinkingVerbAt(elapsedMs: number, seed = 0): ThinkingVerb {
  const step = Math.floor(Math.max(0, elapsedMs) / THINKING_VERB_MS);
  return THINKING_VERBS[positiveModulo(seed + step, THINKING_VERBS.length)];
}

/** Star frames that grow and shrink in front of the verb. */
export const THINKING_STARS = ["·", "✢", "✳", "✶", "✻", "✽"] as const;
const STAR_FRAME_MS = 125;

/** The star `elapsedMs` into a run: it grows to the last frame and back. */
export function thinkingStarAt(elapsedMs: number): string {
  const cycle = THINKING_STARS.length * 2 - 2;
  const frame = positiveModulo(Math.floor(elapsedMs / STAR_FRAME_MS), cycle);
  return THINKING_STARS[frame < THINKING_STARS.length ? frame : cycle - frame];
}

/** The star a settled run keeps. */
export const SETTLED_THINKING_STAR = "✻";

// ---------------------------------------------------------------------------
// Decode: a label starts as random characters that lock into place.

const DECODE_GLYPHS =
  "ABCDEFGHJKLMNPRSTUVWXYZabcdefghkmnpqrstuvwxyz0123456789#%&@$*+=/<>?";
/** How often a scrambled character changes. */
const DECODE_TICK_MS = 45;
/** Pause before the first character locks. */
const DECODE_DELAY_MS = 120;
/** Time between two characters locking, shortened for long labels. */
const DECODE_STEP_MS = 45;
/** Longest a label takes to lock, however long it is. */
const DECODE_MAX_MS = 900;
/** After the label has locked, one character flickers once per period. */
const GLITCH_PERIOD_MS = 850;
const GLITCH_MS = 100;

export type DecodeRun = { text: string; scrambled: boolean };

function decodeStep(length: number): number {
  return Math.min(DECODE_STEP_MS, (DECODE_MAX_MS - DECODE_DELAY_MS) / Math.max(1, length));
}

/** Milliseconds until every character of `text` has locked into place. */
export function decodeDuration(text: string): number {
  const length = Array.from(text).length;
  return DECODE_DELAY_MS + decodeStep(length) * Math.max(0, length - 1);
}

/**
 * `text` as it reads `elapsedMs` after it appeared: locked characters from the
 * left, random ones still to come. Once locked, a single character flickers
 * now and then so the line keeps showing that work goes on; pass
 * `settled: true` for a finished run that should stay still.
 */
export function decodeText(
  text: string,
  elapsedMs: number,
  { settled = false }: { settled?: boolean } = {},
): DecodeRun[] {
  const chars = Array.from(text);
  const step = decodeStep(chars.length);
  const tick = Math.floor(Math.max(0, elapsedMs) / DECODE_TICK_MS);
  let glitch = -1;
  if (!settled && elapsedMs >= decodeDuration(text)) {
    const window = Math.floor(elapsedMs / GLITCH_PERIOD_MS);
    if (elapsedMs % GLITCH_PERIOD_MS < GLITCH_MS) {
      glitch = Math.floor(noise(window, 3) * chars.length);
    }
  }
  const runs: DecodeRun[] = [];
  chars.forEach((char, index) => {
    const locked = elapsedMs >= DECODE_DELAY_MS + index * step && index !== glitch;
    const scrambled = !locked && char.trim() !== "";
    const shown = scrambled
      ? DECODE_GLYPHS[Math.floor(noise(index, tick) * DECODE_GLYPHS.length)]
      : char;
    const previous = runs[runs.length - 1];
    if (previous && previous.scrambled === scrambled) previous.text += shown;
    else runs.push({ text: shown, scrambled });
  });
  return runs;
}

// ---------------------------------------------------------------------------
// Blob: a soft shape that flows between round, squarish and drop-like.

export type BlobMotion = "think" | "tool";

const BLOB_MOTION: Record<BlobMotion, { speed: number; amplitude: number }> = {
  think: { speed: 1, amplitude: 0.15 },
  tool: { speed: 1.9, amplitude: 0.2 },
};

/** Size of the square the blob is drawn in, centred on the origin. */
export const BLOB_VIEW_BOX = "-12 -12 24 24";
const BLOB_RADIUS = 9.2;
const BLOB_POINTS = 48;

export type BlobFrame = {
  /** SVG path data, centred on the origin. */
  path: string;
  /** Degrees the shape has turned. */
  rotate: number;
  /** Breathing scale around 1. */
  scale: number;
};

/** The blob `seconds` into a run; `tool` moves faster and further. */
export function blobFrame(seconds: number, motion: BlobMotion = "think"): BlobFrame {
  const { speed, amplitude } = BLOB_MOTION[motion];
  const t = seconds * speed;
  return {
    path: blobPath(t, amplitude),
    rotate: round((t * 40) % 360),
    scale: round(1 + 0.07 * Math.sin(seconds * 2.1 * speed)),
  };
}

function blobPath(t: number, amplitude: number): string {
  const points: Array<[number, number]> = [];
  for (let k = 0; k < BLOB_POINTS; k++) {
    const angle = (k / BLOB_POINTS) * Math.PI * 2;
    const wobble =
      0.55 * Math.sin(3 * angle + 1.7 * t) +
      0.4 * Math.sin(2 * angle - 2.3 * t + 1) +
      0.25 * Math.sin(4 * angle + 2.9 * t + 2) +
      0.18 * Math.sin(angle - 1.1 * t);
    const radius = BLOB_RADIUS * (1 + amplitude * wobble);
    points.push([Math.cos(angle) * radius, Math.sin(angle) * radius]);
  }
  // A Catmull-Rom spline through the points, written as cubic Béziers.
  const at = (k: number) => points[positiveModulo(k, BLOB_POINTS)];
  let path = `M${point(points[0])}`;
  for (let k = 0; k < BLOB_POINTS; k++) {
    const [p0, p1, p2, p3] = [at(k - 1), at(k), at(k + 1), at(k + 2)];
    const c1: [number, number] = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2: [number, number] = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    path += `C${point(c1)} ${point(c2)} ${point(p2)}`;
  }
  return `${path}Z`;
}

// ---------------------------------------------------------------------------

function positiveModulo(value: number, divisor: number): number {
  return ((value % divisor) + divisor) % divisor;
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function point([x, y]: [number, number]): string {
  return `${x.toFixed(2)},${y.toFixed(2)}`;
}

/** Repeatable noise in [0, 1) for a pair of integers. */
function noise(a: number, b: number): number {
  const x = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return x - Math.floor(x);
}
