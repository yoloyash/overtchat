import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { extractFile } from "./extract";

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
        return "recognized";
      },
    });

    expect(result.text).toBe("Selectable text");
    expect(result.pageCount).toBe(1);
    expect(calls).toBe(0);
  });

  it("recognizes a scan through the callback", async () => {
    let pages = 0;
    const result = await extractFile({
      buffer: fixture("scan.pdf"),
      filename: "scan.pdf",
      mediaType: "application/pdf",
      ocrScannedPdf: async (_buffer, pageCount) => {
        pages = pageCount;
        return "Quarterly report\n\nSchöne Grüße aus Köln";
      },
    });

    expect(result.text).toBe("Quarterly report\n\nSchöne Grüße aus Köln");
    expect(result.pageCount).toBe(2);
    expect(pages).toBe(2);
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

  it("rejects a scan when recognition finds no text", async () => {
    await expect(
      extractFile({
        buffer: fixture("scan.pdf"),
        filename: "scan.pdf",
        mediaType: "application/pdf",
        ocrScannedPdf: async () => "   ",
      }),
    ).rejects.toThrow("OCR is not supported.");
  });
});
