import { Ionicons } from "@expo/vector-icons";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useTheme } from "@/lib/theme";
import { DrawerBarBackdrop } from "./DrawerBarBackdrop";

/** Room a list leaves at its end so its last row can scroll clear of the bar. */
export const DRAWER_START_BAR_SPACE = 76;

/**
 * The sidebar's start action and search, floating over the end of the list
 * above the account, where the thumb reaches them.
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
    <View style={styles.bar} pointerEvents="box-none">
      <DrawerBarBackdrop />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={onStart}
        hitSlop={{ top: 4, bottom: 4 }}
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
        <Ionicons name="create-outline" size={17} color={colors.primaryForeground} />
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
        hitSlop={4}
        style={({ pressed }) => [
          styles.search,
          {
            borderRadius: radii.pill,
            borderColor: colors.border,
            backgroundColor: pressed ? colors.accent : colors.muted,
          },
        ]}
      >
        <Ionicons name="search-outline" size={18} color={colors.foreground} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 18,
  },
  start: {
    flex: 1,
    height: 40,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    paddingHorizontal: 14,
  },
  startText: { fontSize: 14, flexShrink: 1 },
  search: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: StyleSheet.hairlineWidth,
  },
});
