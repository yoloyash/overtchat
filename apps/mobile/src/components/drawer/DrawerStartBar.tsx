import { Ionicons } from "@expo/vector-icons";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useTheme } from "@/lib/theme";

/**
 * The sidebar's start action and search, kept at the bottom above the account
 * so the thumb reaches them without stretching to the top of the screen.
 */
export function DrawerStartBar({
  label,
  onStart,
  searchLabel,
  onSearch,
}: {
  label: string;
  onStart: () => void;
  searchLabel: string;
  onSearch: () => void;
}) {
  const { colors, radii, fonts } = useTheme();
  return (
    <View style={styles.bar}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={onStart}
        style={({ pressed }) => [
          styles.start,
          {
            backgroundColor: colors.primary,
            borderRadius: radii.pill,
            opacity: pressed ? 0.85 : 1,
            transform: [{ scale: pressed ? 0.98 : 1 }],
          },
        ]}
      >
        <Ionicons name="create-outline" size={19} color={colors.primaryForeground} />
        <Text
          numberOfLines={1}
          style={[
            styles.startText,
            { color: colors.primaryForeground, fontFamily: fonts.sansSemiBold },
          ]}
        >
          {label}
        </Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={searchLabel}
        onPress={onSearch}
        style={({ pressed }) => [
          styles.search,
          {
            borderRadius: radii.pill,
            borderColor: colors.border,
            backgroundColor: pressed ? colors.accent : colors.muted,
          },
        ]}
      >
        <Ionicons name="search-outline" size={20} color={colors.foreground} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 4,
  },
  start: {
    flex: 1,
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 16,
  },
  startText: { fontSize: 15, flexShrink: 1 },
  search: {
    width: 48,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: StyleSheet.hairlineWidth,
  },
});
