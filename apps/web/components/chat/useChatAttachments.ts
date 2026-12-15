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
import { i18n } from "@overtchat/shared/i18n";

/** Uploads one file for a chat; the composer and question cards share it. */
export async function uploadChatAttachment(file: File) {
  const form = new FormData();
  form.append("file", file);
  const res = await fetch(apiUrl("/api/uploads"), {
    method: "POST",
    body: form,
  });
  const json = (await res.json().catch(() => ({}))) as AttachmentMeta & {
    url?: string;
    mediaType?: string;
    filename?: string;
    category?: AttachmentCategory;
    error?: string;
  };
  if (!res.ok || !json.url || !json.mediaType) {
    throw new Error(
      json.error ??
        i18n.t("chat.composer.uploadFailedStatus", { status: res.status }),
    );
  }
  return { ...json, url: json.url, mediaType: json.mediaType };
}

export interface ChatAttachment {
  id: number;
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
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const attachmentsRef = useRef(attachments);
  const nextIdRef = useRef(0);

  useEffect(() => {
    attachmentsRef.current = attachments;
  }, [attachments]);

  useEffect(
    () => () => {
      for (const attachment of attachmentsRef.current) {
        revokePreview(attachment);
      }
    },
    [],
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
    setAttachments((prev) => {
      for (const attachment of prev) revokePreview(attachment);
      return [];
    });
  }

  function addReadyParts(
    parts: readonly FileUIPart[],
    metadata?: ReadonlyMap<string, AttachmentMeta>,
  ): void {
    const next = parts.map((part) => ({
      id: nextIdRef.current++,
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
        status: "uploading",
        previewUrl,
        filename: file.name || t("chat.composer.fallbackFile"),
        mediaType: file.type || "application/octet-stream",
        meta: { size: file.size },
      },
    ]);

    try {
      const json = await uploadChatAttachment(file);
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
  };
}

function revokePreview(attachment: ChatAttachment): void {
  if (attachment.previewUrl) URL.revokeObjectURL(attachment.previewUrl);
}
