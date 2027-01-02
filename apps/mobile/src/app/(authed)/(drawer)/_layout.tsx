import { Drawer } from "expo-router/drawer";
import { useTranslation } from "react-i18next";
import { getFocusedRouteNameFromRoute } from "expo-router/react-navigation";
import { AppDrawer } from "@/components/drawer/AppDrawer";
import { SidebarButton } from "@/components/drawer/SidebarButton";
import { useWideLayout } from "@/lib/layout";
import { useTabletSidebarPinned } from "@/lib/sidebarPref";
import { useTheme } from "@/lib/theme";
import { useWindowControlsInset } from "@/lib/windowControls";

export { RouteErrorBoundary as ErrorBoundary } from "@/components/RouteErrorBoundary";

const SIDEBAR_WIDTH = 300;

export default function DrawerLayout() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const wide = useWideLayout();
  const tabletSidebarPinned = useTabletSidebarPinned();
  // Beside the content on a wide screen, unless the user has hidden it.
  const sidebarPinned = wide && tabletSidebarPinned;
  // An iPad's window controls cover the window's top-left corner. That is
  // the header's button unless the sidebar stands there instead.
  const windowControls = useWindowControlsInset();
  const headerInset = Math.max(
    0,
    windowControls.left - (sidebarPinned ? SIDEBAR_WIDTH : 0),
  );
  return (
    <Drawer
      screenOptions={{
        drawerType: sidebarPinned ? "permanent" : "front",
        swipeEdgeWidth: sidebarPinned ? 0 : 32,
        drawerStyle: { backgroundColor: colors.card, width: SIDEBAR_WIDTH },
        overlayColor: sidebarPinned ? "transparent" : "rgba(0,0,0,0.4)",
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.foreground,
        headerShadowVisible: false,
        // The library's own labels for these two are English only.
        overlayAccessibilityLabel: t("sidebar.mobile.closeMenu"),
        headerLeft: ({ tintColor }) => <SidebarButton tintColor={tintColor} />,
        headerLeftContainerStyle: { paddingLeft: headerInset },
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
