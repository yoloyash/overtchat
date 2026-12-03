import { beforeEach, describe, expect, it, vi } from "vitest";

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

const run = {
  exit_code: 0,
  signal: null,
  timed_out: false,
  duration_ms: 900,
  stdout: "",
  stdout_truncated: false,
  stderr: "",
  stderr_truncated: false,
  files: [{ path: "outputs/text.txt", name: "text.txt", size: 31, media_type: "text/plain", data: Buffer.from("Quarterly report\n\nSchöne Grüße").toString("base64") }],
  skipped_files: [],
};

const pdf = Buffer.from("%PDF-1.4\n");

describe("scanned PDF recognition", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getSandboxStatus.mockResolvedValue(full);
    mocks.runInSandbox.mockResolvedValue(run);
  });

  it("runs Tesseract over every page in the full sandbox", async () => {
    expect(await recognizeScannedPdf(pdf, 2)).toBe("Quarterly report\n\nSchöne Grüße");

    const [request, signal] = mocks.runInSandbox.mock.calls[0];
    expect(request.files).toEqual([{ name: "scan.pdf", data: pdf.toString("base64") }]);
    expect(request.timeoutSeconds).toBe(45);
    expect(request.code).toContain('for page in range(1, 2 + 1)');
    expect(request.code).toContain('"eng+deu" if "deu" in languages else "eng"');
    expect(request.code).toContain("-scale-to\", \"2800\"");
    expect(signal).toBeInstanceOf(AbortSignal);
  });

  it("accepts the limits the sandbox reports", async () => {
    mocks.getSandboxStatus.mockResolvedValue({
      ...full,
      info: { ...full.info, limits: { ...full.info.limits, max_timeout_seconds: 10 } },
    });
    await recognizeScannedPdf(pdf, 1);
    expect(mocks.runInSandbox.mock.calls[0][0].timeoutSeconds).toBe(10);
  });

  it("asks for the full sandbox instead of running without OCR", async () => {
    mocks.getSandboxStatus.mockResolvedValue({
      ...full,
      info: { ...full.info, tier: "slim", tools: ["pdftoppm"] },
    });
    await expect(recognizeScannedPdf(pdf, 1)).rejects.toThrow("require the full code sandbox");
    expect(mocks.runInSandbox).not.toHaveBeenCalled();
  });

  it.each([
    ["not installed", { state: "not-installed" }, "require the full code sandbox"],
    ["unreachable", { state: "unreachable", error: "fetch failed" }, "unavailable"],
  ])("explains a %s sandbox", async (_name, status, message) => {
    mocks.getSandboxStatus.mockResolvedValue(status);
    await expect(recognizeScannedPdf(pdf, 1)).rejects.toThrow(message);
  });

  it("rejects more pages than it will render", async () => {
    await expect(recognizeScannedPdf(pdf, 16)).rejects.toThrow("1 to 15 pages");
    expect(mocks.getSandboxStatus).not.toHaveBeenCalled();
  });

  it.each([
    ["a timeout", { ...run, timed_out: true }, "timed out"],
    ["a failed command", { ...run, exit_code: 1 }, "Could not recognize"],
    ["no output file", { ...run, files: [] }, "Could not read"],
    ["an empty result", { ...run, files: [{ ...run.files[0], data: Buffer.from("  ").toString("base64") }] }, "No readable text"],
  ])("reports %s", async (_name, result, message) => {
    mocks.runInSandbox.mockResolvedValue(result);
    await expect(recognizeScannedPdf(pdf, 1)).rejects.toThrow(message);
  });

  it("reports a sandbox that cannot be reached while uploading", async () => {
    mocks.runInSandbox.mockRejectedValue(new Error("fetch failed"));
    await expect(recognizeScannedPdf(pdf, 1)).rejects.toThrow("could not process this upload");
  });
});
