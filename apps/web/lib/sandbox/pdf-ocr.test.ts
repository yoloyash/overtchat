import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSandboxStatus: vi.fn(),
  runInSandbox: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("./client", () => ({ getSandboxStatus: mocks.getSandboxStatus, runInSandbox: mocks.runInSandbox }));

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
      max_input_bytes: 100 * 1024 * 1024,
      max_output_files: 20,
      max_output_bytes: 50 * 1024 * 1024,
    },
  },
};

function page(number: number, text: string) {
  return {
    path: `outputs/page-${number}.txt`,
    name: `page-${number}.txt`,
    size: text.length,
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
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("runs Tesseract over the requested pages in the full sandbox", async () => {
    const recognized = await recognizeScannedPdf(pdf, [2, 5]);
    expect(recognized).toEqual(new Map([[2, "Quarterly report"], [5, "Schöne Grüße"]]));

    const [request, signal] = mocks.runInSandbox.mock.calls[0];
    expect(request.files).toEqual([{ name: "scan.pdf", data: pdf.toString("base64") }]);
    expect(request.timeoutSeconds).toBe(45);
    expect(request.code).toContain("for page in [2, 5]");
    expect(request.code).toContain('"eng+deu" if "deu" in languages else "eng"');
    expect(request.code).toContain("size=2800");
    expect(request.code).toContain("pytesseract.image_to_osd");
    expect(request.code).toContain("image.rotate(-angle, expand=True)");
    expect(request.code).toContain("cv2.minAreaRect");
    expect(request.code).toContain("image.rotate(skew, expand=True, fillcolor=255)");
    expect(signal).toBeInstanceOf(AbortSignal);
  });

  it("accepts the limits the sandbox reports", async () => {
    mocks.getSandboxStatus.mockResolvedValue({
      ...full,
      info: { ...full.info, limits: { ...full.info.limits, max_timeout_seconds: 10 } },
    });
    await recognizeScannedPdf(pdf, [1]);
    expect(mocks.runInSandbox.mock.calls[0][0].timeoutSeconds).toBe(10);
  });

  it("asks for the full sandbox instead of running without OCR", async () => {
    mocks.getSandboxStatus.mockResolvedValue({
      ...full,
      info: { ...full.info, tier: "slim", tools: ["pdftoppm"] },
    });
    await expect(recognizeScannedPdf(pdf, [1])).rejects.toThrow("require the full code sandbox");
    expect(mocks.runInSandbox).not.toHaveBeenCalled();
  });

  it.each([
    ["not installed", { state: "not-installed" }, "require the full code sandbox"],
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
    ["no output files at all", { ...run, files: [] }, "No readable text"],
    ["only blank output", { ...run, files: [page(2, "  ")] }, "No readable text"],
  ])("reports %s when nothing could be recognized", async (_name, result, message) => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.runInSandbox.mockResolvedValue(result);
    await expect(recognizeScannedPdf(pdf, [2, 5])).rejects.toThrow(message);
    if (result.timed_out || result.exit_code !== 0) expect(errorSpy).toHaveBeenCalled();
  });

  it("logs the sandbox's stderr when a full run fails so the cause isn't lost", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.runInSandbox.mockResolvedValue({
      ...run,
      files: [],
      exit_code: 1,
      stderr: "CalledProcessError: pdftoppm exited with 2",
    });

    await expect(recognizeScannedPdf(pdf, [2, 5])).rejects.toThrow("Could not recognize");
    expect(errorSpy).toHaveBeenCalledWith(
      "[pdf-ocr] run failed",
      expect.objectContaining({ stderr: "CalledProcessError: pdftoppm exited with 2" }),
    );
  });

  it("keeps the pages it recognized when a later page times out", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.runInSandbox.mockResolvedValue({ ...run, files: [page(2, "Quarterly report")], timed_out: true });

    expect(await recognizeScannedPdf(pdf, [2, 5])).toEqual(new Map([[2, "Quarterly report"]]));
    expect(errorSpy).toHaveBeenCalled();
  });

  it("keeps the pages it recognized when the run exits non-zero", async () => {
    mocks.runInSandbox.mockResolvedValue({ ...run, files: [page(2, "Quarterly report")], exit_code: 1 });
    expect(await recognizeScannedPdf(pdf, [2, 5])).toEqual(new Map([[2, "Quarterly report"]]));
  });

  it("reports a sandbox that cannot be reached while uploading, logging the real cause", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const cause = new Error("fetch failed");
    mocks.runInSandbox.mockRejectedValue(cause);

    await expect(recognizeScannedPdf(pdf, [1])).rejects.toThrow("could not process this upload");
    expect(errorSpy).toHaveBeenCalledWith("[pdf-ocr]", cause);
  });
});
