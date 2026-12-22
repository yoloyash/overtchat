import type { FileUIPart } from "ai";
import { i18n } from "@overtchat/shared/i18n";
import { useCallback, useRef, useState } from "react";
import { uploadFile } from "@/lib/api";
import type { AttachmentMeta } from "./attachments";

export interface PickedFile {
  uri: string;
  name: string;
  type: string;
}

/**
 * The composer keeps its draft's attachments apart from those of a message
 * being edited, so an edit can put them aside and give them back, uploads
 * still running included.
 */
export type AttachmentSlot = "draft" | "edit";

const EMPTY: Record<AttachmentSlot, FileUIPart[]> = { draft: [], edit: [] };
const IDLE: Record<AttachmentSlot, number> = { draft: 0, edit: 0 };

export function useAttachments() {
  const [slots, setSlots] = useState(EMPTY);
  const [slot, setSlot] = useState<AttachmentSlot>("draft");
  const [attachmentMeta, setAttachmentMeta] = useState<
    Record<string, AttachmentMeta>
  >({});
  const [uploads, setUploads] = useState(IDLE);
  const [error, setError] = useState<string | null>(null);
  const attachments = slots[slot];
  const uploading = uploads[slot] > 0;

  // Persistent cache of upload-url -> local picker URI. Survives clear() so
  // freshly-sent user message bubbles can keep rendering the local preview
  // instead of round-tripping to the auth-gated server endpoint.
  const localUriCacheRef = useRef<Record<string, string>>({});

  const getLocalUri = useCallback(
    (url: string) => localUriCacheRef.current[url],
    [],
  );

  const addFiles = useCallback(async (files: PickedFile[]) => {
    if (files.length === 0) return;
    // Files land where they were added, even if an edit starts or ends first.
    const into = slot;
    setError(null);
    setUploads((prev) => ({ ...prev, [into]: prev[into] + 1 }));
    try {
      const uploaded: FileUIPart[] = [];
      const nextMeta: Record<string, AttachmentMeta> = {};
      for (const file of files) {
        const json = await uploadFile(file);
        uploaded.push({
          type: "file",
          url: json.url,
          mediaType: json.mediaType,
          filename: json.filename,
        });
        nextMeta[json.url] = {
          category: json.category,
          size: json.size,
          pageCount: json.pageCount,
          truncated: json.truncated,
          localUri: file.uri,
        };
        localUriCacheRef.current[json.url] = file.uri;
      }
      setSlots((prev) => ({ ...prev, [into]: [...prev[into], ...uploaded] }));
      setAttachmentMeta((prev) => ({ ...prev, ...nextMeta }));
    } catch (err) {
      setError(err instanceof Error ? err.message : i18n.t("chat.composer.uploadFailed"));
    } finally {
      setUploads((prev) => ({ ...prev, [into]: prev[into] - 1 }));
    }
  }, [slot]);

  const remove = useCallback((index: number) => {
    setSlots((prev) => {
      const removed = prev[slot][index];
      if (!removed) return prev;
      setAttachmentMeta((meta) => {
        const next = { ...meta };
        delete next[removed.url];
        return next;
      });
      delete localUriCacheRef.current[removed.url];
      return { ...prev, [slot]: prev[slot].filter((_, i) => i !== index) };
    });
  }, [slot]);

  const clear = useCallback(() => {
    setSlots((prev) => {
      const cleared = prev[slot];
      setAttachmentMeta((meta) => {
        const next = { ...meta };
        for (const file of cleared) delete next[file.url];
        return next;
      });
      return { ...prev, [slot]: [] };
    });
    setError(null);
  }, [slot]);

  /** Puts the draft's attachments aside and shows `files` instead. */
  const beginEdit = useCallback((files: readonly FileUIPart[]) => {
    setSlots((prev) => ({ ...prev, edit: [...files] }));
    setSlot("edit");
  }, []);

  /** Drops the edit's attachments and gives the draft its own back. */
  const endEdit = useCallback(() => {
    setSlots((prev) => ({ ...prev, edit: [] }));
    setSlot("draft");
  }, []);

  const dismissError = useCallback(() => setError(null), []);

  return {
    attachments,
    attachmentMeta,
    uploading,
    error,
    addFiles,
    addReference: (file: FileUIPart) =>
      setSlots((prev) =>
        prev[slot].some((item) => item.url === file.url)
          ? prev
          : { ...prev, [slot]: [...prev[slot], file] },
      ),
    remove,
    clear,
    beginEdit,
    endEdit,
    dismissError,
    getLocalUri,
  };
}
