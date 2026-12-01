"use client";

import type { RefObject } from "react";
import { ChevronDown, ChevronUp, Info, LoaderCircle, Search, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { CHAT_FIND_MAX_QUERY_LENGTH } from "@/lib/chat/find";
import { motionClasses } from "@/lib/motion";
import { cn } from "@/lib/utils";

export function ChatFindBar({
  inputRef,
  label,
  query,
  total,
  activeIndex,
  pending,
  counting,
  notice,
  onQueryChange,
  onNext,
  onPrevious,
  onClose,
}: {
  inputRef: RefObject<HTMLInputElement | null>;
  /** What is searched, when it is not a chat. */
  label?: string;
  query: string;
  total: number;
  activeIndex: number;
  /** The typed query has not been searched yet. */
  pending: boolean;
  /** Older history is still loading, so more matches may arrive. */
  counting: boolean;
  /** Why some history is not searched, and how to try again if that can help. */
  notice?: { title: string; onRetry?: () => void };
  onQueryChange: (query: string) => void;
  onNext: () => void;
  onPrevious: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const findLabel = label ?? t("chat.find.label");
  const hasQuery = query.trim().length > 0;
  // "?" marks matches with none selected yet, e.g. ones that arrived in a
  // reply that finished after the search.
  const position = activeIndex >= 0 ? String(activeIndex + 1) : "?";
  let status = "";
  if (hasQuery) {
    if (counting) status = total ? `${position}/…` : t("common.states.searching");
    else if (total === 0) status = t("chat.find.noResults");
    else status = `${position}/${total}`;
  }
  const noResults = hasQuery && !counting && total === 0;

  return (
    <div
      role="search"
      aria-label={findLabel}
      aria-busy={pending || counting}
      className="absolute top-2 right-3 z-20 flex w-[min(24rem,calc(100%-1.5rem))] items-center gap-1 rounded-lg border bg-popover/95 py-1 pr-1 pl-2.5 text-popover-foreground shadow-md backdrop-blur"
    >
      <Search className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
      <input
        ref={inputRef}
        type="text"
        value={query}
        maxLength={CHAT_FIND_MAX_QUERY_LENGTH}
        onChange={(event) => onQueryChange(event.target.value)}
        onKeyDown={(event) => {
          if (
            event.key !== "Enter" ||
            event.nativeEvent.isComposing ||
            event.nativeEvent.keyCode === 229
          ) {
            return;
          }
          event.preventDefault();
          if (event.shiftKey) onPrevious();
          else onNext();
        }}
        placeholder={findLabel}
        aria-label={findLabel}
        spellCheck={false}
        autoComplete="off"
        className="h-7 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
      />
      <span
        className={cn(
          "flex min-w-10 shrink-0 justify-end text-xs tabular-nums",
          noResults ? "text-destructive" : "text-muted-foreground",
        )}
        aria-live="polite"
      >
        {pending && hasQuery ? (
          <LoaderCircle
            className={cn("size-3.5", motionClasses.spinner)}
            aria-label={t("chat.find.searching")}
          />
        ) : (
          status
        )}
      </span>
      {notice?.onRetry ? (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          title={notice.title}
          onClick={notice.onRetry}
        >
          {t("common.actions.retry")}
        </Button>
      ) : notice ? (
        <span
          title={notice.title}
          className="flex size-6 shrink-0 items-center justify-center text-muted-foreground"
        >
          <Info className="size-3.5" aria-hidden />
          {/* Read out when it appears; the icon alone says nothing. */}
          <span role="status" className="sr-only">
            {notice.title}
          </span>
        </span>
      ) : null}
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={t("chat.find.previousMatch")}
        title={t("chat.find.previousMatchShortcut")}
        disabled={total === 0}
        onClick={onPrevious}
      >
        <ChevronUp />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={t("chat.find.nextMatch")}
        title={t("chat.find.nextMatchShortcut")}
        disabled={total === 0}
        onClick={onNext}
      >
        <ChevronDown />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={t("chat.find.closeFind")}
        title={t("chat.find.closeShortcut")}
        onClick={onClose}
      >
        <X />
      </Button>
    </div>
  );
}
