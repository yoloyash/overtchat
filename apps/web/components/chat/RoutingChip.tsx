"use client";

import { useTranslation } from "react-i18next";
import { Sparkles } from "lucide-react";
import type { RoutingDecision } from "@overtchat/shared";

/**
 * What Auto chose for one reply. It renders from the reply's own metadata, so
 * a reloaded chat shows the same answer it did when it streamed.
 */
export function RoutingChip({
  decision,
  modelLabel,
}: {
  decision: RoutingDecision;
  modelLabel: string | null;
}) {
  const { t } = useTranslation();
  return (
    <p
      className="my-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground"
      data-routing-chip=""
      data-tier={decision.tier}
      title={decision.reason}
    >
      <span className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5">
        <Sparkles className="size-3" aria-hidden="true" />
        {t("chat.routing.chip", {
          tier: t(`chat.routing.tier.${decision.tier}`),
        })}
      </span>
      {modelLabel ? <span className="truncate">{modelLabel}</span> : null}
      {decision.fallbackFrom ? (
        <span className="text-[11px]">{t("chat.routing.fallback")}</span>
      ) : null}
      {decision.source === "heuristic" ? (
        <span className="text-[11px]">{t("chat.routing.rough")}</span>
      ) : null}
    </p>
  );
}
