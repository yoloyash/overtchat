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

function presentation(
  slides: Record<string, string>,
  order = Object.keys(slides),
  extraParts: Record<string, string> = {},
): Buffer {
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
    ...Object.fromEntries(
      Object.entries(extraParts).map(([path, text]) => [path, strToU8(text)]),
    ),
  }));
}

const NS =
  'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';

/** A slide whose shape tree is given as markup. */
function slideWith(tree: string, attributes = ""): string {
  return `<p:sld ${NS} ${attributes}><p:cSld><p:spTree>${tree}</p:spTree></p:cSld></p:sld>`;
}

function textShape(...lines: string[]): string {
  const paragraphs = lines.map((line) => `<a:p><a:r><a:t>${line}</a:t></a:r></a:p>`).join("");
  return `<p:sp><p:txBody>${paragraphs}</p:txBody></p:sp>`;
}

/** Rewrites the size every archive entry declares, leaving its data as it is. */
function declareEntrySize(archive: Buffer, from: number, to: number): Buffer {
  const copy = Buffer.from(archive);
  for (let i = 0; i + 28 <= copy.length; i++) {
    const signature = copy.readUInt32LE(i);
    if (signature === 0x04034b50 && copy.readUInt32LE(i + 22) === from) copy.writeUInt32LE(to, i + 22);
    if (signature === 0x02014b50 && copy.readUInt32LE(i + 24) === from) copy.writeUInt32LE(to, i + 24);
  }
  return copy;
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

  it("accepts a presentation without text and says so, for editing where code runs", async () => {
    const buffer = presentation({ "slide1.xml": slideXml(" "), "slide2.xml": slideXml() });
    await expect(
      extractFile({ buffer, filename: "photos.pptx", mediaType: PPTX_TYPE }),
    ).resolves.toMatchObject({
      category: "document",
      mediaType: PPTX_TYPE,
      text: "[No text could be read from the 2 slides of this presentation.]",
    });
  });

  it("keeps a table's rows together and puts speaker notes under their slide", async () => {
    const relationshipNs = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
    const cell = (text: string) => `<a:tc><a:txBody><a:p><a:r><a:t>${text}</a:t></a:r></a:p></a:txBody></a:tc>`;
    const table = `<p:graphicFrame><a:graphic><a:graphicData><a:tbl>
      <a:tr>${cell("Region")}${cell("Q3")}</a:tr>
      <a:tr>${cell("EMEA")}${cell("1.4M")}</a:tr>
    </a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
    const notes = `<p:notes ${NS}><p:cSld><p:spTree>
      <p:sp><p:nvSpPr><p:nvPr><p:ph type="sldNum"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:fld><a:t>7</a:t></a:fld></a:p></p:txBody></p:sp>
      <p:sp><p:nvSpPr><p:nvPr><p:ph type="body"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>Pause here for questions.</a:t></a:r></a:p></p:txBody></p:sp>
    </p:spTree></p:cSld></p:notes>`;
    const buffer = presentation(
      {
        "slide1.xml": slideWith(`${textShape("Cost by region")}${table}`),
        "slide2.xml": slideWith(textShape("No notes here")),
      },
      undefined,
      {
        "ppt/slides/_rels/slide1.xml.rels": `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId2" Type="${relationshipNs}/notesSlide" Target="../notesSlides/notesSlide1.xml"/></Relationships>`,
        "ppt/notesSlides/notesSlide1.xml": notes,
      },
    );

    const result = await extractFile({ buffer, filename: "deck.pptx", mediaType: PPTX_TYPE });

    expect(result.text).toBe(
      [
        "# Slide 1\nCost by region\nRegion\tQ3\nEMEA\t1.4M\n\n## Notes\nPause here for questions.",
        "# Slide 2\nNo notes here",
      ].join("\n\n"),
    );
  });

  it("reads a shape saved in two forms once, and marks a hidden slide", async () => {
    const shape = textShape("Saved twice");
    const buffer = presentation({
      "slide1.xml": slideWith(
        `<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><mc:Choice Requires="a14">${shape}</mc:Choice><mc:Fallback>${shape}</mc:Fallback></mc:AlternateContent>`,
        'show="0"',
      ),
    });

    const result = await extractFile({ buffer, filename: "deck.pptx", mediaType: PPTX_TYPE });

    expect(result.text).toBe("# Slide 1 (hidden)\nSaved twice");
  });

  it("stops at a slide that inflates past the size it declares", async () => {
    // 4 MB of text that the archive claims is 1 KB: the shape of a zip bomb.
    const size = 4 * 1024 * 1024;
    const filler = "x".repeat(size - slideXml("").length);
    const slide = slideXml(filler);
    expect(slide.length).toBe(size);
    const buffer = declareEntrySize(presentation({ "slide1.xml": slide }), size, 1024);

    await expect(
      extractFile({ buffer, filename: "bomb.pptx", mediaType: PPTX_TYPE }),
    ).rejects.toThrow("Corrupt PPTX archive.");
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
