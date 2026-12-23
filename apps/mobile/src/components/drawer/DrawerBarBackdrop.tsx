import { StyleSheet, View } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { useTheme } from "@/lib/theme";

/** How far the list fades out above the bar. */
const FADE = 24;

/**
 * Behind the floating start bar: the sidebar's own colour, with the list
 * fading into it just above, so rows scrolling underneath never meet a hard edge.
 */
export function DrawerBarBackdrop() {
  const { colors } = useTheme();
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width="100%" height={FADE} style={styles.fade}>
        <Defs>
          <LinearGradient id="drawerBarFade" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={colors.card} stopOpacity={0} />
            <Stop offset="1" stopColor={colors.card} stopOpacity={1} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height={FADE} fill="url(#drawerBarFade)" />
      </Svg>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.card }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  fade: { position: "absolute", top: -FADE, left: 0, right: 0 },
});
