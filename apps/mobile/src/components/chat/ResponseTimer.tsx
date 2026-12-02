import { createContext, useContext } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { StyleSheet, Text, View } from "react-native";
import { useNow } from "@/lib/useNow";
import { useTheme } from "@/lib/theme";

/** When the response being written was requested; null while none is. */
export const ResponseStartContext = createContext<number | null>(null);

// Shorter waits pass without a count, so a quick reply stays uncluttered.
const SHOW_AFTER_MS = 3_000;

/** "42s", "3m", "3m 8s", "1h", "1h 5m" — a whole unit drops its zero remainder. */
export function formatResponseElapsed(milliseconds: number, t: TFunction): string {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));
  if (seconds < 60) return t("chat.activity.elapsed.seconds", { seconds });
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60)
    return seconds % 60 === 0
      ? t("chat.activity.elapsed.minutes", { minutes })
      : t("chat.activity.elapsed.minutesSeconds", { minutes, seconds: seconds % 60 });
  const hours = Math.floor(minutes / 60);
  return minutes % 60 === 0
    ? t("chat.activity.elapsed.hours", { hours })
    : t("chat.activity.elapsed.hoursMinutes", { hours, minutes: minutes % 60 });
}

/** How long the pending response has taken, as a chip beside its status. */
export function ElapsedChip() {
  const startedAt = useContext(ResponseStartContext);
  return startedAt === null ? null : <Chip startedAt={startedAt} />;
}

function Chip({ startedAt }: { startedAt: number }) {
  const { t } = useTranslation();
  const { colors, fonts } = useTheme();
  const elapsed = useNow(1_000) - startedAt;
  if (elapsed < SHOW_AFTER_MS) return null;
  return (
    <View
      // The status line announces the state; a ticking count would be re-read every second.
      importantForAccessibility="no-hide-descendants"
      style={[styles.chip, { backgroundColor: colors.muted, borderColor: colors.border }]}
    >
      <Text style={[styles.text, { color: colors.mutedForeground, fontFamily: fonts.sansMedium }]}>
        {formatResponseElapsed(elapsed, t)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  chip: {
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 8,
    paddingVertical: 1,
  },
  text: { fontSize: 11, lineHeight: 16, fontVariant: ["tabular-nums"] },
});
