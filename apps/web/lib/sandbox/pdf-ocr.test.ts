import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSandboxStatus: vi.fn(),
  runInSandbox: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("./client", async (importOriginal) => ({
  ...await importOriginal<typeof import("./client")>(),
  getSandboxStatus: mocks.getSandboxStatus,
  runInSandbox: mocks.runInSandbox,
}));

import { SandboxError } from "./client";
import { recognizeScannedPdf } from "./pdf-ocr";

const full = {
  state: "available" as const,
  info: {
    tier: "full",
    version: "0.1.2",
    packages: {},
    tools: ["pdftoppm", "tesseract"],
    skills: [],
    limits: {
      timeout_seconds: 60,
      max_timeout_seconds: 300,
      max_queue_timeout_seconds: 30,
      max_input_bytes: 100 * 1024 * 1024,
      max_output_files: 20,
      max_output_bytes: 50 * 1024 * 1024,
    },
  },
};

function page(number: number, text: string, extension = "txt") {
  const name = `page-${number}.${extension}`;
  return {
    path: `outputs/${name}`,
    name,
    size: Buffer.byteLength(text),
    media_type: "text/plain",
    data: Buffer.from(text).toString("base64"),
  };
}

const run = {
  exit_code: 0,
  signal: null,
  timed_out: false,
  duration_ms: 900,
  stdout: "",
  stdout_truncated: false,
  stderr: "",
  stderr_truncated: false,
  files: [page(2, "Quarterly report"), page(5, "Schöne Grüße")],
  skipped_files: [],
};

const pdf = Buffer.from("%PDF-1.4\n");

