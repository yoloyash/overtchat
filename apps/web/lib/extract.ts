import "server-only";
import { posix } from "node:path";
import { promisify } from "node:util";
import { inflateRaw } from "node:zlib";
import { DOMParser } from "linkedom";

type XmlDocument = ReturnType<InstanceType<typeof DOMParser>["parseFromString"]>;
type XmlElement = XmlDocument["documentElement"];

export const MAX_BYTES_IMAGE = 20 * 1024 * 1024;
export const MAX_BYTES_DOC = 15 * 1024 * 1024;
export const MAX_BYTES_TEXT = 5 * 1024 * 1024;

// Conversations include a model-sized prefix and read the rest on demand, so
// keep the text of any accepted text file whole.
const MAX_EXTRACTED_CHARS = 5_000_000;

export type UploadCategory = "image" | "document" | "text" | "spreadsheet";

export interface ExtractResult {
  category: UploadCategory;
  mediaType: string;
  text: string | null;
  pageCount: number | null;
  truncated: boolean;
}

export class ExtractionError extends Error {
  constructor(
    message: string,
    readonly status: 415 | 422 = 422,
  ) {
    super(message);
  }
}

const DOCX_TYPE =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const XLSX_TYPE =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const PPTX_TYPE =
  "application/vnd.openxmlformats-officedocument.presentationml.presentation";

const IMAGE_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
]);

// Extensions we accept as plain text, even when the browser ships an unknown
// or octet-stream MIME. Mirrors LibreChat's codeTypeMapping, trimmed.
const CODE_EXTENSIONS = new Set([
  "txt", "md", "markdown", "rst", "log", "tsv",
  "json", "jsonc", "json5", "yaml", "yml", "toml", "xml", "ini", "env",
  "html", "htm", "css", "scss", "sass", "less",
  "js", "jsx", "mjs", "cjs", "ts", "tsx",
  "py", "pyw", "rb", "php", "go", "rs", "java", "kt", "kts", "scala",
  "c", "h", "cc", "cpp", "hpp", "cs", "m", "mm", "swift",
  "sh", "bash", "zsh", "fish", "ps1", "bat", "cmd",
  "sql", "graphql", "gql", "proto",
  "dockerfile", "makefile", "cmake", "gradle",
  "vue", "svelte", "astro", "tex", "bib",
  "dart", "lua", "r", "jl", "ex", "exs", "erl", "elm", "clj", "hs", "nim", "zig",
]);

export async function extractFile(input: {
  buffer: Buffer;
  filename: string;
  mediaType: string;
}): Promise<ExtractResult> {
  const { buffer, filename, mediaType } = input;
  const lower = filename.toLowerCase();
  const ext = lower.includes(".") ? lower.slice(lower.lastIndexOf(".") + 1) : lower;

  if (IMAGE_TYPES.has(mediaType)) {
    return { category: "image", mediaType, text: null, pageCount: null, truncated: false };
  }

  if (mediaType === "application/pdf") {
    const { text, pageCount } = await readPdf(buffer);
    return finalize("document", mediaType, text, pageCount);
  }

  if (mediaType === DOCX_TYPE || ext === "docx") {
    const text = await readDocx(buffer);
    return finalize("document", DOCX_TYPE, text, null);
  }

  if (mediaType === XLSX_TYPE || mediaType === "application/vnd.ms-excel" || ext === "xlsx" || ext === "xls") {
    const text = await readSpreadsheet(buffer);
    return finalize("spreadsheet", XLSX_TYPE, text, null);
  }

  if (mediaType === PPTX_TYPE || ext === "pptx") {
    const text = await readPptx(buffer);
    return finalize("document", PPTX_TYPE, text, null);
  }

  if (mediaType === "text/csv" || ext === "csv") {
    return finalize("spreadsheet", "text/csv", readUtf8(buffer), null);
  }

  if (mediaType.startsWith("text/") || CODE_EXTENSIONS.has(ext) || ext === "dockerfile" || ext === "makefile") {
    return finalize("text", mediaType.startsWith("text/") ? mediaType : "text/plain", readUtf8(buffer), null);
  }

  throw new ExtractionError(`Unsupported file type: ${mediaType || filename}`, 415);
}

function finalize(
  category: UploadCategory,
  mediaType: string,
  text: string,
  pageCount: number | null,
): ExtractResult {
  if (text.length <= MAX_EXTRACTED_CHARS) {
    return { category, mediaType, text, pageCount, truncated: false };
  }
  const head = text.slice(0, MAX_EXTRACTED_CHARS);
  const omitted = text.length - MAX_EXTRACTED_CHARS;
  return {
    category,
    mediaType,
    text: `${head}\n\n[truncated: ${omitted} more characters omitted]`,
    pageCount,
    truncated: true,
  };
}

