import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  createUpload: vi.fn(),
  writeFile: vi.fn(),
  recognizeScannedPdf: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("node:fs/promises", () => ({ default: { writeFile: mocks.writeFile } }));
vi.mock("@/lib/auth/server", () => ({
  auth: { api: { getSession: mocks.getSession } },
}));
vi.mock("@/lib/db/uploads", () => ({
  createUpload: mocks.createUpload,
  uploadPath: (id: string) => `/uploads/${id}`,
}));
vi.mock("@/lib/sandbox/pdf-ocr", () => ({
  recognizeScannedPdf: mocks.recognizeScannedPdf,
}));

import { ExtractionError } from "@/lib/extract";
import { POST } from "./route";

const fixture = (name: string) =>
  readFileSync(new URL(`./fixtures/${name}`, import.meta.url));

function uploadRequest(file: File): Request {
  const form = new FormData();
  form.set("file", file);
  return new Request("http://localhost/api/uploads", { method: "POST", body: form });
}

const scanned = () =>
  new File([fixture("scan.pdf")], "scan.pdf", { type: "application/pdf" });

describe("PDF upload", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getSession.mockResolvedValue({ user: { id: "user-id" } });
    mocks.recognizeScannedPdf.mockResolvedValue(
      new Map([[1, "Quarterly report"], [2, "Schöne Grüße aus Köln"]]),
    );
  });

  it("stores the text layer of a normal PDF without OCR", async () => {
    const response = await POST(
      uploadRequest(new File([fixture("text.pdf")], "text.pdf", { type: "application/pdf" })),
    );

    expect(response.status).toBe(200);
    expect(mocks.recognizeScannedPdf).not.toHaveBeenCalled();
    expect(mocks.createUpload).toHaveBeenCalledWith(
      expect.objectContaining({ mediaType: "application/pdf", category: "document", pageCount: 1, extractedText: "Selectable text" }),
    );
    expect(await response.json()).toEqual(expect.objectContaining({ mediaType: "application/pdf", pageCount: 1 }));
  });

  it("stores recognized text for a fully scanned PDF", async () => {
    const response = await POST(uploadRequest(scanned()));

    expect(response.status).toBe(200);
    expect(mocks.recognizeScannedPdf).toHaveBeenCalledWith(expect.any(Buffer), [1, 2]);
    expect(mocks.createUpload).toHaveBeenCalledWith(
      expect.objectContaining({
        extractedText: "Quarterly report\n\nSchöne Grüße aus Köln",
        pageCount: 2,
      }),
    );
    expect(mocks.writeFile).toHaveBeenCalledTimes(1);
  });

  it("only sends a mixed PDF's empty pages to OCR", async () => {
    mocks.recognizeScannedPdf.mockResolvedValue(new Map([[2, "Schöne Grüße aus Köln"]]));
    const response = await POST(
      uploadRequest(new File([fixture("mixed.pdf")], "mixed.pdf", { type: "application/pdf" })),
    );

    expect(response.status).toBe(200);
    expect(mocks.recognizeScannedPdf).toHaveBeenCalledWith(expect.any(Buffer), [2]);
    expect(mocks.createUpload).toHaveBeenCalledWith(
      expect.objectContaining({
        extractedText: "Invoice total: 42\n\nSchöne Grüße aus Köln",
        pageCount: 2,
      }),
    );
  });

  it("answers with the recognition error instead of saving the upload", async () => {
    mocks.recognizeScannedPdf.mockRejectedValue(
      new ExtractionError("Scanned PDF uploads require the full code sandbox."),
    );

    const response = await POST(uploadRequest(scanned()));

    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ error: "Scanned PDF uploads require the full code sandbox." });
    expect(mocks.createUpload).not.toHaveBeenCalled();
    expect(mocks.writeFile).not.toHaveBeenCalled();
  });
});
