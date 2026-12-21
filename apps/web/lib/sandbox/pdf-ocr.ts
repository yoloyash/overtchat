import "server-only";
import { ExtractionError } from "@/lib/extract";
import { getSandboxStatus, runInSandbox, SandboxError, type SandboxRunResult } from "./client";

const MAX_PAGES = 15;
const MAX_PAGE_EDGE = 2800;
const RUN_TIMEOUT_SECONDS = 45;
const REQUEST_TIMEOUT_SECONDS = 55;
const QUEUE_TIMEOUT_SECONDS = 3;
const LEGACY_QUEUE_TIMEOUT_SECONDS = 30;
const OVERHEAD_SECONDS = 7; // Health check, request transfer and result collection.
const TIMEOUT_MESSAGE = "Text recognition timed out for this PDF. Try a shorter scan.";
const PAGE_FILE = /^outputs\/page-([1-9]\d*)\.(txt|render|ocr)$/;

export async function recognizeScannedPdf(buffer: Buffer, pages: number[]): Promise<Map<number, string>> {
  if (!pages.length || pages.length > MAX_PAGES ||
      pages.some((page) => !Number.isSafeInteger(page) || page < 1)) {
    throw new ExtractionError(`Scanned PDF uploads can recognize at most ${MAX_PAGES} pages without a text layer.`);
  }

  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_SECONDS * 1000);
  const status = await getSandboxStatus();
  if (status.state === "unreachable") {
    console.warn("[pdf-ocr] sandbox unavailable");
    throw new ExtractionError("The PDF text recognition service is unavailable. Try again later.");
  }
  if (status.state !== "available" ||
      !status.info.tools.includes("pdftoppm") ||
      !status.info.tools.includes("tesseract")) {
    throw new ExtractionError("Scanned PDF uploads require a code sandbox with OCR support.");
  }

  const queueLimit = status.info.limits.max_queue_timeout_seconds;
  const queueTimeoutSeconds = typeof queueLimit === "number" && Number.isInteger(queueLimit) && queueLimit >= 0
    ? Math.min(QUEUE_TIMEOUT_SECONDS, queueLimit)
    : undefined;
  const timeoutSeconds = Math.min(
    RUN_TIMEOUT_SECONDS,
    status.info.limits.max_timeout_seconds,
    REQUEST_TIMEOUT_SECONDS - (queueTimeoutSeconds ?? LEGACY_QUEUE_TIMEOUT_SECONDS) - OVERHEAD_SECONDS,
  );
  let result: SandboxRunResult;
  try {
    result = await runInSandbox({
      // The PDF is a file; only validated page numbers go into the program.
      code: `
import os
import re
import subprocess
from pathlib import Path
from PIL import Image

os.environ["OMP_THREAD_LIMIT"] = "1"
languages = subprocess.check_output(
    ["tesseract", "--list-langs"], text=True, stderr=subprocess.DEVNULL,
).splitlines()
language = "eng+deu" if "deu" in languages else "eng"
image_path = Path("tmp/page.png")

for page in [${pages.join(", ")}]:
    output = Path(f"outputs/page-{page}")
    image_path.unlink(missing_ok=True)
    render = subprocess.run(
        ["pdftoppm", "-f", str(page), "-l", str(page), "-scale-to", "${MAX_PAGE_EDGE}",
         "-gray", "-png", "-singlefile", "uploads/scan.pdf", "tmp/page"],
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    if render.returncode or not image_path.is_file():
        output.with_suffix(".render").write_text(str(render.returncode) if render.returncode else "")
        continue

    if "osd" in languages:
        orientation = subprocess.run(
            ["tesseract", str(image_path), "stdout", "--psm", "0"],
            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True,
        )
        rotation = re.search(r"^Rotate: (90|180|270)$", orientation.stdout, re.MULTILINE)
        if orientation.returncode == 0 and rotation:
            with Image.open(image_path) as image:
                image.rotate(-int(rotation[1]), expand=True).save(image_path)

    ocr = subprocess.run(
        ["tesseract", str(image_path), "stdout", "-l", language],
        stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
    )
    if ocr.returncode:
        output.with_suffix(".ocr").write_text(str(ocr.returncode))
        continue
    text_path = Path("tmp/page.txt")
    text_path.write_bytes(ocr.stdout)
    text_path.replace(output.with_suffix(".txt"))
`,
      files: [{ name: "scan.pdf", data: buffer.toString("base64") }],
      timeoutSeconds,
      queueTimeoutSeconds,
    }, timeout);
    if (!Array.isArray(result.files) || !Array.isArray(result.skipped_files)) {
      throw new Error("Invalid sandbox result.");
    }
  } catch (error) {
    const status = error instanceof SandboxError ? error.status : undefined;
    if (status === 429) {
      throw new ExtractionError("The PDF text recognition service is busy. Try again shortly.", 429);
    }
    console.warn("[pdf-ocr] sandbox request failed", { timedOut: timeout.aborted, status });
    throw new ExtractionError(timeout.aborted
      ? TIMEOUT_MESSAGE
      : "The PDF text recognition service could not process this upload. Try again later.");
  }

  const recognized = new Map<number, string>();
  const failedPages: Array<{ page: number; stage: string; exitCode: number | null }> = [];
  for (const file of result.files) {
    const match = PAGE_FILE.exec(file.path);
    if (!match) continue;
    const page = Number(match[1]);
    if (!pages.includes(page)) continue;
    const text = Buffer.from(file.data, "base64").toString("utf8").trim();
    if (match[2] !== "txt") {
      failedPages.push({
        page,
        stage: match[2],
        exitCode: /^-?\d{1,3}$/.test(text) ? Number(text) : null,
      });
    } else if (text) {
      recognized.set(page, text);
    }
  }

  if (failedPages.length || result.timed_out || result.exit_code !== 0 || result.skipped_files.length) {
    console.warn("[pdf-ocr] incomplete recognition", {
      failedPages,
      exitCode: result.exit_code,
      timedOut: result.timed_out,
      recognizedPages: recognized.size,
      requestedPages: pages.length,
      skippedFiles: result.skipped_files.length,
    });
  }
  if (recognized.size) return recognized;
  if (result.timed_out) throw new ExtractionError(TIMEOUT_MESSAGE);
  if (failedPages.length || result.exit_code !== 0 || result.skipped_files.length) {
    throw new ExtractionError("Could not recognize text in this PDF.");
  }
  throw new ExtractionError("No readable text recognized in this PDF.");
}
