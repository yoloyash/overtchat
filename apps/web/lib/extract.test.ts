import { strToU8, zipSync } from "fflate";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { ExtractionError, extractFile } from "@/lib/extract";

const PPTX_TYPE =
  "application/vnd.openxmlformats-officedocument.presentationml.presentation";

function slideXml(...lines: string[]): string {
  const paragraphs = lines
    .map((line) => `<a:p><a:r><a:t>${line}</a:t></a:r></a:p>`)
    .join("");
  return `<?xml version="1.0"?>
    <p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
      xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
      <p:cSld><p:spTree><p:sp><p:txBody>${paragraphs}</p:txBody></p:sp></p:spTree></p:cSld>
    </p:sld>`;
}

function presentation(slides: Record<string, string>, order = Object.keys(slides)): Buffer {
  const relationshipNs = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const ids = order.map((_, index) => `<p:sldId id="${256 + index}" r:id="rId${index + 1}"/>`);
  const rels = order.map(
    (name, index) => `<Relationship Id="rId${index + 1}" Type="${relationshipNs}/slide" Target="slides/${name}"/>`,
  );
  return Buffer.from(zipSync({
    "ppt/presentation.xml": strToU8(`<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="${relationshipNs}">
      <p:sldIdLst>${ids.join("")}</p:sldIdLst>
    </p:presentation>`),
    "ppt/_rels/presentation.xml.rels": strToU8(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join("")}</Relationships>`),
    ...Object.fromEntries(
      Object.entries(slides).map(([name, text]) => [`ppt/slides/${name}`, strToU8(text)]),
    ),
  }));
}

describe("extractFile (PPTX)", () => {
  it("reads slides in presentation order, decoding entities", async () => {
    const buffer = presentation({
      "slide2.xml": slideXml("Second slide"),
      "slide10.xml": slideXml("Tenth slide"),
      "slide1.xml": slideXml("Hello", "Tom &amp;amp; Jerry &lt;3&gt; &#x1F44B;"),
      "orphan.xml": slideXml("Unreferenced slide"),
    }, ["slide10.xml", "slide1.xml", "slide2.xml"]);

    const result = await extractFile({
      buffer,
      filename: "deck.pptx",
      mediaType: PPTX_TYPE,
    });

    expect(result.category).toBe("document");
    expect(result.mediaType).toBe(PPTX_TYPE);
    expect(result.text).toBe(
      [
        "# Slide 1\nTenth slide",
        "# Slide 2\nHello\nTom &amp; Jerry <3> 👋",
        "# Slide 3\nSecond slide",
      ].join("\n\n"),
    );
  });

  it("is also recognized by extension when the browser sends a generic MIME type", async () => {
    const buffer = presentation({ "slide1.xml": slideXml("Only slide") });
    const result = await extractFile({
      buffer,
      filename: "deck.pptx",
      mediaType: "application/octet-stream",
    });
    expect(result.text).toBe("# Slide 1\nOnly slide");
  });

  it("rejects a PPTX with no slides", async () => {
    const buffer = presentation({});
    await expect(
      extractFile({ buffer, filename: "empty.pptx", mediaType: PPTX_TYPE }),
    ).rejects.toThrow("No slides found in PPTX.");
  });

  it("accepts a presentation without text for preview and editing", async () => {
    const buffer = presentation({ "slide1.xml": slideXml(" ") });
    await expect(
      extractFile({ buffer, filename: "empty.pptx", mediaType: PPTX_TYPE }),
    ).resolves.toMatchObject({ category: "document", mediaType: PPTX_TYPE, text: "" });
  });

  it("rejects a corrupt archive", async () => {
    await expect(
      extractFile({
        buffer: Buffer.from("not a zip"),
        filename: "deck.pptx",
        mediaType: PPTX_TYPE,
      }),
    ).rejects.toThrow(ExtractionError);
  });
});
