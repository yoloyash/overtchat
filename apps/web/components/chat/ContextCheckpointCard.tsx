"use client";

import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Archive, Check, ChevronDown, Copy, LoaderCircle } from "lucide-react";
import {
  formatUpdatedAt,
  type ContextCheckpointSummary,
} from "@overtchat/shared";
import { useFormatLocale } from "@/components/I18nProvider";
import { formatInteger } from "@/lib/chat/stats";
import { useNow } from "@/lib/useNow";
import { cn } from "@/lib/utils";

const SUMMARY_PREVIEW_LENGTH = 320;

/**
 * The divider a compaction leaves in the transcript. It sits where the
 * checkpoint's boundary is, so the messages above it are exactly the ones the
 * summary covers. When the boundary is older than the loaded messages, the
 * card stays above the reply that owns the checkpoint instead of vanishing.
 */
export function ContextCheckpointCard({
  checkpoint,
  manual,
  messageCount,
  sentAt,
  afterTokens,
}: {
  checkpoint: ContextCheckpointSummary;
  manual: boolean;
  /** Messages above the card, or null when the boundary is not loaded. */
  messageCount: number | null;
  sentAt: number | null;
  /** Fallback for checkpoints saved before version 2 recorded stats. */
  afterTokens: number | null;
}) {
  const { t } = useTranslation();
  const locale = useFormatLocale();
  const now = useNow(60_000);
  const detailId = useId();
  const [expanded, setExpanded] = useState(false);
  const [showFull, setShowFull] = useState(false);
  const [copied, setCopied] = useState(false);
  const stats = checkpoint.stats;
  const before = stats?.beforeTokens;
  const after = stats?.afterTokens ?? afterTokens;
  const budget = stats?.budgetTokens;
  const reduction =
    before !== undefined && after !== null && before > after
      ? Math.round((1 - after / before) * 100)
      : null;
  const longSummary = checkpoint.summary.length > SUMMARY_PREVIEW_LENGTH;
  const hasTokens = before !== undefined || after !== null;

  const copySummary = async () => {
    try {
      await navigator.clipboard.writeText(checkpoint.summary);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1200);
    } catch {
      // Clipboard access can be denied; the text stays selectable.
    }
  };

  return (
    <div
      data-slot="context-checkpoint-card"
      className="my-2 overflow-hidden rounded-lg border border-border/70 bg-muted/25"
    >
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={expanded ? detailId : undefined}
        onClick={() => setExpanded((current) => !current)}
        className="flex w-full items-center gap-2.5 px-2.5 py-2 text-left transition-colors hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        <Archive
          className="size-4 shrink-0 text-muted-foreground"
          aria-hidden
        />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="text-[13px] font-medium">
              {t("chat.messages.contextStatus.title")}
            </span>
            <span className="hidden rounded-full border border-border/70 px-1.5 text-[10px] leading-4 text-muted-foreground sm:inline">
              {manual
                ? t("chat.messages.contextStatus.manualBadge")
                : t("chat.messages.contextStatus.autoBadge")}
            </span>
            {sentAt !== null && (
              <time
                dateTime={new Date(sentAt).toISOString()}
                className="ml-auto text-[11px] whitespace-nowrap text-muted-foreground"
              >
                {formatUpdatedAt(sentAt, t, locale, now)}
              </time>
            )}
          </span>
          {(messageCount !== null || hasTokens) && (
            <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11.5px] text-muted-foreground">
              {messageCount !== null && (
                <span>
                  {t("chat.messages.contextStatus.messages", {
                    count: messageCount,
                  })}
                </span>
              )}
              {messageCount !== null && hasTokens && (
                <span className="hidden sm:inline" aria-hidden>
                  ·
                </span>
              )}
              {before !== undefined && after !== null ? (
                <span>
                  {t("chat.messages.contextStatus.tokensBeforeAfter", {
                    before: formatInteger(before, locale),
                    after: formatInteger(after, locale),
                  })}
                </span>
              ) : after !== null ? (
                <span>
                  {t("chat.messages.contextStatus.tokensAfter", {
                    after: formatInteger(after, locale),
                  })}
                </span>
              ) : null}
              {reduction !== null && (
                <span className="rounded-full border border-primary/25 bg-primary/10 px-1.5 text-[10.5px] leading-4 font-semibold text-primary">
                  {t("chat.messages.contextStatus.reduction", {
                    percent: reduction,
                  })}
                </span>
              )}
            </span>
          )}
        </span>
        <ChevronDown
          aria-hidden
          className={cn(
            "size-3.5 shrink-0 text-muted-foreground transition-transform",
            expanded && "rotate-180",
          )}
        />
      </button>

      {expanded && (
        <div
          id={detailId}
          className="border-t border-border/60 px-2.5 py-2.5 pl-8"
        >
          <div className="mb-1.5 flex items-center gap-2">
            <span className="text-[10px] font-semibold tracking-[0.1em] text-muted-foreground uppercase">
              {t("chat.messages.contextStatus.summary")}
            </span>
            <button
              type="button"
              onClick={copySummary}
              className="ml-auto inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              {copied ? (
                <Check className="size-3" aria-hidden />
              ) : (
                <Copy className="size-3" aria-hidden />
              )}
              {copied
                ? t("chat.messages.contextStatus.copied")
                : t("chat.messages.contextStatus.copy")}
            </button>
          </div>
          <p
            className={cn(
              "text-[12.5px] leading-relaxed whitespace-pre-wrap text-foreground/85",
              longSummary && !showFull && "line-clamp-6",
            )}
          >
            {checkpoint.summary}
          </p>
          {longSummary && (
            <button
              type="button"
              onClick={() => setShowFull((current) => !current)}
              className="mt-1.5 text-[11px] font-medium text-muted-foreground hover:text-foreground"
            >
              {showFull
                ? t("chat.messages.contextStatus.showLess")
                : t("chat.messages.contextStatus.showMore")}
            </button>
          )}
          {budget !== undefined && after !== null && (
            <p className="mt-2 text-[10.5px] text-muted-foreground">
              {t("chat.messages.contextStatus.contextBudget", {
                used: formatInteger(after, locale),
                budget: formatInteger(budget, locale),
              })}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/** The card shown while the server summarizes history, before a checkpoint exists. */
export function ContextCompactionCard() {
  const { t } = useTranslation();
  return (
    <div
      role="status"
      aria-live="polite"
      data-slot="context-compaction-card"
      className="my-2 overflow-hidden rounded-lg border border-border/70 bg-muted/25"
    >
      <div className="flex items-center gap-2.5 px-2.5 py-2">
        <LoaderCircle
          className="size-4 shrink-0 animate-spin text-muted-foreground"
          aria-hidden
        />
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-medium">
            {t("chat.messages.contextStatus.running")}
          </span>
          <span className="mt-0.5 block text-[11.5px] text-muted-foreground">
            {t("chat.messages.contextStatus.runningDescription")}
          </span>
        </span>
      </div>
    </div>
  );
}
