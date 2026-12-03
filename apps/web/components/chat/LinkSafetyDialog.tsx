"use client";

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Dialog } from "@base-ui/react/dialog";
import { writeText } from "clipboard-polyfill";
import { ExternalLink, X } from "lucide-react";
import type { LinkSafetyConfig, LinkSafetyModalProps } from "streamdown";
import { Button } from "@/components/ui/button";
import { motionClasses } from "@/lib/motion";
import { cn } from "@/lib/utils";

function LinkSafetyDialog({ isOpen, onClose, onConfirm, url }: LinkSafetyModalProps) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  function copyLink() {
    void writeText(url).then(() => setCopied(true), () => {});
  }

  // A transformed message row would otherwise anchor the fixed popup.
  return (
    <Dialog.Root
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) {
          setCopied(false);
          onClose();
        }
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop
          data-streamdown="link-safety-backdrop"
          className={cn("fixed inset-0 z-50 bg-background/50 backdrop-blur-sm", motionClasses.overlay)}
        />
        <Dialog.Popup
          data-streamdown="link-safety-modal"
          className={cn(
            "fixed top-1/2 left-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl border bg-card p-6 text-card-foreground shadow-lg outline-none",
            motionClasses.dialog,
          )}
        >
          <Dialog.Close
            className="absolute top-4 right-4 rounded-md p-1 text-muted-foreground transition-all hover:bg-muted hover:text-foreground"
            aria-label={t("common.markdown.close")}
          >
            <X className="size-4" />
          </Dialog.Close>
          <Dialog.Title className="flex items-center gap-2 text-lg font-semibold">
            <ExternalLink className="size-5" />
            {t("common.markdown.openExternalLink")}
          </Dialog.Title>
          <Dialog.Description className="mt-2 text-sm text-muted-foreground">
            {t("common.markdown.externalLinkWarning")}
          </Dialog.Description>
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
                setCopied(false);
                onClose();
              }}
            >
              {t("common.markdown.openLink")}
            </Button>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export const LINK_SAFETY: LinkSafetyConfig = {
  enabled: true,
  renderModal: (props) => <LinkSafetyDialog {...props} />,
};
