"use client";

import { useId, type ReactNode } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

/** A folding group of session rows under a heading, as the sidebar lists them. */
export function AgentSessionGroup({
  label,
  icon,
  collapsed,
  onToggle,
  listId,
  className,
  children,
}: {
  className?: string;
  label: string;
  icon: ReactNode;
  collapsed: boolean;
  onToggle: () => void;
  listId?: string;
  /** The rows, as list items. */
  children: ReactNode;
}) {
  const fallbackListId = useId();
  const id = listId ?? fallbackListId;
  const Chevron = collapsed ? ChevronRight : ChevronDown;
  return (
    <section aria-label={label} className={className}>
      <h2>
        <button
          type="button"
          aria-expanded={!collapsed}
          aria-controls={id}
          onClick={onToggle}
          className="group/header flex min-h-8 w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm text-muted-foreground outline-none motion-colors hover:bg-sidebar-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-md:min-h-11"
        >
          {/* The group's mark turns into its chevron while pointed at. */}
          <span className="flex w-3.5 shrink-0 justify-center">
            <span className="flex group-hover/header:hidden group-focus-visible/header:hidden">
              {icon}
            </span>
            <Chevron
              aria-hidden="true"
              className="hidden size-3.5 group-hover/header:block group-focus-visible/header:block"
            />
          </span>
          <span className="truncate">{label}</span>
        </button>
      </h2>
      <ul id={id} hidden={collapsed} className={cn("mt-0.5 flex-col gap-0.5", collapsed ? "hidden" : "flex")}>
        {!collapsed && children}
      </ul>
    </section>
  );
}
