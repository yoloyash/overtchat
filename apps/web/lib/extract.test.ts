import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { ExtractionError, extractFile } from "./extract";

const fixture = (name: string) =>
  readFileSync(new URL(`../app/api/uploads/fixtures/${name}`, import.meta.url));

describe("PDF extraction", () => {
  it("reads the text layer without calling OCR", async () => {
    let calls = 0;
    const result = await extractFile({
      buffer: fixture("text.pdf"),
      filename: "text.pdf",
      mediaType: "application/pdf",
      ocrScannedPdf: async () => {
        calls++;
        return new Map();
      },
    });

    expect(result.text).toBe("Selectable text");
    expect(result.pageCount).toBe(1);
    expect(calls).toBe(0);
  });

  it("recognizes a fully scanned PDF through the callback", async () => {
    let requestedPages: number[] = [];
    const result = await extractFile({
      buffer: fixture("scan.pdf"),
      filename: "scan.pdf",
      mediaType: "application/pdf",
      ocrScannedPdf: async (_buffer, pages) => {
        requestedPages = pages;
        return new Map([
          [1, "Quarterly report"],
          [2, "Schöne Grüße aus Köln"],
        ]);
      },
    });

    expect(result.text).toBe("Quarterly report\n\nSchöne Grüße aus Köln");
    expect(result.pageCount).toBe(2);
    expect(requestedPages).toEqual([1, 2]);
  });

  it("only sends the empty pages of a mixed PDF to OCR", async () => {
    let requestedPages: number[] = [];
    const result = await extractFile({
      buffer: fixture("mixed.pdf"),
      filename: "mixed.pdf",
      mediaType: "application/pdf",
      ocrScannedPdf: async (_buffer, pages) => {
        requestedPages = pages;
        return new Map([[2, "Schöne Grüße aus Köln"]]);
      },
    });

    expect(requestedPages).toEqual([2]);
    expect(result.text).toBe("Invoice total: 42\n\nSchöne Grüße aus Köln");
    expect(result.pageCount).toBe(2);
  });

  it("marks a page OCR could not recognize instead of dropping it silently", async () => {
    const result = await extractFile({
      buffer: fixture("scan.pdf"),
      filename: "scan.pdf",
      mediaType: "application/pdf",
      // Only page 1 came back; page 2 is missing from the map entirely.
      ocrScannedPdf: async () => new Map([[1, "Quarterly report"]]),
    });

    expect(result.text).toBe("Quarterly report\n\n[page 2: no text recognized]");
  });

  it("explains a scan when no recognizer is available", async () => {
    await expect(
      extractFile({
        buffer: fixture("scan.pdf"),
        filename: "scan.pdf",
        mediaType: "application/pdf",
      }),
    ).rejects.toThrow("OCR is not supported.");
  });

  it("preserves mixed PDF extraction for callers that do not opt into OCR", async () => {
    const result = await extractFile({
      buffer: fixture("mixed.pdf"),
      filename: "mixed.pdf",
      mediaType: "application/pdf",
    });
    expect(result.text).toBe("Invoice total: 42");
    expect(result.pageCount).toBe(2);
  });

  it.each([
    ["no text", async () => new Map<number, string>()],
    ["an OCR failure", async () => { throw new ExtractionError("OCR unavailable."); }],
  ])("keeps the existing text when OCR returns %s", async (_reason, ocrScannedPdf) => {
    const result = await extractFile({
      buffer: fixture("mixed.pdf"),
      filename: "mixed.pdf",
      mediaType: "application/pdf",
      ocrScannedPdf,
    });
    expect(result.text).toBe("Invoice total: 42\n\n[page 2: no text recognized]");
  });

  it("rejects a scan when recognition finds no text", async () => {
    await expect(
      extractFile({
        buffer: fixture("scan.pdf"),
        filename: "scan.pdf",
        mediaType: "application/pdf",
        ocrScannedPdf: async () => new Map(),
      }),
    ).rejects.toThrow("No readable text recognized");
  });
});
