"use client";

import { useTranslation } from "react-i18next";
import { formatUpdatedAt } from "@overtchat/shared";
import { useFormatLocale } from "@/components/I18nProvider";
import { useNow } from "@/lib/useNow";
import { cn } from "@/lib/utils";

export function MessageActions({
  show,
  alwaysVisible = false,
  children,
}: {
  show: boolean;
  alwaysVisible?: boolean;
  children: React.ReactNode;
}) {
  if (!show) return null;
  return (
    <div
      data-slot="message-actions"
      className={cn(
        "flex items-center gap-0.5 select-none",
        !alwaysVisible &&
          "opacity-0 motion-opacity group-hover:opacity-100 focus-within:opacity-100 has-[[data-popup-open]]:opacity-100 [@media(hover:none)]:opacity-100",
      )}
    >
      {children}
    </div>
  );
}

export function MessageActionButton({
  label,
  icon,
  className,
  ...props
}: React.ComponentProps<"button"> & {
  label: string;
  icon: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cn(
        "rounded-md p-1.5 text-muted-foreground motion-colors hover:bg-accent hover:text-foreground max-md:p-2.5 disabled:opacity-50 disabled:pointer-events-none",
        className,
      )}
      {...props}
    >
      {icon}
    </button>
  );
}

/** The model a router picked to write a reply. */
export function MessageRoutedModel({ label }: { label: string }) {
  const { t } = useTranslation();
  return (
    <span
      data-slot="message-routed-model"
      title={t("chat.messages.routedTo", { model: label })}
      className="max-w-48 truncate px-1.5 text-xs text-muted-foreground"
    >
      {label}
    </span>
  );
}

/**
 * When a message was sent, as a short relative label whose tooltip gives the
 * full date and time. Inside a bar that is always on screen, pass
 * `revealOnHover` so the label still waits for the pointer. Touch screens show
 * every bar permanently, so the label is left out there.
 */
export function MessageTime({
  at,
  revealOnHover = false,
}: {
  at: number;
  revealOnHover?: boolean;
}) {
  const { t } = useTranslation();
  const locale = useFormatLocale();
  const now = useNow(60_000);
  const date = new Date(at);
  const formattedDate = date.toLocaleString(locale, {
    dateStyle: "medium",
    timeStyle: "short",
  });
  return (
    <time
      data-slot="message-time"
      dateTime={date.toISOString()}
      title={formattedDate}
      className={cn(
        "px-1.5 text-xs whitespace-nowrap text-muted-foreground [@media(hover:none)]:hidden",
        revealOnHover &&
          "opacity-0 motion-opacity group-hover:opacity-100 group-focus-within:opacity-100",
      )}
    >
      {formatUpdatedAt(at, t, locale, now)}
    </time>
  );
}
