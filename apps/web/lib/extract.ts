import "server-only";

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
  ocrScannedPdf?: (buffer: Buffer, pages: number[]) => Promise<Map<number, string>>;
}): Promise<ExtractResult> {
  const { buffer, filename, mediaType, ocrScannedPdf } = input;
  const lower = filename.toLowerCase();
  const ext = lower.includes(".") ? lower.slice(lower.lastIndexOf(".") + 1) : lower;

  if (IMAGE_TYPES.has(mediaType)) {
    return { category: "image", mediaType, text: null, pageCount: null, truncated: false };
  }

  if (mediaType === "application/pdf") {
    const { pages, pageCount } = await readPdf(buffer);
    const emptyPages = pages.reduce<number[]>((acc, text, index) => {
      if (!text) acc.push(index + 1);
      return acc;
    }, []);

    let body: string;
    if (emptyPages.length === 0) {
      // Matches the previous mergePages:true output exactly, so ordinary
      // text PDFs are unaffected by the per-page extraction below.
      body = pages.join("\n").replace(/\s+/g, " ").trim();
    } else {
      const recognized = await ocrScannedPdf?.(buffer, emptyPages);
      if (!recognized || recognized.size === 0) {
        throw new ExtractionError(
          emptyPages.length === pages.length
            ? "No text extracted — this looks like a scanned PDF. OCR is not supported."
            : "This PDF has pages with no text layer and none could be recognized. OCR is not supported.",
        );
      }
      body = pages
        .map((text, index) => {
          const pageNumber = index + 1;
          if (text) return text;
          return recognized.get(pageNumber) ?? `[page ${pageNumber}: no text recognized]`;
        })
        .join("\n\n")
        .trim();
    }

    if (!body) {
      throw new ExtractionError("No text extracted — this looks like a scanned PDF. OCR is not supported.");
    }
    return finalize("document", mediaType, body, pageCount);
  }

  if (mediaType === DOCX_TYPE || ext === "docx") {
    const text = await readDocx(buffer);
    return finalize("document", DOCX_TYPE, text, null);
  }

  if (mediaType === XLSX_TYPE || mediaType === "application/vnd.ms-excel" || ext === "xlsx" || ext === "xls") {
    const text = await readSpreadsheet(buffer);
    return finalize("spreadsheet", XLSX_TYPE, text, null);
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

async function readPdf(buffer: Buffer): Promise<{ pages: string[]; pageCount: number }> {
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
  try {
    const { text, totalPages } = await extractText(pdf, { mergePages: false });
    const pages = (Array.isArray(text) ? text : [text]).map((page) => page.trim());
    return { pages, pageCount: totalPages };
  } finally {
    await pdf.destroy();
  }
}

async function readDocx(buffer: Buffer): Promise<string> {
  assertSafeZipSize(buffer, 100 * 1024 * 1024, "DOCX");
  const mammoth = await import("mammoth");
  const { value } = await mammoth.extractRawText({ buffer });
  const text = value.trim();
  if (!text) throw new ExtractionError("No text extracted from DOCX.", 422);
  return text;
}

// Guards against zip bombs: a 1MB DOCX or XLSX can decompress to 1GB+ and
// blow the Node heap inside its parser. Scans the ZIP central directory for
// declared uncompressed sizes without decompressing anything.
function assertSafeZipSize(buf: Buffer, maxBytes: number, kind: string): void {
  const EOCD_SIG = 0x06054b50;
  const CD_SIG = 0x02014b50;
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === EOCD_SIG) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new ExtractionError(`Not a valid ${kind} archive.`, 422);

  const numEntries = buf.readUInt16LE(eocd + 10);
  const cdOffset = buf.readUInt32LE(eocd + 16);

  let pos = cdOffset;
  let total = 0;
  for (let i = 0; i < numEntries; i++) {
    if (buf.readUInt32LE(pos) !== CD_SIG) {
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

function readUtf8(buffer: Buffer): string {
  const text = buffer.toString("utf8").trim();
  if (!text) throw new ExtractionError("File is empty.", 422);
  return text;
}
