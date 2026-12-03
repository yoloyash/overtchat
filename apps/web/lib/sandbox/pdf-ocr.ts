import "server-only";
import { ExtractionError } from "@/lib/extract";
import { getSandboxStatus, runInSandbox, type SandboxRunResult } from "./client";

const MAX_PAGES = 15;
const MAX_PAGE_EDGE = 2800;
const RUN_TIMEOUT_SECONDS = 45;
const REQUEST_TIMEOUT_MS = 50_000;

export async function recognizeScannedPdf(buffer: Buffer, pageCount: number): Promise<string> {
  if (!Number.isInteger(pageCount) || pageCount < 1 || pageCount > MAX_PAGES) {
    throw new ExtractionError(`Scanned PDF uploads must have 1 to ${MAX_PAGES} pages.`);
  }

  const status = await getSandboxStatus();
  if (status.state === "unreachable") {
    throw new ExtractionError("The PDF text recognition service is unavailable. Try again later.");
  }
  if (status.state !== "available" ||
      !status.info.tools.includes("pdftoppm") ||
      !status.info.tools.includes("tesseract")) {
    throw new ExtractionError("This PDF has no text layer. Scanned PDF uploads require the full code sandbox.");
  }

  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  let result: SandboxRunResult;
  try {
    result = await runInSandbox({
      // Only server-controlled numbers go into the program. The PDF travels as a file.
      code: `
import os
import subprocess
from pathlib import Path

os.environ["OMP_THREAD_LIMIT"] = "1"
languages = subprocess.check_output(["tesseract", "--list-langs"], text=True).splitlines()
language = "eng+deu" if "deu" in languages else "eng"
page_image = Path("tmp/page.png")
with Path("outputs/text.txt").open("w", encoding="utf-8") as output:
    for page in range(1, ${pageCount} + 1):
        subprocess.run(
            ["pdftoppm", "-f", str(page), "-l", str(page), "-scale-to", "${MAX_PAGE_EDGE}",
             "-gray", "-png", "-singlefile", "uploads/scan.pdf", "tmp/page"],
            check=True,
        )
        text = subprocess.check_output(["tesseract", str(page_image), "stdout", "-l", language])
        output.write(text.decode("utf-8").strip() + "\\n\\n")
        page_image.unlink()
`,
      files: [{ name: "scan.pdf", data: buffer.toString("base64") }],
      timeoutSeconds: Math.min(RUN_TIMEOUT_SECONDS, status.info.limits.max_timeout_seconds),
    }, timeout);
  } catch {
    if (timeout.aborted) {
      throw new ExtractionError("Text recognition timed out for this PDF. Try a shorter scan.");
    }
    throw new ExtractionError("The PDF text recognition service could not process this upload. Try again later.");
  }

  if (result.timed_out) {
    throw new ExtractionError("Text recognition timed out for this PDF. Try a shorter scan.");
  }
  if (result.exit_code !== 0) {
    throw new ExtractionError("Could not recognize text in this PDF.");
  }
  const output = result.files.find((file) => file.path === "outputs/text.txt");
  if (!output) {
    throw new ExtractionError("Could not read the text recognition result for this PDF.");
  }
  const text = Buffer.from(output.data, "base64").toString("utf8").trim();
  if (!text) {
    throw new ExtractionError("No readable text recognized in this PDF.");
  }
  return text;
}
