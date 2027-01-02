import "server-only";
import { tool, type UIMessage } from "ai";
import { z } from "zod";
import {
  collectDocumentVersions,
  CREATE_DOCUMENT_TOOL_NAME,
  DOCUMENT_TYPES,
  documentText,
  isDocumentOutput,
  MAX_DOCUMENT_LENGTH,
  READ_DOCUMENT_TOOL_NAME,
  UPDATE_DOCUMENT_TOOL_NAME,
  type DocumentEdit,
  type DocumentOutput,
  type DocumentType,
  type ReadDocumentOutput,
} from "@overtchat/shared";
import {
  type ChatFile,
  findChatFile,
  isDocumentFile,
  listChatFiles,
  readChunkTokens,
} from "@/lib/chat/chat-files";
import { normalizeOffset, rangeEnd } from "@/lib/chat/document-text";
import { getUpload } from "@/lib/db/uploads";

/** Exhaustive document-tool names in deterministic provider order. */
export const DOCUMENT_TOOL_ORDER = Object.freeze([
  CREATE_DOCUMENT_TOOL_NAME,
  UPDATE_DOCUMENT_TOOL_NAME,
  READ_DOCUMENT_TOOL_NAME,
] as const);

export const DOCUMENT_TOOL_PROMPT = `Documents:
Use create_document for substantial standalone content the user is likely to keep, revise, reuse or download: reports, articles, plans, letters, longer code files, web pages (html), SVG graphics and Mermaid diagrams. Answer ordinary questions, explanations and short snippets in chat instead.
Put the complete content in the document and do not repeat it in your reply; briefly say what you created or changed. Documents open beside the chat with version history, copy and download.
To change a document, call update_document with its id. Use edits with exact text from the latest version for targeted changes, or content to replace the whole document. Never create a new document to revise an existing one.
When a document's latest text is no longer in the conversation, read it with read_document before editing it.
To revise a text file the user attached, create a document from it with from_file, then update the document.`;

const MAX_TITLE_LENGTH = 120;
const MAX_EDITS = 50;
// A failed edit shows the model this much of the text it was matched against.
const MAX_HINT_LENGTH = 4_000;

const titleSchema = z
  .string()
  .trim()
  .min(1)
  .max(MAX_TITLE_LENGTH);

/**
 * Model-created documents. Versions live in the saved tool results of the
 * conversation, so edit, regenerate and import keep them consistent with the
 * messages that produced them.
 */
