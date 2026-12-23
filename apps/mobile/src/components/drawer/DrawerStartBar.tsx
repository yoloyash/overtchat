import { Ionicons } from "@expo/vector-icons";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useTheme } from "@/lib/theme";
import { DrawerBarBackdrop } from "./DrawerBarBackdrop";

/** Room a list leaves at its end so its last row can scroll clear of the bar. */
export const DRAWER_START_BAR_SPACE = 76;

/**
 * The sidebar's search and start action in one capsule, floating over the end
 * of the list above the account, where the thumb reaches it. The search half
 * reads as a field; the start action is the round button at its end.
 */
export function DrawerStartBar({
  label,
  onStart,
  searchPlaceholder,
  searchLabel,
  onSearch,
}: {
  label: string;
  onStart: () => void;
  /** What the field shows; `searchLabel` is read out instead when longer. */
  searchPlaceholder: string;
  searchLabel: string;
  onSearch: () => void;
}) {
  const { colors, radii, fonts } = useTheme();
  return (
    <View style={styles.bar} pointerEvents="box-none">
      <DrawerBarBackdrop />
      <View
        style={[
          styles.capsule,
          {
            borderRadius: radii.pill,
            borderColor: colors.border,
            backgroundColor: colors.muted,
          },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={searchLabel}
          onPress={onSearch}
          style={({ pressed }) => [styles.search, { opacity: pressed ? 0.6 : 1 }]}
        >
          <Ionicons name="search-outline" size={17} color={colors.mutedForeground} />
          <Text
            numberOfLines={1}
            style={[
              styles.placeholder,
              { color: colors.mutedForeground, fontFamily: fonts.sansRegular },
            ]}
          >
            {searchPlaceholder}
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label}
          onPress={onStart}
          hitSlop={6}
          style={({ pressed }) => [
            styles.start,
            {
              borderRadius: radii.pill,
              backgroundColor: colors.primary,
              opacity: pressed ? 0.85 : 1,
              transform: [{ scale: pressed ? 0.94 : 1 }],
            },
          ]}
        >
          <Ionicons name="create-outline" size={17} color={colors.primaryForeground} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 18,
  },
  capsule: {
    height: 40,
    flexDirection: "row",
    alignItems: "center",
    borderWidth: StyleSheet.hairlineWidth,
    paddingLeft: 14,
    paddingRight: 4,
  },
  search: {
    flex: 1,
    alignSelf: "stretch",
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  placeholder: { flexShrink: 1, fontSize: 14 },
  start: {
    width: 32,
    height: 32,
    alignItems: "center",
    justifyContent: "center",
  },
});
