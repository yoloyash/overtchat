"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { Dialog } from "@base-ui/react/dialog";
import { SidebarContext, type ChatPinFocusRequest } from "@/components/sidebar-context";
import { SearchChatsPalette } from "@/components/SearchChatsPalette";
import { sidebarModeAt } from "@/components/SidebarModeToggle";
import { SearchAgentsPalette } from "@/components/agents/SearchAgentsPalette";
import { useLocalStorage } from "@/lib/useLocalStorage";
import {
  CHAT_WIDTH_STORAGE_KEY,
  DEFAULT_CHAT_WIDTH,
  applyChatWidth,
  type ChatWidth,
} from "@/lib/chat-width";
import {
  SIDEBAR_COLLAPSED_ATTRIBUTE,
  SIDEBAR_COLLAPSED_STORAGE_KEY,
} from "@/lib/sidebar";
import { useIsMobile } from "@/lib/useIsMobile";
import { desktopBridge } from "@/lib/desktop";
import { motionClasses } from "@/lib/motion";
import { cn } from "@/lib/utils";

export function AppShell({
  sidebar,
  children,
}: {
  sidebar: React.ReactNode;
  children: React.ReactNode;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  const [openMobileRoute, setOpenMobileRoute] = useState<string | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [collapsed, setStoredCollapsed] = useLocalStorage<boolean>(
    SIDEBAR_COLLAPSED_STORAGE_KEY,
    false,
  );
  const [chatWidth] = useLocalStorage<ChatWidth>(
    CHAT_WIDTH_STORAGE_KEY,
    DEFAULT_CHAT_WIDTH,
  );
  const drawerRef = useRef<HTMLElement | null>(null);
  const pinFocusRef = useRef<ChatPinFocusRequest | null>(null);
  const routeKey = useLocation({ select: (location) => location.href });
  const pathname = useLocation({ select: (location) => location.pathname });
  const openMobile = isMobile && openMobileRoute === routeKey;

  const openPalette = useCallback(() => setPaletteOpen(true), []);
  const closeMobile = useCallback(() => setOpenMobileRoute(null), []);
  const setOpenMobile = useCallback(
    (next: boolean) => setOpenMobileRoute(next ? routeKey : null),
    [routeKey],
  );
  const setCollapsed = useCallback(
    (next: boolean) => {
      document.documentElement.toggleAttribute(
        SIDEBAR_COLLAPSED_ATTRIBUTE,
        next,
      );
      setStoredCollapsed(next);
    },
    [setStoredCollapsed],
  );
  const openSidebar = useCallback(() => {
    if (isMobile) {
      setOpenMobile(true);
    } else {
      setCollapsed(false);
    }
  }, [isMobile, setCollapsed, setOpenMobile]);
  const closeSidebar = useCallback(() => {
    if (isMobile) {
      closeMobile();
    } else {
      setCollapsed(true);
    }
  }, [closeMobile, isMobile, setCollapsed]);

  useLayoutEffect(() => {
    document.documentElement.toggleAttribute(
      SIDEBAR_COLLAPSED_ATTRIBUTE,
      collapsed,
    );
  }, [collapsed]);

  // The chat width set in this or another tab of the same browser.
  useLayoutEffect(() => applyChatWidth(chatWidth), [chatWidth]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      const key = e.key.toLowerCase();
      if (key === "k" && !e.shiftKey) {
        e.preventDefault();
        setPaletteOpen(true);
      } else if (key === "o" && e.shiftKey) {
        e.preventDefault();
        closeMobile();
        void navigate({ to: "/" });
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [closeMobile, navigate]);

  // Menu commands from the desktop app.
  useEffect(() => {
    return desktopBridge()?.onCommand((command) => {
      if (command === "new-chat") {
        closeMobile();
        void navigate({ to: "/" });
      } else if (command === "search-chats") {
        setPaletteOpen(true);
      } else if (command === "open-settings") {
        closeMobile();
        void navigate({ to: "/settings" });
      } else if (command === "toggle-sidebar") {
        if (isMobile) setOpenMobile(!openMobile);
        else setCollapsed(!collapsed);
      }
    });
  }, [closeMobile, collapsed, isMobile, navigate, openMobile, setCollapsed, setOpenMobile]);

  return (
    <SidebarContext.Provider
      value={{
        collapsed,
        openSidebar,
        closeSidebar,
        closeMobile,
        openPalette,
        drawerRef,
        pinFocusRef,
      }}
    >
      <Dialog.Root
        open={openMobile}
        onOpenChange={setOpenMobile}
        onOpenChangeComplete={(open) => {
          if (!open) setOpenMobileRoute(null);
        }}
      >
        <div className="box-border flex h-dvh overflow-hidden bg-background pt-[env(safe-area-inset-top)]">
          <div
            data-desktop-sidebar
            aria-hidden={collapsed}
            inert={collapsed}
            className={cn(
              "relative hidden h-full shrink-0 motion-width md:block",
              collapsed ? "w-0" : "w-64",
            )}
          >
            <div
              data-desktop-sidebar-panel
              className={cn(
                "absolute inset-y-0 left-0 flex w-64 motion-transform",
                collapsed && "-translate-x-full",
              )}
            >
              {sidebar}
            </div>
          </div>
          <Dialog.Portal>
            <Dialog.Backdrop
              className={`fixed inset-0 z-40 bg-black/40 md:hidden ${motionClasses.overlay}`}
            />
            <Dialog.Popup
              ref={drawerRef as React.RefObject<HTMLDivElement>}
              className="fixed inset-y-0 left-0 z-50 box-border flex bg-sidebar pt-[env(safe-area-inset-top)] motion-transform data-[ending-style]:-translate-x-full data-[starting-style]:-translate-x-full md:hidden"
            >
              <Dialog.Title className="sr-only">{t("app.shell.navigation")}</Dialog.Title>
              {sidebar}
            </Dialog.Popup>
          </Dialog.Portal>
          <main className="flex flex-1 flex-col overflow-hidden">
            {children}
          </main>
        </div>
      </Dialog.Root>
      {/* The palette searches what the sidebar lists: chats, or agent sessions. */}
      {sidebarModeAt(pathname) === "agents" ? (
        <SearchAgentsPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
      ) : (
        <SearchChatsPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
      )}
    </SidebarContext.Provider>
  );
}
