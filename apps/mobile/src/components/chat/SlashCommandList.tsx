import { Ionicons } from "@expo/vector-icons";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useTheme } from "@/lib/theme";

export interface SlashCommandRow {
  /** Name without the leading slash, shown beside the title as "/name". */
  name: string;
  title: string;
  description: string;
  icon: keyof typeof Ionicons.glyphMap;
  /** A switch that is on, such as web search for this message. */
  active?: boolean;
  /** Why the command cannot run now. Disables the row and replaces its description. */
  unavailableReason?: string;
  onPress: () => void;
}

export interface SlashCommandSection {
  label: string;
  rows: readonly SlashCommandRow[];
}

/** The commands a draft starting with "/" can run, listed above the composer. */
export function SlashCommandList({
  sections,
}: {
  sections: readonly SlashCommandSection[];
}) {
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
        {sections.map((section) => (
          <View key={section.label}>
            <Text
              accessibilityRole="header"
              numberOfLines={1}
              style={[
                styles.sectionLabel,
                { color: colors.mutedForeground, fontFamily: fonts.sansMedium },
              ]}
            >
              {section.label}
            </Text>
            {section.rows.map((row) => {
              const disabled = row.unavailableReason !== undefined;
              return (
                <Pressable
                  key={row.name}
                  accessibilityRole="button"
                  accessibilityLabel={`${row.title}, /${row.name}`}
                  accessibilityHint={row.unavailableReason ?? row.description}
                  accessibilityState={{ disabled, selected: !!row.active }}
                  disabled={disabled}
                  onPress={row.onPress}
                  style={({ pressed }) => [
                    styles.row,
                    {
                      backgroundColor: pressed ? colors.accent : "transparent",
                      opacity: disabled ? 0.5 : 1,
                      borderRadius: radii.lg,
                    },
                  ]}
                >
                  <Ionicons name={row.icon} size={18} color={colors.mutedForeground} />
                  <View style={styles.copy}>
                    <View style={styles.titleRow}>
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.title,
                          {
                            color: colors.popoverForeground,
                            fontFamily: fonts.sansSemiBold,
                          },
                        ]}
                      >
                        {row.title}
                      </Text>
                      <Text
                        numberOfLines={1}
                        style={{
                          color: colors.mutedForeground,
                          fontFamily: fonts.mono,
                          fontSize: 12,
                        }}
                      >
                        /{row.name}
                      </Text>
                    </View>
                    <Text
                      numberOfLines={2}
                      style={{
                        color: colors.mutedForeground,
                        fontFamily: fonts.sansRegular,
                        fontSize: 12,
                        lineHeight: 16,
                      }}
                    >
                      {row.unavailableReason ?? row.description}
                    </Text>
                  </View>
                  {row.active ? (
                    <Ionicons name="checkmark" size={16} color={colors.mutedForeground} />
                  ) : null}
                </Pressable>
              );
            })}
          </View>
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
  // Tall enough to cut a row in half, which shows there is more to scroll to.
  scroll: { maxHeight: 288 },
  sectionLabel: {
    paddingHorizontal: 10,
    paddingTop: 8,
    paddingBottom: 4,
    fontSize: 11,
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 10,
    paddingVertical: 9,
  },
  copy: { flex: 1, minWidth: 0, gap: 1 },
  titleRow: { flexDirection: "row", alignItems: "baseline", gap: 6 },
  title: { flexShrink: 1, fontSize: 14 },
});