export function createDocumentTools({
  userId,
  messages,
  files = listChatFiles(messages),
  chunkTokens = readChunkTokens(undefined),
}: {
  userId: string;
  messages: readonly UIMessage[];
  /** The conversation's files when the caller already listed them. */
  files?: readonly ChatFile[];
  /** Tokens returned by one read_document call. */
  chunkTokens?: number;
}) {
  const latest = new Map<string, DocumentOutput>();
  // Every saved version's text, which the reads in history are replayed from.
  const texts = new Map<string, string>();
  const remember = (document: DocumentOutput) => {
    texts.set(versionKey(document.id, document.version), document.content);
    latest.set(document.id, document);
  };
  for (const [id, versions] of collectDocumentVersions(messages)) {
    for (const version of versions) {
      texts.set(versionKey(id, version.version), version.content);
    }
    const { title, type, language, version, content } = versions.at(-1)!;
    latest.set(id, {
      id,
      title,
      type,
      ...(language ? { language } : {}),
      version,
      content,
    });
  }
  // Parallel calls in one step apply in order instead of racing on a version.
  let queue: Promise<unknown> = Promise.resolve();
  function serialized<T>(operation: () => Promise<T> | T): Promise<T> {
    const next = queue.then(operation);
    queue = next.catch(() => undefined);
    return next;
  }

  function resolve(reference: string): DocumentOutput {
    const wanted = reference.trim();
    const lower = wanted.toLowerCase();
    const document =
      latest.get(wanted) ??
      [...latest.values()].find((entry) => entry.title.toLowerCase() === lower);
    if (!document) {
      const ids = [...latest.keys()];
      throw new Error(
        ids.length
          ? `No document has the id ${JSON.stringify(reference)}. Documents in this conversation: ${ids.map((id) => JSON.stringify(id)).join(", ")}.`
          : "This conversation has no documents yet. Use create_document first.",
      );
    }
    return document;
  }

  function uniqueId(title: string): string {
    const base =
      title
        .normalize("NFKD")
        .replace(/[̀-ͯ]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 48)
        .replace(/-+$/g, "") || "document";
    let id = base;
    for (let n = 2; latest.has(id); n++) id = `${base}-${n}`;
    return id;
  }

  async function fileText(reference: string): Promise<string> {
    const file = findChatFile(files, reference);
    if (!file || !isDocumentFile(file)) {
      const names = files.filter(isDocumentFile).map((entry) => entry.name);
      throw new Error(
        names.length
          ? `No text file named ${JSON.stringify(reference)} is attached to this conversation. Attached documents: ${names.map((name) => JSON.stringify(name)).join(", ")}.`
          : "No text files are attached to this conversation.",
      );
    }
    const row = await getUpload(file.uploadId, userId);
    if (!row || row.extractedText === null) {
      throw new Error(`${JSON.stringify(file.name)} is no longer available.`);
    }
    if (row.truncated) {
      throw new Error(
        `${JSON.stringify(file.name)} is longer than the extraction limit, so it cannot be copied into a document whole.`,
      );
    }
    return row.extractedText;
  }

  return Object.freeze({
    [CREATE_DOCUMENT_TOOL_NAME]: tool<
      {
        title: string;
        type: DocumentType;
        language?: string;
        content?: string;
        from_file?: string;
      },
      DocumentOutput,
      Record<string, never>
    >({
      description:
        "Create a document the user can view beside the chat, revise, and download. Provide the complete content, or from_file to start from an attached text file.",
      inputSchema: z.object({
        title: titleSchema.describe("Short, descriptive title"),
        type: z
          .enum(DOCUMENT_TYPES)
          .describe(
            "markdown for prose; code for source files (set language); html for a complete web page; svg; mermaid",
          ),
        language: z
          .string()
          .trim()
          .min(1)
          .max(40)
          .optional()
          .describe("Programming language, for code documents"),
        content: z
          .string()
          .max(MAX_DOCUMENT_LENGTH)
          .optional()
          .describe("The complete document"),
        from_file: z
          .string()
          .min(1)
          .optional()
          .describe(
            "Name of an attached text file to copy as the starting content, instead of content",
          ),
      }),
      execute: ({ title, type, language, content, from_file }) =>
        serialized(async () => {
          if ((content === undefined) === (from_file === undefined)) {
            throw new Error("Provide exactly one of content or from_file.");
          }
          const text = documentText(
            type,
            content ?? (await fileText(from_file!)),
          );
          if (text.length > MAX_DOCUMENT_LENGTH) {
            throw new Error(
              `Documents are limited to ${MAX_DOCUMENT_LENGTH} characters.`,
            );
          }
          const document: DocumentOutput = {
            id: uniqueId(title),
            title,
            type,
            ...(type === "code" && language ? { language } : {}),
            version: 1,
            content: text,
          };
          remember(document);
          return document;
        }),
      toModelOutput: ({ output }) =>
        isDocumentOutput(output)
          ? {
              type: "text",
              value: `Created document ${JSON.stringify(output.id)} (${JSON.stringify(output.title)}, version 1). It is shown beside the chat; use this id to update it.`,
            }
          : { type: "error-text", value: "This document is unavailable." },
    }),

    [UPDATE_DOCUMENT_TOOL_NAME]: tool<
      { id: string; title?: string; edits?: DocumentEdit[]; content?: string },
      DocumentOutput,
      Record<string, never>
    >({
      description:
        "Revise an existing document, creating its next version. Use edits to replace exact passages of the latest version, or content to replace the whole document. Optionally rename it with title.",
      inputSchema: z.object({
        id: z.string().trim().min(1).describe("The document's id"),
        title: titleSchema.optional().describe("A new title"),
        edits: z
          .array(
            z.object({
              find: z
                .string()
                .min(1)
                .describe(
                  "Exact text from the latest version; it must occur exactly once",
                ),
              replace: z.string().describe("Replacement text"),
            }),
          )
          .min(1)
          .max(MAX_EDITS)
          .optional()
          .describe("Replacements applied in order"),
        content: z
          .string()
          .max(MAX_DOCUMENT_LENGTH)
          .optional()
          .describe("The complete new document, replacing the old one"),
      }),
      execute: ({ id, title, edits, content }) =>
        serialized(() => {
          if (edits !== undefined && content !== undefined) {
            throw new Error("Provide edits or content, not both.");
          }
          if (edits === undefined && content === undefined && title === undefined) {
            throw new Error("Provide edits, content, or a new title.");
          }
          const current = resolve(id);
          // The model may copy citation anchors from text it wrote earlier.
          // The saved document has none, so edits are matched without them.
          const text = (value: string) => documentText(current.type, value);
          let next = content === undefined ? current.content : text(content);
          for (const [index, edit] of (edits ?? []).entries()) {
            next = applyEdit(
              next,
              { find: text(edit.find), replace: text(edit.replace) },
              index,
              current,
            );
          }
          if (next.length > MAX_DOCUMENT_LENGTH) {
            throw new Error(
              `Documents are limited to ${MAX_DOCUMENT_LENGTH} characters.`,
            );
          }
          const document: DocumentOutput = {
            ...current,
            ...(title ? { title } : {}),
            version: current.version + 1,
            content: next,
          };
          remember(document);
          return document;
        }),
      toModelOutput: ({ output }) =>
        isDocumentOutput(output)
          ? {
              type: "text",
              value: `Updated document ${JSON.stringify(output.id)} to version ${output.version}.`,
            }
          : { type: "error-text", value: "This document is unavailable." },
    }),

    [READ_DOCUMENT_TOOL_NAME]: tool<
      { id: string; offset?: number },
      ReadDocumentOutput,
      Record<string, never>
    >({
      description:
        "Read the latest version of a document in this conversation, starting at a character offset. Use it before editing a document whose current text is not in the conversation. Each call returns one chunk; when more text follows, the result gives the next offset.",
      inputSchema: z.object({
        id: z.string().trim().min(1).describe("The document's id"),
        offset: z
          .number()
          .int()
          .min(0)
          .optional()
          .describe(
            "Character offset to start reading from, as given by a previous read_document result or a failed edit. Defaults to 0.",
          ),
      }),
      execute: ({ id, offset = 0 }) =>
        serialized(() => {
          const { id: documentId, title, version, content } = resolve(id);
          if (offset > content.length) {
            throw new Error(
              `Offset ${offset} is past the end of ${JSON.stringify(documentId)}, which has ${content.length} characters.`,
            );
          }
          const start = normalizeOffset(content, offset);
          let end = rangeEnd(content, start, chunkTokens);
          if (end <= start && start < content.length) {
            end = normalizeOffset(content, start + 1_000);
          }
          return {
            id: documentId,
            title,
            version,
            offset: start,
            end,
            totalCharacters: content.length,
            ...(end < content.length ? { nextOffset: end } : {}),
          };
        }),
      toModelOutput: ({ output }) => {
        if (!isReadDocumentOutput(output)) {
          return {
            type: "error-text",
            value: "This document read is unavailable.",
          };
        }
        const content = texts.get(versionKey(output.id, output.version));
        if (content === undefined) {
          return {
            type: "error-text",
            value: `Version ${output.version} of ${JSON.stringify(output.id)} is no longer available.`,
          };
        }
        return {
          type: "text",
          value: formatRead(output, content.slice(output.offset, output.end)),
        };
      },
    }),
  });
}

