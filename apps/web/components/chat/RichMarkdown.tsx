"use client";

import type { ComponentProps, ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  CircleAlert,
  Info,
  Lightbulb,
  OctagonAlert,
  TriangleAlert,
} from "lucide-react";
import {
  defaultComponents,
  type Components,
  type ExtraProps,
} from "streamdown";
import {
  CALLOUT_TAG,
  isCalloutKind,
  type CalloutKind,
} from "@/lib/chat/callouts";
import { cn } from "@/lib/utils";

const CALLOUT_ICONS = {
  note: Info,
  tip: Lightbulb,
  important: CircleAlert,
  warning: TriangleAlert,
  caution: OctagonAlert,
} as const;

const CALLOUT_CLASSES: Record<CalloutKind, { surface: string; heading: string }> = {
  note: {
    surface: "border-s-sky-500/70 bg-sky-500/[0.06]",
    heading: "text-sky-700 dark:text-sky-300",
  },
  tip: {
    surface: "border-s-emerald-500/70 bg-emerald-500/[0.06]",
    heading: "text-emerald-700 dark:text-emerald-300",
  },
  important: {
    surface: "border-s-violet-500/70 bg-violet-500/[0.06]",
    heading: "text-violet-700 dark:text-violet-300",
  },
  warning: {
    surface: "border-s-amber-500/80 bg-amber-500/[0.07]",
    heading: "text-amber-700 dark:text-amber-300",
  },
  caution: {
    surface: "border-s-rose-500/70 bg-rose-500/[0.06]",
    heading: "text-rose-700 dark:text-rose-300",
  },
};

function ChatCallout(props: Record<string, unknown> & ExtraProps) {
  const { t } = useTranslation();
  const rawKind = typeof props.kind === "string" ? props.kind.toLowerCase() : "note";
  const kind = isCalloutKind(rawKind) ? rawKind : "note";
  const Icon = CALLOUT_ICONS[kind];
  const classes = CALLOUT_CLASSES[kind];

  return (
    <blockquote
      data-chat-callout={kind}
      className={cn(
        "my-4 rounded-xl border border-s-4 px-4 py-3 text-foreground not-italic",
        classes.surface,
      )}
    >
      <div
        data-chat-find-ignore=""
        className={cn("mb-2 flex items-center gap-2 text-sm font-semibold", classes.heading)}
      >
        <Icon aria-hidden="true" className="size-4 shrink-0" />
        <span>{t(`common.markdown.callouts.${kind}`)}</span>
      </div>
      <div className="space-y-2 [&>*:first-child]:mt-0 [&>*:last-child]:mb-0">
        {props.children as ReactNode}
      </div>
    </blockquote>
  );
}

type TableProps = ComponentProps<"table"> & ExtraProps;
type TableRowProps = ComponentProps<"tr"> & ExtraProps;
type TableCellProps = ComponentProps<"td"> & ExtraProps;

const DefaultTable = defaultComponents.table;
const DefaultRow = defaultComponents.tr;
const DefaultCell = defaultComponents.td;

function RichTable(props: TableProps) {
  return (
    <DefaultTable
      {...props}
      className={cn("min-w-[32rem]", props.className)}
    />
  );
}

function RichTableRow(props: TableRowProps) {
  return (
    <DefaultRow
      {...props}
      className={cn("transition-colors hover:bg-muted/30", props.className)}
    />
  );
}

function RichTableCell(props: TableCellProps) {
  return (
    <DefaultCell
      {...props}
      className={cn("align-top leading-relaxed", props.className)}
    />
  );
}

/** Extends Streamdown defaults so table copy, download and fullscreen keep working. */
export const RICH_MARKDOWN_COMPONENTS: Components = {
  [CALLOUT_TAG]: ChatCallout,
  table: RichTable,
  tr: RichTableRow,
  td: RichTableCell,
};
