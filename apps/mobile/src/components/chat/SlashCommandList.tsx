import { Ionicons } from "@expo/vector-icons";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useTheme } from "@/lib/theme";

export interface SlashCommandRow {
  name: string;
  description: string;
  icon: keyof typeof Ionicons.glyphMap;
  disabled?: boolean;
  onPress: () => void;
}

/** The commands a draft starting with "/" can run, listed above the composer. */
export function SlashCommandList({ rows }: { rows: readonly SlashCommandRow[] }) {
  const { colors, fonts, radii } = useTheme();
  return (
    <View
      style={[
        styles.list,
        {
          backgroundColor: colors.popover,
          borderColor: colors.border,
          borderRadius: radii.xl,
        },
      ]}
    >
      <ScrollView keyboardShouldPersistTaps="handled" style={styles.scroll}>
        {rows.map((row) => (
          <Pressable
            key={row.name}
            accessibilityRole="button"
            accessibilityLabel={`/${row.name}`}
            accessibilityHint={row.description}
            accessibilityState={{ disabled: !!row.disabled }}
            disabled={row.disabled}
            onPress={row.onPress}
            style={({ pressed }) => [
              styles.row,
              {
                backgroundColor: pressed ? colors.accent : "transparent",
                opacity: row.disabled ? 0.45 : 1,
                borderRadius: radii.lg,
              },
            ]}
          >
            <Ionicons name={row.icon} size={18} color={colors.mutedForeground} />
            <View style={styles.copy}>
              <Text
                numberOfLines={1}
                style={{
                  color: colors.popoverForeground,
                  fontFamily: fonts.sansSemiBold,
                  fontSize: 14,
                }}
              >
                /{row.name}
              </Text>
              <Text
                numberOfLines={2}
                style={{
                  color: colors.mutedForeground,
                  fontFamily: fonts.sansRegular,
                  fontSize: 12,
                  lineHeight: 16,
                }}
              >
                {row.description}
              </Text>
            </View>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  list: {
    borderWidth: StyleSheet.hairlineWidth,
    padding: 4,
    overflow: "hidden",
  },
  scroll: { maxHeight: 240 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 10,
    paddingVertical: 9,
  },
  copy: { flex: 1, minWidth: 0, gap: 1 },
});