function versionKey(id: string, version: number): string {
  return `${version}:${id}`;
}

function formatRead(output: ReadDocumentOutput, content: string): string {
  const ending =
    output.nextOffset !== undefined
      ? `More text follows. Continue with read_document offset ${output.nextOffset}.`
      : "End of document.";
  return `${JSON.stringify(output.id)}, version ${output.version}: characters ${output.offset} to ${output.end} of ${output.totalCharacters}.\n<content>\n${content}\n</content>\n${ending}`;
}

function isReadDocumentOutput(value: unknown): value is ReadDocumentOutput {
  if (!value || typeof value !== "object") return false;
  const output = value as Partial<ReadDocumentOutput>;
  return (
    typeof output.id === "string" &&
    typeof output.title === "string" &&
    Number.isInteger(output.version) &&
    Number.isInteger(output.offset) &&
    Number.isInteger(output.end) &&
    output.offset! >= 0 &&
    output.end! >= output.offset! &&
    typeof output.totalCharacters === "number"
  );
}

export type DocumentTools = ReturnType<typeof createDocumentTools>;

function applyEdit(
  content: string,
  edit: DocumentEdit,
  index: number,
  document: DocumentOutput,
): string {
  // Text that was only a citation anchor has nothing left to find.
  const first = edit.find ? content.indexOf(edit.find) : -1;
  const label = `Edit ${index + 1}`;
  if (first < 0) throw new Error(missMessage(content, edit, index, document));
  const second = content.indexOf(edit.find, first + 1);
  if (second >= 0) {
    let count = 2;
    for (
      let position = content.indexOf(edit.find, second + 1);
      position >= 0;
      position = content.indexOf(edit.find, position + 1)
    ) {
      count++;
    }
    throw new Error(
      `${label}: the find text occurs ${count} times in ${JSON.stringify(document.id)}. No edits were applied. Include surrounding text so it matches exactly once.`,
    );
  }
  return (
    content.slice(0, first) + edit.replace + content.slice(first + edit.find.length)
  );
}

