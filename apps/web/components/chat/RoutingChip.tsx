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
      data-rule-fired={decision.ruleFired}
      data-score={decision.score ?? undefined}
      title={decision.reason}
    >
      <span className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5">
        <Sparkles className="size-3" aria-hidden="true" />
        {t("chat.routing.chip", {
          rule: t(`chat.routing.rule.${decision.ruleFired}`),
        })}
      </span>
      {modelLabel ? <span className="truncate">{modelLabel}</span> : null}
      {decision.score !== null ? (
        <span className="text-[11px]">
          {t("chat.routing.score", { score: decision.score.toFixed(2) })}
        </span>
      ) : null}
      {decision.matchedRuleId ? (
        <span className="text-[11px] text-muted-foreground/80">
          {t("chat.routing.ruleId", { id: decision.matchedRuleId })}
        </span>
      ) : null}
      {decision.fallbackFrom ? (
        <span className="text-[11px]">{t("chat.routing.fallback")}</span>
      ) : null}
    </p>
  );
}
