"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Loader2 } from "lucide-react";
import type { PptxScrollViewer } from "@silurus/ooxml/pptx";
import { motionClasses } from "@/lib/motion";
import { cn } from "@/lib/utils";

type ViewerState = "loading" | "ready" | "failed";

/**
 * PowerPoint preview beside the chat. The viewer parses the file in the
 * browser, so the server never needs LibreOffice or a second conversion step.
 */
export function PptxPreview({ url }: { url: string }) {
  const { t } = useTranslation();
  const hostRef = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<ViewerState>("loading");
  const [position, setPosition] = useState({ index: 0, total: 0 });

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let cancelled = false;
    let viewer: PptxScrollViewer | null = null;
    setState("loading");
    setPosition({ index: 0, total: 0 });

    void (async () => {
      const { PptxScrollViewer } = await import("@silurus/ooxml/pptx");
      if (cancelled) return;
      viewer = new PptxScrollViewer(host, {
        gap: 16,
        paddingTop: 16,
        paddingBottom: 16,
        paddingLeft: 16,
        paddingRight: 16,
        background: "transparent",
        pageShadow: "0 0 0 1px rgb(0 0 0 / 0.08)",
        onVisibleSlideChange: (index, total) => {
          if (!cancelled) setPosition({ index, total });
        },
        onError: () => {
          if (!cancelled) setState("failed");
        },
      });
      await viewer.load(url);
      if (cancelled) {
        viewer.destroy();
        return;
      }
      setState("ready");
      setPosition({ index: viewer.topVisibleSlide, total: viewer.slideCount });
    })().catch(() => {
      if (!cancelled) setState("failed");
    });

    return () => {
      cancelled = true;
      viewer?.destroy();
    };
  }, [url]);

  return (
    <div className="relative h-full min-h-[320px]">
      <div ref={hostRef} className="h-full" data-pptx-viewer="" />
      {state === "loading" && (
        <div
          className="absolute inset-0 flex items-center justify-center bg-background/80"
          role="status"
          aria-label={t("chat.files.loadingFile")}
        >
          <Loader2 className={cn("size-4 text-muted-foreground", motionClasses.spinner)} />
        </div>
      )}
      {state === "failed" && (
        <p className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-muted-foreground">
          {t("chat.files.loadFailed")}
        </p>
      )}
      {state === "ready" && position.total > 0 && (
        <p className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-foreground/85 px-3 py-1 text-xs text-background">
          {t("chat.files.slideOf", {
            current: position.index + 1,
            total: position.total,
          })}
        </p>
      )}
    </div>
  );
}