/**
 * What a model is told when its find text matches nowhere: the text it most
 * likely meant, so the next attempt can copy it, or to read the document.
 * `content` is what the edit was matched against, which for a later edit of a
 * call is the saved version with the earlier edits applied.
 */
function missMessage(
  content: string,
  edit: DocumentEdit,
  index: number,
  document: DocumentOutput,
): string {
  const id = JSON.stringify(document.id);
  const message = [
    `Edit ${index + 1}: the find text does not occur in ${index ? `${id} after the earlier edits of this call` : id}. No edits were applied.`,
  ];
  if (edit.replace.trim().length >= 20 && content.includes(edit.replace)) {
    message.push(
      "The replacement text is already there, so this edit may already be applied.",
    );
  }
  const closest =
    content.length > MAX_HINT_LENGTH ? closestText(content, edit.find) : null;
  if (content.length <= MAX_HINT_LENGTH) {
    // Short enough to show whole.
    message.push(
      `Copy the find text exactly from the ${index ? "text at that point" : "latest version"}:\n<content>\n${content}\n</content>`,
    );
  } else if (closest) {
    // Offsets only mean something to read_document in the saved version.
    const where = index
      ? ""
      : `, at characters ${closest.start} to ${closest.end}`;
    message.push(
      `The closest text${where}:\n<content>\n${content.slice(closest.start, closest.end)}\n</content>\nCopy the find text exactly from it, or read more of the document with read_document.`,
    );
  } else {
    message.push(
      "Read the document with read_document, then copy the find text exactly.",
    );
  }
  return message.join(" ");
}

// A piece of the find text found in more places than this says nothing about
// where the edit was meant.
const MAX_PIECE_MATCHES = 8;
const MAX_PIECES = 40;
const HINT_CONTEXT = 200;

/**
 * The stretch of `content` that holds most of a find text which matches
 * nowhere as a whole. The find text is compared line by line without
 * indentation, and long lines in shorter pieces, so a changed line, different
 * spacing or one wrong word still leaves the rest to agree on a place.
 */
