"use client";

import { useState } from "react";
import { ChevronDown, Loader2, Minimize2 } from "lucide-react";
import { motionClasses } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { ThinkingContent } from "./ThinkingContent";

/**
 * The line a compaction leaves in a transcript, shared by chats and agent
 * sessions. With a summary, the label opens the text that now stands in for
 * the older messages.
 */
export function CompactionDivider({
  label,
  detail,
  active = false,
  failed = false,
  summary,
  testId,
}: {
  label: string;
  detail?: string | null;
  active?: boolean;
  failed?: boolean;
  summary?: string;
  testId?: string;
}) {
  const [open, setOpen] = useState(false);
  const rule = <span aria-hidden className="h-px min-w-4 flex-1 bg-border" />;
  const text = (
    <>
      {active ? (
        <Loader2 className="size-3.5 shrink-0 motion-safe:animate-spin" />
      ) : (
        <Minimize2 className="size-3.5 shrink-0" />
      )}
      <span className="text-center">
        {label}
        {detail && <span className="mt-0.5 block tabular-nums">{detail}</span>}
      </span>
    </>
  );

  if (!summary) {
    return (
      <div
        role="separator"
        aria-label={label}
        data-testid={testId}
        className="flex items-center gap-3 py-2 text-xs text-muted-foreground"
      >
        {rule}
        <span
          className={cn(
            "flex min-w-0 items-center gap-2",
            failed && "text-destructive",
          )}
        >
          {text}
        </span>
        {rule}
      </div>
    );
  }

  return (
    <div data-testid={testId} className="py-2 text-xs text-muted-foreground">
      <div className="flex items-center gap-3">
        {rule}
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="flex min-w-0 cursor-pointer items-center gap-2 rounded-md motion-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/70 focus-visible:outline-none"
        >
          {text}
          <ChevronDown
            className={cn(
              "size-3.5 shrink-0 text-muted-foreground/60 motion-transform",
              open && "rotate-180",
            )}
          />
        </button>
        {rule}
      </div>
      <div
        inert={!open}
        className={cn(
          "grid",
          motionClasses.collapse,
          open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
        )}
      >
        <div className="overflow-hidden">
          <div className="pt-3 pb-1">
            <ThinkingContent content={summary} />
          </div>
        </div>
      </div>
    </div>
  );
}
