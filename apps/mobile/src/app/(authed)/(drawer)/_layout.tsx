import { Ionicons } from "@expo/vector-icons";
import { Drawer } from "expo-router/drawer";
import { DrawerToggleButton } from "expo-router/build/react-navigation/drawer";
import { useTranslation } from "react-i18next";
import { getFocusedRouteNameFromRoute } from "expo-router/react-navigation";
import { Pressable, useWindowDimensions } from "react-native";
import { AppDrawer } from "@/components/drawer/AppDrawer";
import { TABLET_BREAKPOINT } from "@/lib/layout";
import { setTabletSidebarPinned, useTabletSidebarPinned } from "@/lib/sidebarPref";
import { useTheme } from "@/lib/theme";

export { RouteErrorBoundary as ErrorBoundary } from "@/components/RouteErrorBoundary";

export default function DrawerLayout() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const tablet = width >= TABLET_BREAKPOINT;
  const tabletSidebarPinned = useTabletSidebarPinned();
  const sidebarPinned = tablet && tabletSidebarPinned;
  return (
    <Drawer
      screenOptions={{
        drawerType: sidebarPinned ? "permanent" : "front",
        swipeEdgeWidth: sidebarPinned ? 0 : 32,
        drawerStyle: { backgroundColor: colors.card, width: 300 },
        overlayColor: sidebarPinned ? "transparent" : "rgba(0,0,0,0.4)",
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.foreground,
        headerShadowVisible: false,
        // The library's own labels for these two are English only.
        overlayAccessibilityLabel: t("sidebar.mobile.closeMenu"),
        // Tablets can collapse the pinned sidebar from the header. Once hidden,
        // the same button brings it back; phones keep the regular drawer toggle.
        headerLeft: tablet
          ? () => (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  tabletSidebarPinned
                    ? t("sidebar.mobile.closeMenu")
                    : t("sidebar.mobile.openMenu")
                }
                hitSlop={10}
                onPress={() => setTabletSidebarPinned(!tabletSidebarPinned)}
                style={{ paddingHorizontal: 12, paddingVertical: 8 }}
              >
                <Ionicons
                  name={tabletSidebarPinned ? "chevron-back" : "menu"}
                  size={24}
                  color={colors.foreground}
                />
              </Pressable>
            )
          : (props) => (
              <DrawerToggleButton {...props} accessibilityLabel={t("sidebar.mobile.openMenu")} />
            ),
      }}
      // Android Back returns to the screen the user came from, so leaving an
      // agent conversation lands on the list or chat that opened it.
      backBehavior="history"
      drawerContent={(props) => <AppDrawer {...props} pinned={sidebarPinned} />}
    >
      <Drawer.Screen name="chat" />
      {/* A conversation is a destination like a chat: the menu button opens
          the drawer. The Agents stack below holds the new-session home,
          history and folders. */}
      <Drawer.Screen
        name="agent/[id]"
        options={{ title: "", headerTitleAlign: "left" }}
      />
      <Drawer.Screen
        name="agents"
        options={({ route }) => ({
          headerShown: false,
          // Deeper agent screens keep their native Back gesture. The menu
          // button still opens the drawer from a conversation.
          swipeEnabled: (getFocusedRouteNameFromRoute(route) ?? "index") === "index",
        })}
      />
    </Drawer>
  );
}
