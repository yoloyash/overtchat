import { Drawer } from "expo-router/drawer";
import { DrawerToggleButton } from "expo-router/build/react-navigation/drawer";
import { useTranslation } from "react-i18next";
import { getFocusedRouteNameFromRoute } from "expo-router/react-navigation";
import { useWindowDimensions } from "react-native";
import { AppDrawer } from "@/components/drawer/AppDrawer";
import { TABLET_BREAKPOINT } from "@/lib/layout";
import { useTheme } from "@/lib/theme";

export { RouteErrorBoundary as ErrorBoundary } from "@/components/RouteErrorBoundary";

export default function DrawerLayout() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const tablet = width >= TABLET_BREAKPOINT;
  return (
    <Drawer
      screenOptions={{
        drawerType: tablet ? "permanent" : "front",
        swipeEdgeWidth: tablet ? 0 : 32,
        drawerStyle: { backgroundColor: colors.card, width: 300 },
        overlayColor: tablet ? "transparent" : "rgba(0,0,0,0.4)",
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.foreground,
        headerShadowVisible: false,
        // The library's own labels for these two are English only.
        overlayAccessibilityLabel: t("sidebar.mobile.closeMenu"),
        // A pinned sidebar needs no toggle; the chat content keeps the full
        // width next to it.
        headerLeft: tablet
          ? () => null
          : (props) => (
              <DrawerToggleButton {...props} accessibilityLabel={t("sidebar.mobile.openMenu")} />
            ),
      }}
      // Android Back returns to the screen the user came from, so leaving an
      // agent conversation lands on the list or chat that opened it.
      backBehavior="history"
      drawerContent={(props) => <AppDrawer {...props} pinned={tablet} />}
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