async function readPdf(buffer: Buffer): Promise<{ text: string; pageCount: number }> {
  const { extractText, getDocumentProxy } = await import("unpdf");
  let pdf;
  try {
    pdf = await getDocumentProxy(new Uint8Array(buffer));
  } catch (err) {
    if ((err as { name?: string })?.name === "PasswordException") {
      throw new ExtractionError("This PDF is password-protected.", 422);
    }
    throw new ExtractionError(`Failed to read PDF: ${(err as Error).message}`, 422);
  }
  const { text, totalPages } = await extractText(pdf, { mergePages: true });
  const body = (Array.isArray(text) ? text.join("\n\n") : text).trim();
  if (!body) {
    throw new ExtractionError(
      "No text extracted — this looks like a scanned PDF. OCR is not supported.",
      422,
    );
  }
  return { text: body, pageCount: totalPages };
}

async function readDocx(buffer: Buffer): Promise<string> {
  assertSafeZipSize(buffer, 100 * 1024 * 1024, "DOCX");
  const mammoth = await import("mammoth");
  const { value } = await mammoth.extractRawText({ buffer });
  const text = value.trim();
  if (!text) throw new ExtractionError("No text extracted from DOCX.", 422);
  return text;
}

const ZIP_EOCD_SIG = 0x06054b50;
const ZIP_CD_SIG = 0x02014b50;
const ZIP_LOCAL_SIG = 0x04034b50;

/** Finds the End Of Central Directory record, present once at the end of any ZIP. */
function findZipEndOfCentralDirectory(buf: Buffer, kind: string): number {
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === ZIP_EOCD_SIG) return i;
  }
  throw new ExtractionError(`Not a valid ${kind} archive.`, 422);
}

// Guards against zip bombs: a 1MB DOCX or XLSX can decompress to 1GB+ and
// blow the Node heap inside its parser. Scans the ZIP central directory for
// declared uncompressed sizes without decompressing anything.
function assertSafeZipSize(buf: Buffer, maxBytes: number, kind: string): void {
  const eocd = findZipEndOfCentralDirectory(buf, kind);
  const numEntries = buf.readUInt16LE(eocd + 10);
  const cdOffset = buf.readUInt32LE(eocd + 16);

  let pos = cdOffset;
  let total = 0;
  for (let i = 0; i < numEntries; i++) {
    if (buf.readUInt32LE(pos) !== ZIP_CD_SIG) {
      throw new ExtractionError(`Corrupt ${kind} archive.`, 422);
    }
    const uncompressed = buf.readUInt32LE(pos + 24);
    total += uncompressed;
    if (total > maxBytes) {
      throw new ExtractionError(
        `${kind} decompresses to an unsafe size.`,
        422,
      );
    }
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    pos += 46 + nameLen + extraLen + commentLen;
  }
}

interface ZipCentralEntry {
  method: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}

function pptxEntries(buf: Buffer): Map<string, ZipCentralEntry> {
  const eocd = findZipEndOfCentralDirectory(buf, "PPTX");
  const numEntries = buf.readUInt16LE(eocd + 10);
  let pos = buf.readUInt32LE(eocd + 16);
  let total = 0;
  const entries = new Map<string, ZipCentralEntry>();
  for (let i = 0; i < numEntries; i++) {
    if (pos + 46 > eocd || buf.readUInt32LE(pos) !== ZIP_CD_SIG) {
      throw new ExtractionError("Corrupt PPTX archive.");
    }
    const method = buf.readUInt16LE(pos + 10);
    const compressedSize = buf.readUInt32LE(pos + 20);
    const uncompressedSize = buf.readUInt32LE(pos + 24);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localHeaderOffset = buf.readUInt32LE(pos + 42);
    const nameStart = pos + 46;
    const nameEnd = nameStart + nameLen;
    pos = nameEnd + extraLen + commentLen;
    if (pos > eocd) throw new ExtractionError("Corrupt PPTX archive.");
    total += uncompressedSize;
    if (total > 100 * 1024 * 1024) {
      throw new ExtractionError("PPTX decompresses to an unsafe size.");
    }
    const name = buf.toString("utf8", nameStart, nameEnd);
    if (entries.has(name)) throw new ExtractionError("Corrupt PPTX archive.");
    entries.set(name, { method, compressedSize, uncompressedSize, localHeaderOffset });
  }
  return entries;
}

const inflateZipEntry = promisify(inflateRaw);

