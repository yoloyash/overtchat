import type { ResolvedSharePayload, SharePayload } from "expo-sharing";
import type { PickedFile } from "./useAttachments";

/** What another app shared with OvertChat, as a new chat takes it. */
export interface SharedContent {
  files: PickedFile[];
  /** Shared text and links, for the message box. */
  text: string;
  /** Shared files the server does not read. */
  refused: number;
}

/** A shared payload, resolved or not. */
export type SharedPayload = SharePayload &
  Partial<
    Pick<ResolvedSharePayload, "contentUri" | "contentMimeType" | "originalName">
  >;

// What `/api/uploads` reads, as the composer's pickers offer it.
const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);
const DOCUMENT_TYPES = new Set([
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
]);

export function canAttachSharedType(mimeType: string): boolean {
  const type = mimeType.toLowerCase();
  return IMAGE_TYPES.has(type) || DOCUMENT_TYPES.has(type) || type.startsWith("text/");
}

const EXTENSIONS: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
  "application/pdf": "pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "application/vnd.ms-excel": "xls",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx",
};

/**
 * The name a shared file is kept and uploaded under. An upload takes its name
 * and its type from the file's own name, and Android reads no type from a
 * name with a space, an accent or another script in it. So the name is cut
 * down to plain letters, as the pickers name their copies, and a name without
 * an extension gets the one its type calls for.
 */
export function sharedFileName(
  name: string | null | undefined,
  mimeType: string,
): string {
  const plain = (name ?? "").replace(/[^A-Za-z0-9._-]+/g, "_");
  const dot = plain.lastIndexOf(".");
  const stem = (dot > 0 ? plain.slice(0, dot) : plain).replace(/^[._]+|[._]+$/g, "");
  const type = mimeType.toLowerCase();
  const extension =
    (dot > 0 ? plain.slice(dot + 1).replace(/_/g, "") : "") ||
    EXTENSIONS[type] ||
    (type.startsWith("text/") ? "txt" : "");
  const kept = /[A-Za-z0-9]/.test(stem) ? stem : "file";
  return extension ? `${kept}.${extension}` : kept;
}

/** A shared file arrives as a URI; shared text and links arrive as themselves. */
export function isSharedFile(payload: SharePayload): boolean {
  return /^(content|file):\/\//i.test(payload.value ?? "");
}

/**
 * Splits what was shared into files to upload and text for the message box.
 * Files must be resolved first: the resolved payload carries a readable copy
 * and the file's name.
 */
export function sharedContent(payloads: readonly SharedPayload[]): SharedContent {
  const files: PickedFile[] = [];
  const texts: string[] = [];
  let refused = 0;
  for (const payload of payloads) {
    if (!isSharedFile(payload)) {
      const text = payload.value?.trim();
      if (text) texts.push(text);
      continue;
    }
    const type = payload.contentMimeType ?? payload.mimeType ?? "";
    if (!payload.contentUri || !canAttachSharedType(type)) {
      refused += 1;
      continue;
    }
    files.push({
      uri: payload.contentUri,
      name: payload.originalName || "file",
      type,
    });
  }
  return { files, text: texts.join("\n\n"), refused };
}

/** Android opens the app with `<scheme>://expo-sharing` for a share. */
export function isSharePath(path: string | null | undefined): boolean {
  return /^[a-z][a-z0-9+.-]*:\/\/expo-sharing(?:[/?#]|$)/i.test(path ?? "");
}

// A share announced by the system link, until `useSharedContent` takes it.
let announced = false;
const listeners = new Set<() => void>();

export function announceShare() {
  announced = true;
  for (const listener of listeners) listener();
}

/** Whether a share was announced since the last call. */
export function takeShareAnnouncement(): boolean {
  const was = announced;
  announced = false;
  return was;
}

export function onShareAnnounced(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

// Shared content waits here for the new chat it opens.
const held = new Map<string, SharedContent>();

export function holdSharedContent(chatId: string, content: SharedContent) {
  held.set(chatId, content);
}

export function heldSharedContent(chatId: string): SharedContent | undefined {
  return held.get(chatId);
}

/** Hands the content over once; a second call returns nothing. */
export function releaseSharedContent(chatId: string): SharedContent | undefined {
  const content = held.get(chatId);
  held.delete(chatId);
  return content;
}
