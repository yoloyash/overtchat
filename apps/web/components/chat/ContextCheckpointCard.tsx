"use client";

import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowRight,
  Check,
  ChevronDown,
  Copy,
  FoldVertical,
  LoaderCircle,
} from "lucide-react";
import {
  formatUpdatedAt,
  type ContextCheckpointSummary,
} from "@overtchat/shared";
import { useFormatLocale } from "@/components/I18nProvider";
import { formatInteger } from "@/lib/chat/stats";
import { useNow } from "@/lib/useNow";
import { cn } from "@/lib/utils";

const SUMMARY_PREVIEW_LENGTH = 320;

function IconBadge({ children }: { children: React.ReactNode }) {
  return (
    <span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary/10 text-primary ring-1 ring-primary/15 ring-inset">
      {children}
    </span>
  );
}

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
  const hasStats = messageCount !== null || after !== null;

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
      className="my-3 overflow-hidden rounded-xl border border-border/60 bg-gradient-to-b from-muted/40 to-muted/15 shadow-xs"
    >
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={expanded ? detailId : undefined}
        onClick={() => setExpanded((current) => !current)}
        className="flex w-full items-center gap-3 px-3.5 py-3 text-left transition-colors hover:bg-foreground/[0.03] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
      >
        <IconBadge>
          <FoldVertical className="size-4" aria-hidden />
        </IconBadge>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="truncate text-sm font-medium tracking-tight">
              {t("chat.messages.contextStatus.title")}
            </span>
            <span className="hidden rounded-full bg-muted px-2 py-px text-[10px] font-medium tracking-wide text-muted-foreground uppercase sm:inline">
              {manual
                ? t("chat.messages.contextStatus.manualBadge")
                : t("chat.messages.contextStatus.autoBadge")}
            </span>
          </span>
          {hasStats && (
            <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground tabular-nums">
              {messageCount !== null && (
                <span>
                  {t("chat.messages.contextStatus.messages", {
                    count: messageCount,
                  })}
                </span>
              )}
              {after !== null && (
                <span className="inline-flex items-center gap-1.5">
                  {before !== undefined && (
                    <>
                      <span>{formatInteger(before, locale)}</span>
                      <ArrowRight
                        className="size-3 text-muted-foreground/60"
                        aria-hidden
                      />
                    </>
                  )}
                  <span className="font-medium text-foreground/80">
                    {formatInteger(after, locale)}
                  </span>
                  <span>{t("chat.messages.contextStatus.tokensUnit")}</span>
                </span>
              )}
              {reduction !== null && (
                <span className="rounded-full bg-primary/10 px-1.5 py-px text-[11px] font-semibold text-primary">
                  {t("chat.messages.contextStatus.reduction", {
                    percent: reduction,
                  })}
                </span>
              )}
            </span>
          )}
        </span>
        <span className="flex shrink-0 items-center gap-2 text-muted-foreground">
          {sentAt !== null && (
            <time
              dateTime={new Date(sentAt).toISOString()}
              className="hidden text-[11px] whitespace-nowrap sm:inline"
            >
              {formatUpdatedAt(sentAt, t, locale, now)}
            </time>
          )}
          <ChevronDown
            aria-hidden
            className={cn(
              "size-4 transition-transform duration-200",
              expanded && "rotate-180",
            )}
          />
        </span>
      </button>

      {expanded && (
        <div id={detailId} className="border-t border-border/50 px-3.5 py-3">
          <div className="mb-2 flex items-center gap-2">
            <span className="text-[10px] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
              {t("chat.messages.contextStatus.summary")}
            </span>
            <button
              type="button"
              onClick={copySummary}
              className="ml-auto inline-flex items-center gap-1.5 rounded-full border border-border/60 px-2.5 py-1 text-[11px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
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
              "border-l-2 border-primary/25 pl-3 text-[13px] leading-relaxed whitespace-pre-wrap text-foreground/85",
              longSummary && !showFull && "line-clamp-6",
            )}
          >
            {checkpoint.summary}
          </p>
          {longSummary && (
            <button
              type="button"
              onClick={() => setShowFull((current) => !current)}
              className="mt-2 ml-3 text-xs font-medium text-muted-foreground hover:text-foreground"
            >
              {showFull
                ? t("chat.messages.contextStatus.showLess")
                : t("chat.messages.contextStatus.showMore")}
            </button>
          )}
          {budget !== undefined && after !== null && (
            <p className="mt-3 text-[11px] text-muted-foreground tabular-nums">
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
      className="my-3 flex items-center gap-3 rounded-xl border border-border/60 bg-gradient-to-b from-muted/40 to-muted/15 px-3.5 py-3 shadow-xs"
    >
      <IconBadge>
        <LoaderCircle className="size-4 animate-spin" aria-hidden />
      </IconBadge>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium tracking-tight">
          {t("chat.messages.contextStatus.running")}
        </span>
        <span className="mt-0.5 block text-xs text-muted-foreground">
          {t("chat.messages.contextStatus.runningDescription")}
        </span>
      </span>
    </div>
  );
}
