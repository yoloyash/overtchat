import type { UploadCategory } from "@/lib/api";
import type { TFunction } from "i18next";

export type AttachmentCategory = UploadCategory;

export interface AttachmentMeta {
  category?: AttachmentCategory;
  size?: number;
  pageCount?: number | null;
  truncated?: boolean;
  /** Local file URI from the picker; used for instant preview before/after upload. */
  localUri?: string;
}

/** Document types the file picker offers; the server can read each of them. */
export const DOCUMENT_PICKER_TYPES = [
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-excel",
  "text/*",
] as const;

/**
 * Extensions a picked file might carry with no usable MIME type. Mirrors the
 * extensions `apps/web/lib/chat/attachments.ts` offers, plus `txt`, since a
 * plain-text file is otherwise covered there by its `text/*` MIME type.
 */
const READABLE_EXTENSIONS = new Set([
  "pdf", "docx", "xlsx", "xls",
  "txt", "md", "csv", "json", "yaml", "yml", "toml",
  "py", "js", "ts", "tsx", "jsx", "go", "rs", "java", "c", "cpp", "h", "sh", "sql",
]);
const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "webp"]);
const GENERIC_MIME_TYPES = new Set([
  "application/octet-stream",
  "binary/octet-stream",
]);

function fileExtension(filename: string | undefined): string {
  const name = filename?.toLowerCase() ?? "";
  return name.includes(".") ? name.slice(name.lastIndexOf(".") + 1) : "";
}

/**
 * Whether a picked file has one of the picker's types. Some Android pickers
 * ignore the type filter, and some report no MIME type at all, so a choice is
 * checked before it is uploaded. A missing or generic MIME type falls back to
 * the file extension; the server still validates the contents.
 */
export function matchesPickerType(
  mimeType: string | undefined,
  types: readonly string[],
  filename?: string,
): boolean {
  const normalized = mimeType?.split(";", 1)[0].trim().toLowerCase();
  if (!normalized || GENERIC_MIME_TYPES.has(normalized)) {
    const extension = fileExtension(filename);
    return (
      READABLE_EXTENSIONS.has(extension) ||
      (types.includes("image/*") && IMAGE_EXTENSIONS.has(extension))
    );
  }
  return types.some((type) =>
    type.endsWith("/*")
      ? normalized.startsWith(type.slice(0, -1))
      : normalized === type,
  );
}

export function formatSize(bytes: number, t: TFunction): string {
  if (bytes < 1024) return t("chat.files.sizeBytes", { size: bytes });
  if (bytes < 1024 * 1024) {
    return t("chat.files.sizeKb", { size: (bytes / 1024).toFixed(1) });
  }
  return t("chat.files.sizeMb", {
    size: (bytes / 1024 / 1024).toFixed(1),
  });
}

export function humanMediaLabel(
  mediaType: string | undefined,
  t: TFunction,
): string {
  if (!mediaType) return t("chat.files.media.file");
  if (mediaType === "application/pdf") return "PDF";
  if (mediaType.includes("wordprocessingml")) {
    return t("chat.files.media.word");
  }
  if (mediaType.includes("spreadsheetml")) {
    return t("chat.files.media.excel");
  }
  if (mediaType.includes("presentationml")) {
    return t("chat.files.media.powerpoint");
  }
  if (mediaType === "text/csv") return "CSV";
  if (mediaType === "application/json") return "JSON";
  if (mediaType === "application/zip") return t("chat.files.media.zip");
  if (mediaType === "application/octet-stream") {
    return t("chat.files.media.file");
  }
  if (mediaType.startsWith("image/")) {
    return t("chat.files.media.imageType", {
      type: mediaType.slice(6).replace(/\+xml$/, "").toUpperCase(),
    });
  }
  if (mediaType.startsWith("text/"))
    return mediaType.replace(/^text\/(x-)?/, "").toUpperCase();
  return mediaType;
}
