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
import re
import subprocess
from pathlib import Path
from PIL import Image

os.environ["OMP_THREAD_LIMIT"] = "1"
languages = subprocess.check_output(["tesseract", "--list-langs"], text=True).splitlines()
language = "eng+deu" if "deu" in languages else "eng"
page_image = Path("tmp/page.png")
for page in [${pages.join(", ")}]:
    subprocess.run(
        ["pdftoppm", "-f", str(page), "-l", str(page), "-scale-to", "${MAX_PAGE_EDGE}",
         "-gray", "-png", "-singlefile", "uploads/scan.pdf", "tmp/page"],
        check=True,
    )
    # Phone and flatbed scans are often rotated a quarter or half turn; OSD
    # detects that before the real pass. Too little text for OSD to work is
    # common and not fatal — recognition then just runs on the original scan.
    try:
        osd = subprocess.run(
            ["tesseract", str(page_image), "stdout", "--psm", "0"],
            check=True, capture_output=True, text=True,
        ).stdout
        rotation = re.search(r"Rotate: (\\d+)", osd)
        angle = int(rotation.group(1)) if rotation else 0
    except subprocess.CalledProcessError:
        angle = 0
    if angle:
        with Image.open(page_image) as image:
            image.rotate(-angle, expand=True).save(page_image)
    text = subprocess.check_output(["tesseract", str(page_image), "stdout", "-l", language])
    Path(f"outputs/page-{page}.txt").write_text(text.decode("utf-8").strip(), encoding="utf-8")
    page_image.unlink()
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
