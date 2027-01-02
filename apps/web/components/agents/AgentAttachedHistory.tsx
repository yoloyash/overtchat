"use client";

import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * The history sent ahead of a prompt, folded to one line. It opens to show
 * exactly what the agent is given.
 */
export function AgentAttachedHistory({
  text,
  action,
  className,
}: {
  text: string;
  /** A control beside the label, such as removing the history. */
  action?: ReactNode;
  className?: string;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <div
      className={cn("rounded-lg border text-sm", className)}
      data-testid="agent-attached-history"
    >
      <div className="flex items-center justify-between gap-2 py-1 pr-1 pl-2">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((current) => !current)}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded-md px-1 py-1 text-left motion-colors hover:text-foreground"
        >
          <ChevronRight
            className={cn(
              "size-3.5 shrink-0 text-muted-foreground motion-transform",
              open && "rotate-90",
            )}
          />
          <span className="truncate">
            {t("agents.newSession.chatHistoryAttached")}
          </span>
        </button>
        {action}
      </div>
      {open && (
        <div className="max-h-64 overflow-y-auto border-t px-3 py-2 text-xs whitespace-pre-wrap wrap-anywhere text-muted-foreground">
          {text}
        </div>
      )}
    </div>
  );
}