async function readPptxXml(buf: Buffer, entry: ZipCentralEntry): Promise<XmlDocument> {
  if (entry.uncompressedSize > 8 * 1024 * 1024) {
    throw new ExtractionError("PPTX contains an oversized XML part.");
  }
  const pos = entry.localHeaderOffset;
  if (pos + 30 > buf.length || buf.readUInt32LE(pos) !== ZIP_LOCAL_SIG) {
    throw new ExtractionError("Corrupt PPTX archive.");
  }
  const nameLen = buf.readUInt16LE(pos + 26);
  const extraLen = buf.readUInt16LE(pos + 28);
  const dataStart = pos + 30 + nameLen + extraLen;
  const dataEnd = dataStart + entry.compressedSize;
  if (dataEnd > buf.length) throw new ExtractionError("Corrupt PPTX archive.");
  if (entry.method !== 0 && entry.method !== 8) {
    throw new ExtractionError("Unsupported PPTX compression method.");
  }
  const data = buf.subarray(dataStart, dataEnd);
  let xml: Buffer;
  try {
    xml = entry.method === 0
      ? data
      : await inflateZipEntry(data, { maxOutputLength: Math.max(1, entry.uncompressedSize) });
  } catch {
    throw new ExtractionError("Corrupt PPTX archive.");
  }
  if (xml.length !== entry.uncompressedSize) {
    throw new ExtractionError("Corrupt PPTX archive.");
  }
  const document = new DOMParser().parseFromString(xml.toString("utf8"), "text/xml");
  if (!document.documentElement) throw new ExtractionError("Invalid PPTX XML.");
  return document;
}

async function readSpreadsheet(buffer: Buffer): Promise<string> {
  // XLSX is a zip; the older XLS format is not.
  if (buffer.subarray(0, 2).toString("latin1") === "PK") {
    assertSafeZipSize(buffer, 100 * 1024 * 1024, "XLSX");
  }
  const XLSX = await import("xlsx");
  const wb = XLSX.read(buffer, { type: "buffer" });
  const parts: string[] = [];
  for (const name of wb.SheetNames) {
    const sheet = wb.Sheets[name];
    if (!sheet) continue;
    const csv = XLSX.utils.sheet_to_csv(sheet).trim();
    if (csv) parts.push(`# Sheet: ${name}\n${csv}`);
  }
  const text = parts.join("\n\n").trim();
  if (!text) throw new ExtractionError("Spreadsheet has no readable cells.", 422);
  return text;
}

async function readPptx(buffer: Buffer): Promise<string> {
  const entries = pptxEntries(buffer);
  const presentation = entries.get("ppt/presentation.xml");
  const relationships = entries.get("ppt/_rels/presentation.xml.rels");
  if (!presentation || !relationships) {
    throw new ExtractionError("Invalid PPTX presentation.");
  }

  const rels = await readPptxXml(buffer, relationships);
  const targets = new Map<string, string>();
  for (const rel of Array.from(rels.documentElement.children) as XmlElement[]) {
    const id = rel.getAttribute("Id");
    const target = rel.getAttribute("Target");
    if (
      id && target &&
      xmlName(rel) === "Relationship" &&
      rel.getAttribute("Type")?.endsWith("/slide") &&
      rel.getAttribute("TargetMode") !== "External"
    ) {
      const path = target.startsWith("/")
        ? posix.normalize(target).slice(1)
        : posix.join("ppt", target);
      targets.set(id, path);
    }
  }

  const deck = await readPptxXml(buffer, presentation);
  const slideList = (Array.from(deck.documentElement.children) as XmlElement[]).find(
    (element) => xmlName(element) === "sldIdLst",
  );
  if (!slideList?.children.length) throw new ExtractionError("No slides found in PPTX.");

  const slides: string[] = [];
  const seen = new Set<string>();
  const slideIds = Array.from(slideList.children) as XmlElement[];
  for (const [index, slide] of slideIds.entries()) {
    if (xmlName(slide) !== "sldId") continue;
    const id = (Array.from(slide.attributes) as Array<{ name: string; value: string }>).find(
      (attr) => attr.name.endsWith(":id"),
    )?.value;
    const path = id && targets.get(id);
    const entry = path && entries.get(path);
    if (!path || !entry || seen.has(path)) {
      throw new ExtractionError("Invalid slide reference in PPTX.");
    }
    seen.add(path);
    const body = slideText(await readPptxXml(buffer, entry));
    if (body) slides.push(`# Slide ${index + 1}\n${body}`);
  }
  if (!seen.size) throw new ExtractionError("No slides found in PPTX.");
  // Image-only decks still need their original bytes for preview and editing.
  return slides.join("\n\n");
}

function xmlName(element: XmlElement): string {
  return element.localName.split(":").at(-1) ?? "";
}

function slideText(xml: XmlDocument): string {
  const paragraphs: string[] = [];
  for (const paragraph of xml.querySelectorAll("*")) {
    if (xmlName(paragraph) !== "p") continue;
    const line = (Array.from(paragraph.children) as XmlElement[]).map((child) => {
      const name = xmlName(child);
      if (name === "br") return "\n";
      if (name !== "r" && name !== "fld") return "";
      const run = (Array.from(child.children) as XmlElement[]).find(
        (candidate) => xmlName(candidate) === "t",
      );
      return run?.textContent ?? "";
    }).join("");
    if (line.trim()) paragraphs.push(line);
  }
  return paragraphs.join("\n").trim();
}

function readUtf8(buffer: Buffer): string {
  const text = buffer.toString("utf8").trim();
  if (!text) throw new ExtractionError("File is empty.", 422);
  return text;
}
