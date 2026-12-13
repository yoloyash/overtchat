import * as ScreenOrientation from "expo-screen-orientation";
import { useEffect } from "react";
import { useWindowDimensions } from "react-native";
import { TABLET_MIN_SHORTEST_SIDE } from "@/lib/layout";

/**
 * Phones stay in portrait as before; tablets may rotate.
 *
 * The native orientation config allows all orientations so tablets can turn.
 * Phones are locked back to portrait here.
 */
export function useResponsiveOrientation() {
  const { width, height } = useWindowDimensions();
  const tablet = Math.min(width, height) >= TABLET_MIN_SHORTEST_SIDE;

  useEffect(() => {
    const apply = tablet
      ? ScreenOrientation.unlockAsync()
      : ScreenOrientation.lockAsync(
          ScreenOrientation.OrientationLock.PORTRAIT_UP,
        );
    void apply.catch(() => {});
  }, [tablet]);
}
