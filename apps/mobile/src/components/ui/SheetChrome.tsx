import {
  BottomSheetBackdrop,
  BottomSheetHandle,
  type BottomSheetHandleProps,
  useBottomSheet,
} from "@gorhom/bottom-sheet";
import { type ComponentProps, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { BackHandler } from "react-native";

/**
 * The sheet library's backdrop, with its screen-reader text in the active
 * language. A sheet mounts it only while it is up, so this is also where
 * Android's Back closes the sheet instead of acting on the screen under it.
 */
export function SheetBackdrop(props: ComponentProps<typeof BottomSheetBackdrop>) {
  const { t } = useTranslation();
  const { close } = useBottomSheet();
  useEffect(() => {
    const listener = BackHandler.addEventListener("hardwareBackPress", () => {
      close();
      return true;
    });
    return () => listener.remove();
  }, [close]);
  return (
    <BottomSheetBackdrop
      accessibilityLabel={t("common.mobile.sheet.backdropLabel")}
      accessibilityHint={t("common.mobile.sheet.backdropHint")}
      {...props}
    />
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
