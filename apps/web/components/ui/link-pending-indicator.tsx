"use client";

import { useRouterState } from "@tanstack/react-router";
import { cn } from "@/lib/utils";

/**
 * Pulses while the router is loading the page at `to`. Renders nothing the
 * rest of the time, so the row's label keeps the room.
 */
export function LinkPendingIndicator({
  to,
  className,
}: {
  to: string;
  className?: string;
}) {
  const pending = useRouterState({
    select: (state) =>
      state.status === "pending" && state.location.pathname === to,
  });

  if (!pending) return null;
  return (
    <span
      aria-hidden
      className={cn(
        "ml-auto size-1.5 shrink-0 animate-pulse rounded-full bg-current opacity-60 motion-reduce:animate-none",
        className,
      )}
    />
  );
}