function closestText(
  content: string,
  find: string,
): { start: number; end: number } | null {
  const all = findPieces(find);
  if (!all.length) return null;
  // A sample places a long find text as well, and bounds the scan.
  const step = Math.ceil(all.length / MAX_PIECES);
  const pieces = all.filter((_, index) => index % step === 0);
  const votes: Array<{ origin: number; start: number; end: number; piece: number }> =
    [];
  pieces.forEach(({ text, offset }, piece) => {
    const found: number[] = [];
    for (
      let at = content.indexOf(text);
      at >= 0 && found.length <= MAX_PIECE_MATCHES;
      at = content.indexOf(text, at + 1)
    ) {
      found.push(at);
    }
    if (found.length > MAX_PIECE_MATCHES) return;
    for (const at of found) {
      votes.push({ origin: at - offset, start: at, end: at + text.length, piece });
    }
  });
  votes.sort((a, b) => a.origin - b.origin);
  // Pieces that agree sit about as far apart as they do in the find text.
  const spread = Math.max(HINT_CONTEXT, find.length);
  let best: typeof votes = [];
  let bestPieces = 0;
  for (let from = 0, to = 0; from < votes.length; from++) {
    while (to < votes.length && votes[to].origin - votes[from].origin <= spread) {
      to++;
    }
    const agreeing = new Set(votes.slice(from, to).map((vote) => vote.piece)).size;
    if (agreeing > bestPieces) {
      bestPieces = agreeing;
      best = votes.slice(from, to);
    }
  }
  if (!bestPieces || bestPieces * 2 < pieces.length) return null;
  const start = lineBreakBefore(
    content,
    Math.max(0, Math.min(...best.map((vote) => vote.start)) - HINT_CONTEXT),
  );
  const end = lineBreakAfter(
    content,
    Math.min(
      content.length,
      Math.max(...best.map((vote) => vote.end)) + HINT_CONTEXT,
    ),
  );
  return {
    start,
    end: normalizeOffset(content, Math.min(end, start + MAX_HINT_LENGTH)),
  };
}

const MIN_PIECE_LENGTH = 8;
const MAX_PIECE_LENGTH = 48;

/** Lines of a find text, and word-bounded pieces of its long lines. */
function findPieces(find: string): Array<{ text: string; offset: number }> {
  const pieces: Array<{ text: string; offset: number }> = [];
  for (const line of find.matchAll(/[^\r\n]+/g)) {
    const text = line[0].trim();
    const lineOffset = line.index + line[0].indexOf(text);
    if (text.length <= MAX_PIECE_LENGTH) {
      if (text.length >= MIN_PIECE_LENGTH && /[\p{L}\p{N}]/u.test(text)) {
        pieces.push({ text, offset: lineOffset });
      }
      continue;
    }
    let start = 0;
    while (start < text.length) {
      let end = Math.min(text.length, start + MAX_PIECE_LENGTH);
      if (end < text.length) {
        const space = text.lastIndexOf(" ", end);
        if (space > start + MIN_PIECE_LENGTH) end = space;
      }
      const piece = text.slice(start, end).trim();
      if (piece.length >= MIN_PIECE_LENGTH && /[\p{L}\p{N}]/u.test(piece)) {
        pieces.push({
          text: piece,
          offset: lineOffset + start + text.slice(start, end).indexOf(piece),
        });
      }
      start = end;
    }
  }
  return pieces;
}

// A document can be one long line, so a line break only counts when near.
function lineBreakBefore(content: string, position: number): number {
  if (position <= 0) return 0;
  const lineStart = content.lastIndexOf("\n", position - 1) + 1;
  return position - lineStart <= 2 * HINT_CONTEXT
    ? lineStart
    : normalizeOffset(content, position);
}

function lineBreakAfter(content: string, position: number): number {
  const lineEnd = content.indexOf("\n", position);
  return lineEnd >= 0 && lineEnd - position <= 2 * HINT_CONTEXT
    ? lineEnd
    : normalizeOffset(content, position);
}