describe("scanned PDF recognition", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getSandboxStatus.mockResolvedValue(full);
    mocks.runInSandbox.mockResolvedValue(run);
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each(["slim", "full"])("runs over the requested pages on %s using the same code", async (tier) => {
    mocks.getSandboxStatus.mockResolvedValue({ ...full, info: { ...full.info, tier } });
    const recognized = await recognizeScannedPdf(pdf, [2, 5]);
    expect(recognized).toEqual(new Map([[2, "Quarterly report"], [5, "Schöne Grüße"]]));

    const [request, signal] = mocks.runInSandbox.mock.calls[0];
    expect(request.files).toEqual([{ name: "scan.pdf", data: pdf.toString("base64") }]);
    expect(request.timeoutSeconds).toBe(45);
    expect(request.queueTimeoutSeconds).toBe(3);
    expect(request.code).toContain("for page in [2, 5]");
    expect(request.code).toContain('"eng+deu" if "deu" in languages else "eng"');
    expect(request.code).toContain('"-scale-to", "2800"');
    expect(signal).toBeInstanceOf(AbortSignal);
  });

  it("leaves room for queueing and response collection beyond the sandbox run limit", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    mocks.getSandboxStatus.mockResolvedValue({
      ...full,
      info: { ...full.info, limits: { ...full.info.limits, max_timeout_seconds: 10 } },
    });
    await recognizeScannedPdf(pdf, [2]);
    expect(mocks.runInSandbox.mock.calls[0][0].timeoutSeconds).toBe(10);
    expect(timeout).toHaveBeenCalledWith(55_000);
  });

  it("uses a shorter run on older Full images that always queue for up to 30 seconds", async () => {
    mocks.getSandboxStatus.mockResolvedValue({
      ...full,
      info: { ...full.info, limits: { ...full.info.limits, max_queue_timeout_seconds: undefined } },
    });
    await recognizeScannedPdf(pdf, [2]);
    expect(mocks.runInSandbox.mock.calls[0][0]).toMatchObject({
      timeoutSeconds: 18,
      queueTimeoutSeconds: undefined,
    });
  });

  it("does not submit work to older Slim images without Tesseract", async () => {
    mocks.getSandboxStatus.mockResolvedValue({
      ...full,
      info: { ...full.info, tier: "slim", tools: ["pdftoppm"] },
    });
    await expect(recognizeScannedPdf(pdf, [1])).rejects.toThrow("require a code sandbox with OCR support");
    expect(mocks.runInSandbox).not.toHaveBeenCalled();
  });

  it.each([
    ["not installed", { state: "not-installed" }, "require a code sandbox with OCR support"],
    ["unreachable", { state: "unreachable", error: "fetch failed" }, "unavailable"],
  ])("explains a %s sandbox", async (_name, status, message) => {
    mocks.getSandboxStatus.mockResolvedValue(status);
    await expect(recognizeScannedPdf(pdf, [1])).rejects.toThrow(message);
  });

  it.each([
    ["no pages", []],
    ["too many pages", Array.from({ length: 16 }, (_, i) => i + 1)],
    ["a non-positive page", [0]],
  ])("rejects %s without contacting the sandbox", async (_name, pages) => {
    await expect(recognizeScannedPdf(pdf, pages)).rejects.toThrow("at most 15 pages");
    expect(mocks.getSandboxStatus).not.toHaveBeenCalled();
  });

  it.each([
    ["a timeout", { ...run, files: [], timed_out: true }, "timed out"],
    ["a failed command", { ...run, files: [], exit_code: 1 }, "Could not recognize"],
    ["a failed page", { ...run, files: [page(2, "2", "render")] }, "Could not recognize"],
    ["no output files at all", { ...run, files: [] }, "No readable text"],
    ["only blank output", { ...run, files: [page(2, "  ")] }, "No readable text"],
  ])("reports %s when nothing could be recognized", async (_name, result, message) => {
    mocks.runInSandbox.mockResolvedValue(result);
    await expect(recognizeScannedPdf(pdf, [2, 5])).rejects.toThrow(message);
  });

  it("keeps later pages and logs structured diagnostics without sandbox output", async () => {
    mocks.runInSandbox.mockResolvedValue({
      ...run,
      files: [page(2, "2", "render"), page(5, "Schöne Grüße"), page(9, "Unexpected page")],
      stdout: "document contents",
      stderr: "document contents",
    });

    expect(await recognizeScannedPdf(pdf, [2, 5])).toEqual(new Map([[5, "Schöne Grüße"]]));
    expect(console.warn).toHaveBeenCalledWith(
      "[pdf-ocr] incomplete recognition",
      expect.objectContaining({ failedPages: [{ page: 2, stage: "render", exitCode: 2 }] }),
    );
    expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain("document contents");
  });

  it("keeps the pages it recognized when a later page times out", async () => {
    mocks.runInSandbox.mockResolvedValue({ ...run, files: [page(2, "Quarterly report")], timed_out: true });

    expect(await recognizeScannedPdf(pdf, [2, 5])).toEqual(new Map([[2, "Quarterly report"]]));
    expect(console.warn).toHaveBeenCalled();
  });

  it("keeps the pages it recognized when the run exits non-zero", async () => {
    mocks.runInSandbox.mockResolvedValue({ ...run, files: [page(2, "Quarterly report")], exit_code: 1 });
    expect(await recognizeScannedPdf(pdf, [2, 5])).toEqual(new Map([[2, "Quarterly report"]]));
  });

  it("reports a sandbox request failure without logging the response", async () => {
    mocks.runInSandbox.mockRejectedValue(new Error("document contents"));

    await expect(recognizeScannedPdf(pdf, [1])).rejects.toThrow("could not process this upload");
    expect(console.warn).toHaveBeenCalledWith("[pdf-ocr] sandbox request failed", { timedOut: false, status: undefined });
  });

  it("reports a busy sandbox as a retryable upload failure", async () => {
    mocks.runInSandbox.mockRejectedValue(new SandboxError("sandbox response", 429));
    await expect(recognizeScannedPdf(pdf, [1])).rejects.toMatchObject({
      status: 429,
      message: "The PDF text recognition service is busy. Try again shortly.",
    });
  });
});
