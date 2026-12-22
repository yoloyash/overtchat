import type { TFunction } from "i18next";

export function formatResponseElapsed(milliseconds: number, t: TFunction): string {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));
  if (seconds < 60) return t("chat.activity.elapsed.seconds", { seconds });
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) {
    return seconds % 60 === 0
      ? t("chat.activity.elapsed.minutes", { minutes })
      : t("chat.activity.elapsed.minutesSeconds", { minutes, seconds: seconds % 60 });
  }
  const hours = Math.floor(minutes / 60);
  return minutes % 60 === 0
    ? t("chat.activity.elapsed.hours", { hours })
    : t("chat.activity.elapsed.hoursMinutes", { hours, minutes: minutes % 60 });
}
