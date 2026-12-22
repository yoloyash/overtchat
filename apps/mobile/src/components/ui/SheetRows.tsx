import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { Children, Fragment, isValidElement, useEffect, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Animated, {
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";
import { useTheme } from "@/lib/theme";

type IconName = React.ComponentProps<typeof Ionicons>["name"];

const SWITCH_SPRING = { damping: 18, stiffness: 260, mass: 0.6 };
const TRACK_WIDTH = 50;
const THUMB_SIZE = 24;
const THUMB_INSET = 3;
const THUMB_TRAVEL = TRACK_WIDTH - THUMB_SIZE - THUMB_INSET * 2;

/** Rows that belong together on one rounded surface, with a hairline between them. */
export function SheetRowGroup({ children }: { children: ReactNode }) {
  const { colors } = useTheme();
  const rows = Children.toArray(children).filter(isValidElement);
  return (
    <View style={[styles.group, { backgroundColor: colors.muted }]}>
      {rows.map((row, index) => (
        <Fragment key={row.key ?? index}>
          {index > 0 ? (
            <View style={[styles.divider, { backgroundColor: colors.border }]} />
          ) : null}
          {row}
        </Fragment>
      ))}
    </View>
  );
}

/**
 * A setting that is on or off. The whole row is the touch target, not only
 * the switch, so it is easy to hit with a thumb on a phone or tablet.
 */
export function SheetToggleRow({
  icon,
  label,
  description,
  value,
  disabled = false,
  onValueChange,
  accessibilityLabel,
}: {
  icon: IconName;
  label: string;
  description?: string;
  value: boolean;
  disabled?: boolean;
  onValueChange: (next: boolean) => void;
  accessibilityLabel?: string;
}) {
  const { colors, fonts } = useTheme();
  const progress = useSharedValue(value ? 1 : 0);

  useEffect(() => {
    progress.value = withSpring(value ? 1 : 0, SWITCH_SPRING);
  }, [progress, value]);

  const offColor = colors.input;
  const onColor = colors.highlight;
  const trackStyle = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(progress.value, [0, 1], [offColor, onColor]),
  }));
  const thumbStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: progress.value * THUMB_TRAVEL }],
  }));

  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={disabled ? description : undefined}
      accessibilityState={{ checked: value, disabled }}
      disabled={disabled}
      onPress={() => {
        Haptics.selectionAsync().catch(() => {});
        onValueChange(!value);
      }}
      style={({ pressed }) => [
        styles.row,
        {
          backgroundColor: value
            ? colors.highlightTint
            : pressed
              ? colors.accent
              : "transparent",
          opacity: disabled ? 0.5 : 1,
          transform: [{ scale: pressed ? 0.985 : 1 }],
        },
      ]}
    >
      <RowIcon icon={icon} active={value} />
      <RowText label={label} description={description} fonts={fonts} />
      <Animated.View style={[styles.track, trackStyle]}>
        <Animated.View style={[styles.thumb, thumbStyle]} />
      </Animated.View>
    </Pressable>
  );
}

/** A row that opens something, with a chevron instead of a switch. */
export function SheetActionRow({
  icon,
  label,
  description,
  disabled = false,
  onPress,
}: {
  icon: IconName;
  label: string;
  description?: string;
  disabled?: boolean;
  onPress?: () => void;
}) {
  const { colors, fonts } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={() => {
        Haptics.selectionAsync().catch(() => {});
        onPress?.();
      }}
      style={({ pressed }) => [
        styles.row,
        {
          backgroundColor: pressed ? colors.accent : "transparent",
          opacity: disabled ? 0.5 : 1,
          transform: [{ scale: pressed ? 0.985 : 1 }],
        },
      ]}
    >
      <RowIcon icon={icon} active={false} />
      <RowText label={label} description={description} fonts={fonts} />
      <Ionicons name="chevron-forward" size={18} color={colors.mutedForeground} />
    </Pressable>
  );
}

function RowIcon({ icon, active }: { icon: IconName; active: boolean }) {
  const { colors } = useTheme();
  return (
    <View
      style={[
        styles.icon,
        { backgroundColor: active ? colors.highlight : colors.accent },
      ]}
    >
      <Ionicons
        name={icon}
        size={18}
        color={active ? "#ffffff" : colors.popoverForeground}
      />
    </View>
  );
}

function RowText({
  label,
  description,
  fonts,
}: {
  label: string;
  description?: string;
  fonts: ReturnType<typeof useTheme>["fonts"];
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.text}>
      <Text
        style={[
          styles.label,
          { color: colors.popoverForeground, fontFamily: fonts.sansMedium },
        ]}
      >
        {label}
      </Text>
      {description ? (
        <Text
          style={[
            styles.description,
            { color: colors.mutedForeground, fontFamily: fonts.sansRegular },
          ]}
        >
          {description}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { borderRadius: 16, overflow: "hidden" },
  divider: { height: StyleSheet.hairlineWidth, marginLeft: 62 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 64,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  icon: {
    width: 36,
    height: 36,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
  },
  text: { flex: 1, minWidth: 0 },
  label: { fontSize: 15 },
  description: { fontSize: 12.5, lineHeight: 17, marginTop: 2 },
  track: {
    width: TRACK_WIDTH,
    height: THUMB_SIZE + THUMB_INSET * 2,
    borderRadius: (THUMB_SIZE + THUMB_INSET * 2) / 2,
    padding: THUMB_INSET,
  },
  thumb: {
    width: THUMB_SIZE,
    height: THUMB_SIZE,
    borderRadius: THUMB_SIZE / 2,
    backgroundColor: "#ffffff",
    shadowColor: "#000000",
    shadowOpacity: 0.25,
    shadowRadius: 2,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
});
