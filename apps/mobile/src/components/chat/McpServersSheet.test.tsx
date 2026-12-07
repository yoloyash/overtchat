import React, { act, useRef, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import {
  chatMcpServers,
  toggleChatMcpServer,
} from "@overtchat/shared";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { I18nextProvider } from "react-i18next";
import { i18n } from "@overtchat/shared/i18n";

vi.mock("@expo/vector-icons", () => ({
  Ionicons: ({ name }: { name: string }) => <i data-icon={name} />,
}));
vi.mock("expo-localization", () => ({
  getLocales: () => [{ languageTag: "en-US" }],
  useLocales: () => [{ languageTag: "en-US" }],
}));
vi.mock("expo-secure-store", () => ({
  getItem: () => null,
  setItem: () => {},
  deleteItemAsync: async () => {},
}));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock("@/components/ui/SheetChrome", () => ({
  SheetBackdrop: () => null,
  SheetHandle: () => null,
}));
vi.mock("@/lib/theme", () => ({
  useTheme: () => ({
    colors: {
      background: "#000",
      border: "#333",
      muted: "#222",
      mutedForeground: "#888",
      popover: "#111",
      popoverForeground: "#fff",
      primary: "#9c6",
    },
    radii: { lg: 12, xl: 16 },
    fonts: {
      sansRegular: "System",
      sansMedium: "System",
      serifSemiBold: "System",
    },
  }),
}));
vi.mock("@gorhom/bottom-sheet", async () => {
  const { useState, useImperativeHandle, forwardRef } = await import("react");
  const { View } = await import("react-native");
  return {
    BottomSheetBackdrop: View,
    BottomSheetView: View,
    BottomSheetScrollView: View,
    BottomSheetModal: forwardRef(
      ({ children }: { children: ReactNode }, ref) => {
        const [open, setOpen] = useState(false);
        useImperativeHandle(ref, () => ({
          present: () => setOpen(true),
          dismiss: () => setOpen(false),
        }));
        return open ? <div role="dialog">{children}</div> : null;
      },
    ),
  };
});
vi.mock("react-native", () => {
  const View = ({ children }: { children?: ReactNode }) => (
    <div>{children}</div>
  );
  return {
    View,
    Text: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
    StyleSheet: { create: (value: unknown) => value },
    Switch: ({
      value,
      disabled,
      onValueChange,
      accessibilityLabel,
    }: {
      value?: boolean;
      disabled?: boolean;
      onValueChange?: (next: boolean) => void;
      accessibilityLabel?: string;
    }) => (
      <button
        role="switch"
        aria-checked={value ? "true" : "false"}
        aria-label={accessibilityLabel}
        disabled={disabled}
        onClick={() => onValueChange?.(!value)}
      />
    ),
    Pressable: ({
      children,
      onPress,
      disabled,
    }: {
      children?: ReactNode;
      onPress?: () => void;
      disabled?: boolean;
    }) => (
      <button data-row disabled={disabled} onClick={onPress}>
        {children}
      </button>
    ),
  };
});

import { AddToChatSheet, type AddToChatSheetRef } from "./AddToChatSheet";
import { McpServersSheet, type McpServersSheetRef } from "./McpServersSheet";

const AVAILABLE = [
  { id: "notes", name: "Notes", enabled: true },
  { id: "home", name: "Home Assistant", enabled: false },
];

let choices: (readonly string[] | null)[];

/** The two sheets wired the way the chat screen wires them. */
function Harness({
  available = AVAILABLE,
  unavailableReason,
}: {
  available?: typeof AVAILABLE;
  unavailableReason?: string;
}) {
  const add = useRef<AddToChatSheetRef>(null);
  const servers = useRef<McpServersSheetRef>(null);
  const [choice, setChoice] = useState<readonly string[] | null>(null);
  const list = chatMcpServers(available, choice);
  choices.push(choice);
  return (
    <>
      <button data-open onClick={() => add.current?.present()} />
      <AddToChatSheet
        ref={add}
        searchAvailable
        searchUnavailableReason=""
        searchRequested={false}
        onToggleSearchRequested={() => {}}
        mcpServerCount={list.length}
        mcpActiveCount={list.filter((server) => server.active).length}
        mcpUnavailableReason={unavailableReason}
        onOpenMcpServers={() => {
          add.current?.dismiss();
          servers.current?.present();
        }}
      />
      <McpServersSheet
        ref={servers}
        servers={list}
        onToggle={(id) => setChoice(toggleChatMcpServer(list, id))}
      />
    </>
  );
}

let root: Root;
let container: HTMLElement;

beforeEach(() => {
  choices = [];
  const { window } = parseHTML(
    '<html><body><div id="root"></div></body></html>',
  );
  for (const [key, value] of Object.entries({
    window,
    document: window.document,
    navigator: window.navigator,
    HTMLElement: window.HTMLElement,
    Event: window.Event,
    IS_REACT_ACT_ENVIRONMENT: true,
  }))
    vi.stubGlobal(key, value);
  container = window.document.getElementById("root") as unknown as HTMLElement;
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

async function render(props: Parameters<typeof Harness>[0] = {}) {
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <Harness {...props} />
      </I18nextProvider>,
    );
  });
}

const click = (element: Element | null | undefined) =>
  act(async () => {
    (element as HTMLElement).click();
  });

const serversRow = () =>
  [...container.querySelectorAll("button[data-row]")].find((row) =>
    row.textContent?.includes("MCP servers"),
  );

const serverSwitch = (name: string) =>
  container.querySelector(`button[role="switch"][aria-label="${name}"]`);

it("opens the chat's servers from Add to chat and switches one for this chat", async () => {
  await render();
  await click(container.querySelector("button[data-open]"));
  // The chat starts with what is on in settings.
  expect(serversRow()?.textContent).toContain("1 of 2 on in this chat");

  await click(serversRow());
  expect(container.textContent).not.toContain("Add to chat");
  expect(serverSwitch("Notes")?.getAttribute("aria-checked")).toBe("true");
  expect(serverSwitch("Home Assistant")?.getAttribute("aria-checked")).toBe(
    "false",
  );

  await click(serverSwitch("Home Assistant"));
  expect(serverSwitch("Home Assistant")?.getAttribute("aria-checked")).toBe(
    "true",
  );
  expect(choices.at(-1)).toEqual(["notes", "home"]);

  // The sheet stays open, so several can be switched.
  await click(serverSwitch("Notes"));
  expect(choices.at(-1)).toEqual(["home"]);

  await click(container.querySelector("button[data-open]"));
  expect(serversRow()?.textContent).toContain("1 of 2 on in this chat");
});

it("has no servers row when the user has no MCP servers", async () => {
  await render({ available: [] });
  await click(container.querySelector("button[data-open]"));
  expect(container.textContent).toContain("Add to chat");
  expect(serversRow()).toBeUndefined();
});

it("says why the servers cannot be switched and does not open them", async () => {
  await render({ unavailableReason: "MCP servers are unavailable for this model" });
  await click(container.querySelector("button[data-open]"));
  const row = serversRow() as HTMLButtonElement;
  expect(row.textContent).toContain("MCP servers are unavailable for this model");
  expect(row.disabled).toBe(true);
});
