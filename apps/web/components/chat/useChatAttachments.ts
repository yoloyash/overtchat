"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { FileUIPart } from "ai";
import { useTranslation } from "react-i18next";
import {
  type AttachmentCategory,
  type AttachmentMeta,
  isSupportedAttachment,
  unsupportedAttachmentMessage,
} from "@/lib/chat/attachments";
import { apiUrl } from "@/lib/api-url";

/**
 * The composer keeps its draft's attachments apart from those of a message
 * being edited, so an edit can put them aside and give them back, uploads
 * still running included.
 */
export type AttachmentSlot = "draft" | "edit";

export interface ChatAttachment {
  id: number;
  slot: AttachmentSlot;
  status: "uploading" | "ready" | "error";
  filename: string;
  mediaType: string;
  previewUrl?: string;
  part?: FileUIPart;
  meta?: AttachmentMeta;
  error?: string;
}

export function useChatAttachments() {
  const { t } = useTranslation();
  const [allAttachments, setAttachments] = useState<ChatAttachment[]>([]);
  const [slot, setSlot] = useState<AttachmentSlot>("draft");
  const attachmentsRef = useRef(allAttachments);
  const nextIdRef = useRef(0);

  useEffect(() => {
    attachmentsRef.current = allAttachments;
  }, [allAttachments]);

  useEffect(
    () => () => {
      for (const attachment of attachmentsRef.current) {
        revokePreview(attachment);
      }
    },
    [],
  );

  const attachments = useMemo(
    () => allAttachments.filter((a) => a.slot === slot),
    [allAttachments, slot],
  );
  const uploading = attachments.some((a) => a.status === "uploading");
  const readyParts = useMemo(
    () =>
      attachments
        .filter((a) => a.status === "ready" && a.part)
        .map((a) => a.part as FileUIPart),
    [attachments],
  );

  function addFiles(files: readonly File[]): void {
    for (const file of files) {
      if (!isSupportedAttachment(file)) {
        addRejectedFile(file);
        continue;
      }
      void uploadOne(file);
    }
  }

  function removeAttachment(id: number): void {
    setAttachments((prev) => {
      const target = prev.find((a) => a.id === id);
      if (target) revokePreview(target);
      return prev.filter((a) => a.id !== id);
    });
  }

  function clearAttachments(): void {
    clearSlot(slot);
  }

  function clearSlot(cleared: AttachmentSlot): void {
    setAttachments((prev) => {
      for (const attachment of prev) {
        if (attachment.slot === cleared) revokePreview(attachment);
      }
      return prev.filter((a) => a.slot !== cleared);
    });
  }

  /** Puts the draft's attachments aside and shows `parts` instead. */
  function beginEdit(parts: readonly FileUIPart[]): void {
    clearSlot("edit");
    setSlot("edit");
    addReadyParts(parts, undefined, "edit");
  }

  /** Drops the edit's attachments and gives the draft its own back. */
  function endEdit(): void {
    clearSlot("edit");
    setSlot("draft");
  }

  function addReadyParts(
    parts: readonly FileUIPart[],
    metadata?: ReadonlyMap<string, AttachmentMeta>,
    into: AttachmentSlot = slot,
  ): void {
    const next = parts.map((part) => ({
      id: nextIdRef.current++,
      slot: into,
      status: "ready" as const,
      filename: part.filename || t("chat.composer.fallbackImage"),
      mediaType: part.mediaType,
      part,
      meta: {
        category: part.mediaType.startsWith("image/")
          ? ("image" as const)
          : undefined,
        ...metadata?.get(part.url),
      },
    }));
    setAttachments((prev) => [...prev, ...next]);
  }

  function addRejectedFile(file: File): void {
    const id = nextIdRef.current++;
    setAttachments((prev) => [
      ...prev,
      {
        id,
        slot,
        status: "error",
        filename: file.name || t("chat.composer.fallbackFile"),
        mediaType: file.type || "application/octet-stream",
        error: unsupportedAttachmentMessage(file),
      },
    ]);
  }

  async function uploadOne(file: File): Promise<void> {
    const id = nextIdRef.current++;
    const isImage = file.type.startsWith("image/");
    const previewUrl = isImage ? URL.createObjectURL(file) : undefined;
    setAttachments((prev) => [
      ...prev,
      {
        id,
        slot,
        status: "uploading",
        previewUrl,
        filename: file.name || t("chat.composer.fallbackFile"),
        mediaType: file.type || "application/octet-stream",
        meta: { size: file.size },
      },
    ]);

    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch(apiUrl("/api/uploads"), { method: "POST", body: form });
      const json = (await res.json().catch(() => ({}))) as {
        url?: string;
        mediaType?: string;
        filename?: string;
        category?: AttachmentCategory;
        size?: number;
        pageCount?: number | null;
        truncated?: boolean;
        error?: string;
      };
      if (!res.ok || !json.url || !json.mediaType) {
        throw new Error(json.error ?? t("chat.composer.uploadFailedStatus", { status: res.status }));
      }
      const part: FileUIPart = {
        type: "file",
        url: json.url,
        mediaType: json.mediaType,
        filename: json.filename,
      };
      const meta: AttachmentMeta = {
        category: json.category,
        size: json.size,
        pageCount: json.pageCount,
        truncated: json.truncated,
      };
      setAttachments((prev) =>
        prev.map((a) =>
          a.id === id
            ? { ...a, status: "ready", part, meta: { ...a.meta, ...meta } }
            : a,
        ),
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : t("chat.composer.uploadFailed");
      setAttachments((prev) =>
        prev.map((a) =>
          a.id === id ? { ...a, status: "error", error: message } : a,
        ),
      );
    }
  }

  return {
    attachments,
    uploading,
    readyParts,
    addFiles,
    removeAttachment,
    clearAttachments,
    addReadyParts,
    beginEdit,
    endEdit,
  };
}

function revokePreview(attachment: ChatAttachment): void {
  if (attachment.previewUrl) URL.revokeObjectURL(attachment.previewUrl);
}
