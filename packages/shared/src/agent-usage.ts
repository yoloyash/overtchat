import type { TFunction } from "i18next";
import type { AgentUsageSnapshot } from "@overtchat/agent-bridge";

/** `max_5x` → `Max 5x`, for the plan line under the usage title. */
export function formatAgentPlanType(value: string): string {
  return value
    .replace(/_/gu, " ")
    .replace(/\b\w/gu, (character) => character.toUpperCase());
}

/** A limit window's length, in whole days or hours where it divides evenly. */
export function formatAgentUsageWindowDuration(
  minutes: number,
  t: TFunction,
): string {
  if (minutes % (24 * 60) === 0) {
    return t("agents.dialogs.durationDays", { count: minutes / (24 * 60) });
  }
  if (minutes % 60 === 0) {
    return t("agents.dialogs.durationHours", { count: minutes / 60 });
  }
  return t("agents.dialogs.durationMinutes", { minutes });
}

/** "Resets in 3h" within two days, otherwise a short date and time. */
export function formatAgentUsageReset(
  timestampSeconds: number,
  t: TFunction,
  locale: string,
  now = Date.now(),
): string {
  const date = new Date(timestampSeconds * 1_000);
  const delta = date.getTime() - now;
  if (delta > 0 && delta < 48 * 60 * 60 * 1_000) {
    const hours = Math.max(1, Math.ceil(delta / (60 * 60 * 1_000)));
    return t("agents.dialogs.resetsInHours", { hours });
  }
  return t("agents.dialogs.resetsAt", {
    time: date.toLocaleString(locale, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }),
  });
}

export type AgentUsageActivityRow = {
  key: string;
  label: string;
  value: string;
};

/** The account activity figures a provider reported, formatted for display. */
export function agentUsageActivityRows(
  activity: AgentUsageSnapshot["activity"],
  t: TFunction,
  locale: string,
): AgentUsageActivityRow[] {
  const rows = [
    ["lifetimeTokens", activity?.lifetimeTokens, false],
    ["currentStreak", activity?.currentStreakDays, true],
    ["longestStreak", activity?.longestStreakDays, true],
    ["peakDailyTokens", activity?.peakDailyTokens, false],
  ] as const;
  return rows.flatMap(([key, value, days]) => {
    if (typeof value !== "number") return [];
    const formatted = value.toLocaleString(locale);
    return [
      {
        key,
        label: t(`agents.dialogs.${key}`),
        value: days
          ? t("agents.dialogs.streakDays", { value: formatted })
          : formatted,
      },
    ];
  });
}
