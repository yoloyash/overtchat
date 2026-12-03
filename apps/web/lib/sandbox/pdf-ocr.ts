import "server-only";
import { ExtractionError } from "@/lib/extract";
import { getSandboxStatus, runInSandbox, type SandboxRunResult } from "./client";

const MAX_PAGES = 15;
const MAX_PAGE_EDGE = 2800;
const RUN_TIMEOUT_SECONDS = 45;
const REQUEST_TIMEOUT_MS = 50_000;
const PAGE_FILE = /^outputs\/page-(\d+)\.txt$/;

/**
 * Recognizes text for specific pages of a PDF that have no text layer. Pages
 * that already yield text are never passed here, so a document that mixes
 * real text and scanned pages only pays for OCR on the pages that need it.
 */
export async function recognizeScannedPdf(buffer: Buffer, pages: number[]): Promise<Map<number, string>> {
  if (pages.length === 0 || pages.length > MAX_PAGES || pages.some((page) => !Number.isInteger(page) || page < 1)) {
    throw new ExtractionError(`Scanned PDF uploads can recognize at most ${MAX_PAGES} pages without a text layer.`);
  }

  const status = await getSandboxStatus();
  if (status.state === "unreachable") {
    throw new ExtractionError("The PDF text recognition service is unavailable. Try again later.");
  }
  if (status.state !== "available" ||
      !status.info.tools.includes("pdftoppm") ||
      !status.info.tools.includes("tesseract")) {
    throw new ExtractionError("This PDF has pages with no text layer. Scanned PDF uploads require the full code sandbox.");
  }

  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  let result: SandboxRunResult;
  try {
    result = await runInSandbox({
      // Only server-controlled integers go into the program. The PDF travels as a file.
      code: `
import os
from pathlib import Path

import cv2
import numpy as np
import pytesseract
from pdf2image import convert_from_path

os.environ["OMP_THREAD_LIMIT"] = "1"
languages = pytesseract.get_languages(config="")
language = "eng+deu" if "deu" in languages else "eng"


def deskew_angle(image):
    # Otsu picks the text/background split itself; minAreaRect over the text
    # pixels gives the page's tilt. Too little text makes this unreliable, the
    # same way it does for OSD below, so it is skipped rather than guessed.
    gray = np.array(image.convert("L"))
    _, binary = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
    coords = cv2.findNonZero(binary)
    if coords is None or len(coords) < 50:
        return 0.0
    angle = cv2.minAreaRect(coords)[-1]
    if angle < -45:
        angle += 90
    elif angle > 45:
        angle -= 90
    return angle


for page in [${pages.join(", ")}]:
    image = convert_from_path(
        "uploads/scan.pdf", first_page=page, last_page=page,
        size=${MAX_PAGE_EDGE}, grayscale=True,
    )[0]
    # Phone and flatbed scans are often rotated a quarter or half turn; OSD
    # detects that before the real pass. Too little text for OSD to work is
    # common and not fatal — recognition then just runs on the original scan.
    try:
        angle = pytesseract.image_to_osd(image, output_type=pytesseract.Output.DICT)["rotate"]
    except pytesseract.TesseractError:
        angle = 0
    if angle:
        image = image.rotate(-angle, expand=True)
    # A scan is also often tilted by a few degrees, which OSD does not cover.
    # A barely-there or implausibly large reading is left alone instead of
    # risking a bad correction on a page the estimate cannot really judge.
    skew = deskew_angle(image)
    if 0.5 <= abs(skew) <= 20:
        image = image.rotate(skew, expand=True, fillcolor=255)
    text = pytesseract.image_to_string(image, lang=language)
    Path(f"outputs/page-{page}.txt").write_text(text.strip(), encoding="utf-8")
`,
      files: [{ name: "scan.pdf", data: buffer.toString("base64") }],
      timeoutSeconds: Math.min(RUN_TIMEOUT_SECONDS, status.info.limits.max_timeout_seconds),
    }, timeout);
  } catch (err) {
    if (timeout.aborted) {
      throw new ExtractionError("Text recognition timed out for this PDF. Try a shorter scan.");
    }
    console.error("[pdf-ocr]", err);
    throw new ExtractionError("The PDF text recognition service could not process this upload. Try again later.");
  }

  // A page written before a later page failed (a bad scan, a timeout) is
  // still collected, so one broken page does not discard the rest.
  const recognized = new Map<number, string>();
  for (const file of result.files) {
    const match = PAGE_FILE.exec(file.path);
    if (!match) continue;
    const text = Buffer.from(file.data, "base64").toString("utf8").trim();
    if (text) recognized.set(Number(match[1]), text);
  }

  if (recognized.size > 0) {
    if (result.exit_code !== 0 || result.timed_out) {
      console.error("[pdf-ocr] partial recognition", {
        exitCode: result.exit_code,
        timedOut: result.timed_out,
        recognizedPages: recognized.size,
        requestedPages: pages.length,
      });
    }
    return recognized;
  }

  if (result.timed_out) {
    console.error("[pdf-ocr] timed out with nothing recognized", { requestedPages: pages.length });
    throw new ExtractionError("Text recognition timed out for this PDF. Try a shorter scan.");
  }
  if (result.exit_code !== 0) {
    console.error("[pdf-ocr] run failed", {
      exitCode: result.exit_code,
      signal: result.signal,
      stderr: result.stderr,
    });
    throw new ExtractionError("Could not recognize text in this PDF.");
  }
  throw new ExtractionError("No readable text recognized in this PDF.");
}
