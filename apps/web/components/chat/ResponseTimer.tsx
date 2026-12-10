"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { formatResponseElapsed } from "@overtchat/shared/i18n";
import { useTranslation } from "react-i18next";
import { useNow } from "@/lib/useNow";

export const ResponseStatusContext = createContext<{
  startedAt: number | null;
  visible: boolean;
} | null>(null);

export function useResponseStartedAt(inFlight: boolean) {
  const [startedAt, setStartedAt] = useState<number | null>(null);
  useEffect(() => {
    // Record the start once the status change has committed. Setting state
    // directly in the effect would trigger a cascading render.
    const timer = window.setTimeout(() => {
      setStartedAt(inFlight ? Date.now() : null);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [inFlight]);
  return startedAt;
}

export function ElapsedChip() {
  const status = useContext(ResponseStatusContext);
  return status?.visible && status.startedAt !== null ? <Chip startedAt={status.startedAt} /> : null;
}

function Chip({ startedAt }: { startedAt: number }) {
  const { t } = useTranslation();
  const elapsed = useNow(1_000) - startedAt;
  if (elapsed < 3_000) return null;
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
