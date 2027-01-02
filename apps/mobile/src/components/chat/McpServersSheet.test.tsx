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

const haptics = vi.hoisted(() => ({ selection: 0 }));

vi.mock("@expo/vector-icons", () => ({
  Ionicons: ({ name }: { name: string }) => <i data-icon={name} />,
}));
vi.mock("expo-haptics", () => ({
  selectionAsync: async () => {
    haptics.selection += 1;
  },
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
vi.mock("react-native-reanimated", async () => {
  const { useRef } = await import("react");
  const { View } = await import("react-native");
  return {
    default: { View },
    interpolateColor: (_value: number, _input: number[], output: string[]) =>
      output[0],
    useSharedValue: (value: number) => useRef({ value }).current,
    useAnimatedStyle: (style: () => unknown) => style(),
    withSpring: (value: number) => value,
  };
});
vi.mock("@/components/ui/SheetChrome", () => ({
  SheetBackdrop: () => null,
  SheetHandle: () => null,
}));
vi.mock("@/lib/theme", () => ({
  useTheme: () => ({
    colors: {
      accent: "#2a2a2a",
      background: "#000",
      border: "#333",
      highlight: "#4081d2",
      highlightTint: "#4081d22e",
      input: "#444",
      muted: "#222",
      mutedForeground: "#888",
      popover: "#111",
      popoverForeground: "#fff",
      primary: "#9c6",
    },
    radii: { lg: 12, xl: 16, xxl: 18 },
    fonts: {
      sansRegular: "System",
      sansMedium: "System",
      sansSemiBold: "System",
      serifSemiBold: "System",
    },
  }),
}));
vi.mock("@gorhom/bottom-sheet", async () => {
  const {
    createContext,
    useContext,
    useState,
    useImperativeHandle,
    forwardRef,
  } = await import("react");
  const { View } = await import("react-native");
  const Sheet = createContext({ close: () => {} });
  return {
    BottomSheetBackdrop: View,
    BottomSheetView: View,
    BottomSheetScrollView: View,
    useBottomSheet: () => useContext(Sheet),
    BottomSheetModal: forwardRef(
      ({ children }: { children: ReactNode }, ref) => {
        const [open, setOpen] = useState(false);
        useImperativeHandle(ref, () => ({
          present: () => setOpen(true),
          dismiss: () => setOpen(false),
        }));
        return open ? (
          <Sheet.Provider value={{ close: () => setOpen(false) }}>
            <div role="dialog">{children}</div>
          </Sheet.Provider>
        ) : null;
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
    StyleSheet: { create: (value: unknown) => value, hairlineWidth: 1 },
    useWindowDimensions: () => ({ width: 400, height: 800 }),
    Pressable: ({
      children,
      onPress,
      disabled,
      accessibilityRole,
      accessibilityLabel,
      accessibilityState,
    }: {
      children?: ReactNode;
      onPress?: () => void;
      disabled?: boolean;
      accessibilityRole?: string;
      accessibilityLabel?: string;
      accessibilityState?: { checked?: boolean };
    }) => (
      <button
        role={accessibilityRole}
        aria-label={accessibilityLabel}
        aria-checked={accessibilityState?.checked}
        disabled={disabled}
        onClick={onPress}
      >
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

/** Both sheets wired the way the chat screen wires them. */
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
  const [search, setSearch] = useState(false);
  const list = chatMcpServers(available, choice);
  choices.push(choice);
  return (
    <>
      <button data-open onClick={() => add.current?.present()} />
      <button data-open-servers onClick={() => servers.current?.present()} />
      <AddToChatSheet
        ref={add}
        searchAvailable
        searchUnavailableReason=""
        searchRequested={search}
        onToggleSearchRequested={setSearch}
        mcpServers={list}
        mcpUnavailableReason={unavailableReason}
        onToggleMcpServer={(id) => setChoice(toggleChatMcpServer(list, id))}
        onSetAllMcpServers={(active) =>
          setChoice(active ? list.map((server) => server.id) : [])
        }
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
  haptics.selection = 0;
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

const switchRow = (label: string) =>
  container.querySelector(`button[role="switch"][aria-label="${label}"]`);

const buttonWithText = (text: string) =>
  [...container.querySelectorAll("button")].find(
    (button) => button.textContent === text,
  );

it("switches the chat's servers right in Add to chat and stays open", async () => {
  await render();
  await click(container.querySelector("button[data-open]"));
  // The chat starts with what is on in settings.
  expect(container.textContent).toContain("1 of 2 on in this chat");
  expect(switchRow("Notes")?.getAttribute("aria-checked")).toBe("true");
  expect(switchRow("Home Assistant")?.getAttribute("aria-checked")).toBe(
    "false",
  );

  // The whole row is the switch.
  await click(switchRow("Home Assistant"));
  expect(switchRow("Home Assistant")?.getAttribute("aria-checked")).toBe(
    "true",
  );
  expect(choices.at(-1)).toEqual(["notes", "home"]);
  expect(haptics.selection).toBe(1);

  // The sheet stays open, so several can be switched.
  await click(switchRow("Notes"));
  expect(choices.at(-1)).toEqual(["home"]);
  expect(container.textContent).toContain("Add to chat");
  expect(container.textContent).toContain("1 of 2 on in this chat");
});

it("turns every server off and on at once", async () => {
  await render();
  await click(container.querySelector("button[data-open]"));
  await click(buttonWithText("Turn all off"));
  expect(choices.at(-1)).toEqual([]);
  expect(container.textContent).toContain("0 of 2 on in this chat");

  await click(buttonWithText("Turn all on"));
  expect(choices.at(-1)).toEqual(["notes", "home"]);
});

it("switches web search from its row and closes with Done", async () => {
  await render();
  await click(container.querySelector("button[data-open]"));
  const search = () => switchRow("Search the web for this message");
  expect(search()?.getAttribute("aria-checked")).toBe("false");
  await click(search());
  expect(search()?.getAttribute("aria-checked")).toBe("true");

  await click(buttonWithText("Done"));
  expect(container.textContent).not.toContain("Add to chat");
});

it("has no servers section when the user has no MCP servers", async () => {
  await render({ available: [] });
  await click(container.querySelector("button[data-open]"));
  expect(container.textContent).toContain("Add to chat");
  expect(container.textContent).not.toContain("MCP servers");
});

it("says why the servers cannot be switched and locks them", async () => {
  await render({ unavailableReason: "MCP servers are unavailable for this model" });
  await click(container.querySelector("button[data-open]"));
  expect(container.textContent).toContain(
    "MCP servers are unavailable for this model",
  );
  expect((switchRow("Notes") as HTMLButtonElement).disabled).toBe(true);
  expect(buttonWithText("Turn all off")).toBeUndefined();
});

it("switches servers in the servers sheet the slash command opens", async () => {
  await render();
  await click(container.querySelector("button[data-open-servers]"));
  await click(switchRow("Home Assistant"));
  expect(choices.at(-1)).toEqual(["notes", "home"]);
  expect(switchRow("Home Assistant")?.getAttribute("aria-checked")).toBe(
    "true",
  );
});
