import { createContext, useContext, useEffect, useState } from "react";
import { formatResponseElapsed } from "@overtchat/shared/i18n";
import { useTranslation } from "react-i18next";
import { StyleSheet, Text, View } from "react-native";
import { useNow } from "@/lib/useNow";
import { useTheme } from "@/lib/theme";

export const ResponseStatusContext = createContext<{
  startedAt: number | null;
  visible: boolean;
} | null>(null);

export function useResponseStartedAt(inFlight: boolean) {
  const [startedAt, setStartedAt] = useState<number | null>(null);
  useEffect(() => {
    // Record the start once the status change has committed. Setting state
    // directly in the effect would trigger a cascading render.
    const timer = setTimeout(() => {
      setStartedAt(inFlight ? Date.now() : null);
    }, 0);
    return () => clearTimeout(timer);
  }, [inFlight]);
  return startedAt;
}

export function ElapsedChip() {
  const status = useContext(ResponseStatusContext);
  return status?.visible && status.startedAt !== null ? <Chip startedAt={status.startedAt} /> : null;
}

function Chip({ startedAt }: { startedAt: number }) {
  const { t } = useTranslation();
  const { colors, fonts } = useTheme();
  const elapsed = useNow(1_000) - startedAt;
  if (elapsed < 3_000) return null;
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
