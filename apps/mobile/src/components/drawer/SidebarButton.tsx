import { Feather } from "@expo/vector-icons";
import { DrawerToggleButton } from "expo-router/drawer";
import { HeaderButton } from "expo-router/react-navigation";
import type { ColorValue } from "react-native";
import { StyleSheet } from "react-native";
import { useTranslation } from "react-i18next";
import { useWideLayout } from "@/lib/layout";
import { setTabletSidebarPinned, useTabletSidebarPinned } from "@/lib/sidebarPref";

/**
 * The header button for the sidebar. On a phone it opens the drawer. On a
 * screen wide enough to keep the sidebar beside the content it hides the
 * sidebar and brings it back, and the choice is kept across launches.
 */
export function SidebarButton({ tintColor }: { tintColor?: ColorValue }) {
  const { t } = useTranslation();
  const wide = useWideLayout();
  const pinned = useTabletSidebarPinned();
  if (!wide) {
    return (
      <DrawerToggleButton
        tintColor={tintColor}
        accessibilityLabel={t("sidebar.mobile.openMenu")}
      />
    );
  }
  // An icon takes a color string or a platform color, not a processed number.
  const iconColor = typeof tintColor === "number" ? undefined : (tintColor ?? undefined);
  return (
    <HeaderButton
      accessibilityLabel={
        pinned ? t("sidebar.toggle.collapse") : t("sidebar.toggle.open")
      }
      onPress={() => setTabletSidebarPinned(!pinned)}
    >
      <Feather name="sidebar" size={22} color={iconColor} style={styles.icon} />
    </HeaderButton>
  );
}

const styles = StyleSheet.create({
  // The same 24-point box with the same margins as the drawer button.
  icon: { marginVertical: 9, marginHorizontal: 6 },
});
