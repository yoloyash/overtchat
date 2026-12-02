"use client";

import { createContext, useContext } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { useNow } from "@/lib/useNow";

/** When the response being written was requested; null while none is. */
export const ResponseStartContext = createContext<number | null>(null);

// Shorter waits pass without a count, so a quick reply stays uncluttered.
const SHOW_AFTER_MS = 3_000;

/** "42s", "3m", "3m 8s", "1h", "1h 5m" — a whole unit drops its zero remainder. */
export function formatResponseElapsed(milliseconds: number, t: TFunction): string {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));
  if (seconds < 60) return t("chat.activity.elapsed.seconds", { seconds });
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60)
    return seconds % 60 === 0
      ? t("chat.activity.elapsed.minutes", { minutes })
      : t("chat.activity.elapsed.minutesSeconds", { minutes, seconds: seconds % 60 });
  const hours = Math.floor(minutes / 60);
  return minutes % 60 === 0
    ? t("chat.activity.elapsed.hours", { hours })
    : t("chat.activity.elapsed.hoursMinutes", { hours, minutes: minutes % 60 });
}

/** How long the pending response has taken, as a chip beside its status. */
export function ElapsedChip() {
  const startedAt = useContext(ResponseStartContext);
  return startedAt === null ? null : <Chip startedAt={startedAt} />;
}

function Chip({ startedAt }: { startedAt: number }) {
  const { t } = useTranslation();
  const elapsed = useNow(1_000) - startedAt;
  if (elapsed < SHOW_AFTER_MS) return null;
  return (
    // The status line announces the state; a ticking count would be re-read every second.
    <span
      aria-hidden="true"
      className="shrink-0 rounded-full border bg-muted px-2 py-px text-[11px] leading-4 font-medium text-muted-foreground tabular-nums"
    >
      {formatResponseElapsed(elapsed, t)}
    </span>
  );
}
