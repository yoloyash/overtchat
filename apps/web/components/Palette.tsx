"use client";

import { useRef, useState, type ReactNode } from "react";
import { Dialog } from "@base-ui/react/dialog";
import { useTranslation } from "react-i18next";
import { Search, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { motionClasses } from "@/lib/motion";

export type PaletteRow =
  | { kind: "label"; id: string; label: string }
  | {
      kind: "item";
      id: string;
      /** How the row lays out its content. */
      className: string;
      content: ReactNode;
      onSelect: () => void;
    };

/**
 * A search box over a list that the arrow keys walk and Enter opens. Opening
 * it or changing the query selects the first row, so what leads the list is
 * what Enter opens. A row the reader moved to stays selected by its id while
 * the list changes under the same query.
 */
export function Palette({
  open,
  onOpenChange,
  title,
  placeholder,
  query,
  onQueryChange,
  rows,
  pending = false,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  placeholder: string;
  query: string;
  onQueryChange: (query: string) => void;
  rows: readonly PaletteRow[];
  /**
   * The rows are still those of an earlier query. They stay in view, but none
   * is selected and Enter waits, so it never opens a row of the old query.
   */
  pending?: boolean;
  /** What follows the list: that it is still searching, or found nothing. */
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const [selected, setSelected] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  // The selection belongs to one opening and one query.
  const [shown, setShown] = useState({ open, query });
  if (shown.open !== open || shown.query !== query) {
    setShown({ open, query });
    setSelected(null);
  }
  const items = rows.filter((row) => row.kind === "item");
  const active = pending
    ? undefined
    : (items.find((row) => row.id === selected) ?? items[0]);

  function move(delta: number) {
    if (items.length === 0 || !active) return;
    const next =
      items[(items.indexOf(active) + delta + items.length) % items.length];
    setSelected(next.id);
    listRef.current
      ?.querySelector<HTMLElement>(`[data-row-id="${CSS.escape(next.id)}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop
          className={cn("fixed inset-0 z-40 bg-black/40", motionClasses.overlay)}
        />
        <Dialog.Popup
          className={cn(
            "fixed left-1/2 top-[20%] z-50 w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 rounded-xl border bg-popover text-popover-foreground shadow-xl outline-none",
            motionClasses.palette,
          )}
        >
          <Dialog.Title className="sr-only">{title}</Dialog.Title>
          <div className="flex items-center gap-2 border-b px-3 py-2.5">
            <Search className="size-4 shrink-0 text-muted-foreground" />
            <input
              autoFocus
              value={query}
              onChange={(e) => {
                // A new query's first row is at the top of the list.
                if (listRef.current) listRef.current.scrollTop = 0;
                onQueryChange(e.target.value);
              }}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  move(1);
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  move(-1);
                } else if (
                  e.key === "Enter" &&
                  !e.nativeEvent.isComposing &&
                  e.nativeEvent.keyCode !== 229
                ) {
                  e.preventDefault();
                  active?.onSelect();
                }
              }}
              placeholder={placeholder}
              className="flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            />
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              aria-label={t("common.actions.close")}
              className="rounded p-1 text-muted-foreground motion-colors hover:bg-muted hover:text-foreground"
            >
              <X className="size-4" />
            </button>
          </div>
          <div ref={listRef} className="max-h-[50vh] overflow-y-auto p-1">
            {rows.map((row) =>
              row.kind === "label" ? (
                <div
                  key={row.id}
                  className="mt-2 mb-1 px-2 text-xs font-medium tracking-wide text-muted-foreground uppercase first:mt-1"
                >
                  {row.label}
                </div>
              ) : (
                <button
                  key={row.id}
                  type="button"
                  data-row-id={row.id}
                  data-active={row === active ? "" : undefined}
                  // A pointer that moves selects; rows passing under one that
                  // rests do not.
                  onPointerMove={() => {
                    if (!pending && selected !== row.id) setSelected(row.id);
                  }}
                  onClick={row.onSelect}
                  className={cn(
                    "w-full rounded-md px-2 py-1.5 text-left text-sm",
                    row.className,
                    row === active && "bg-accent text-accent-foreground",
                  )}
                >
                  {row.content}
                </button>
              ),
            )}
            {children}
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
