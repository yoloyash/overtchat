"use client";

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertDialog } from "@base-ui/react/alert-dialog";
import { ExternalLink, X } from "lucide-react";
import type { LinkSafetyConfig, LinkSafetyModalProps } from "streamdown";
import { Button } from "@/components/ui/button";
import { motionClasses } from "@/lib/motion";
import { cn } from "@/lib/utils";

/**
 * Streamdown's own "open external link?" confirmation renders inline in the
 * markdown tree without a portal. Inside the virtualized message list
 * (MessageList.tsx applies `transform: translateY(...)` to each row), that
 * makes its `fixed` positioning relative to the row instead of the viewport,
 * so the longer the reply, the further the dialog drifts out of view.
 * Base UI's AlertDialog portals to the document body by default, which stays
 * viewport-relative regardless of any transformed ancestor.
 */
function LinkSafetyDialog({ isOpen, onClose, onConfirm, url }: LinkSafetyModalProps) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API unavailable; nothing else to fall back to.
    }
  }

  return (
    <AlertDialog.Root
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <AlertDialog.Portal>
        <AlertDialog.Backdrop
          className={cn("fixed inset-0 z-50 bg-background/50 backdrop-blur-sm", motionClasses.overlay)}
        />
        <AlertDialog.Popup
          data-streamdown="link-safety-modal"
          className={cn(
            "fixed top-1/2 left-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl border bg-card p-6 text-card-foreground shadow-lg outline-none",
            motionClasses.dialog,
          )}
        >
          <AlertDialog.Close
            className="absolute top-4 right-4 rounded-md p-1 text-muted-foreground transition-all hover:bg-muted hover:text-foreground"
            aria-label={t("common.markdown.close")}
          >
            <X className="size-4" />
          </AlertDialog.Close>
          <AlertDialog.Title className="flex items-center gap-2 text-lg font-semibold">
            <ExternalLink className="size-5" />
            {t("common.markdown.openExternalLink")}
          </AlertDialog.Title>
          <AlertDialog.Description className="mt-2 text-sm text-muted-foreground">
            {t("common.markdown.externalLinkWarning")}
          </AlertDialog.Description>
          <p
            className={cn(
              "mt-3 rounded-md bg-muted p-3 font-mono text-sm break-all",
              url.length > 100 && "max-h-32 overflow-y-auto",
            )}
          >
            {url}
          </p>
          <div className="mt-5 flex gap-2">
            <Button variant="outline" className="flex-1" onClick={copyLink}>
              {copied ? t("common.markdown.copied") : t("common.markdown.copyLink")}
            </Button>
            <Button
              className="flex-1"
              onClick={() => {
                onConfirm();
                onClose();
              }}
            >
              {t("common.markdown.openLink")}
            </Button>
          </div>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

/** Stable reference: passed as `<Streamdown linkSafety={LINK_SAFETY} />` everywhere a reply can link out. */
export const LINK_SAFETY: LinkSafetyConfig = {
  enabled: true,
  renderModal: (props) => <LinkSafetyDialog {...props} />,
};
