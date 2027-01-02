import {
  BottomSheetBackdrop,
  BottomSheetHandle,
  type BottomSheetHandleProps,
  useBottomSheet,
} from "@gorhom/bottom-sheet";
import { BlurTargetView, BlurView } from "expo-blur";
import {
  type ComponentProps,
  type ComponentRef,
  createRef,
  type ReactNode,
  useEffect,
} from "react";
import { useTranslation } from "react-i18next";
import { BackHandler, Platform, StyleSheet, type View } from "react-native";
import { useTheme } from "@/lib/theme";

/**
 * What a sheet's backdrop blurs: the app's screens. One target serves every
 * sheet, and the sheets render outside it, so a blur never blurs itself.
 */
const sheetBlurTarget = createRef<ComponentRef<typeof View>>();

/**
 * Android blurs efficiently only from Android 12 (API 31); older devices and
 * other platforms without a native blur get the plain dimmed backdrop.
 */
const CAN_BLUR =
  Platform.OS === "ios" ||
  (Platform.OS === "android" && typeof Platform.Version === "number" && Platform.Version >= 31);

/** Wraps the screens so an open sheet can blur them. Rendered once, at the app root. */
export function SheetBlurTarget({ children }: { children: ReactNode }) {
  return (
    <BlurTargetView ref={sheetBlurTarget} style={styles.fill}>
      {children}
    </BlurTargetView>
  );
}

/**
 * The sheet library's backdrop, with its screen-reader text in the active
 * language, over a blur of the screen where the device can draw one. A sheet
 * mounts it only while it is up, so this is also where Android's Back closes
 * the sheet instead of acting on the screen under it.
 */
export function SheetBackdrop(props: ComponentProps<typeof BottomSheetBackdrop>) {
  const { t } = useTranslation();
  const { scheme } = useTheme();
  const { close } = useBottomSheet();
  useEffect(() => {
    const listener = BackHandler.addEventListener("hardwareBackPress", () => {
      close();
      return true;
    });
    return () => listener.remove();
  }, [close]);
  if (!CAN_BLUR) {
    return (
      <BottomSheetBackdrop
        accessibilityLabel={t("common.mobile.sheet.backdropLabel")}
        accessibilityHint={t("common.mobile.sheet.backdropHint")}
        {...props}
      />
    );
  }
  // The backdrop fades in as a whole, so the blur and the dimming over it
  // come and go together with the sheet.
  return (
    <BottomSheetBackdrop
      accessibilityLabel={t("common.mobile.sheet.backdropLabel")}
      accessibilityHint={t("common.mobile.sheet.backdropHint")}
      {...props}
      opacity={1}
      style={[props.style, styles.blurredBackdrop]}
    >
      <BlurView
        blurTarget={sheetBlurTarget}
        blurMethod="dimezisBlurViewSdk31Plus"
        intensity={scheme === "dark" ? 24 : 18}
        tint={scheme === "dark" ? "dark" : "light"}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />
    </BottomSheetBackdrop>
  );
}

/** The sheet library's drag handle, with its screen-reader text in the active language. */
export function SheetHandle(props: BottomSheetHandleProps) {
  const { t } = useTranslation();
  return (
    <BottomSheetHandle
      accessibilityLabel={t("common.mobile.sheet.handleLabel")}
      accessibilityHint={t("common.mobile.sheet.handleHint")}
      {...props}
    />
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  blurredBackdrop: { backgroundColor: "rgba(0, 0, 0, 0.32)" },
});
