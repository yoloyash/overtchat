import React, { act, useRef, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { I18nextProvider } from "react-i18next";
import { i18n } from "@overtchat/shared/i18n";

const inputs = vi.hoisted(() => ({}) as Record<string, (text: string) => void>);

vi.mock("@expo/vector-icons", () => ({
  Ionicons: ({ name }: { name: string }) => <i data-icon={name} />,
}));
vi.mock("expo-haptics", () => ({ selectionAsync: async () => {} }));
vi.mock("react-native-svg", () => ({
  default: ({ children }: { children?: ReactNode }) => <svg>{children}</svg>,
  Path: ({ d }: { d: string }) => <path d={d} />,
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
vi.mock("react-native-keyboard-controller", () => ({
  useKeyboardState: (select: (state: { isVisible: boolean; height: number }) => number) =>
    select({ isVisible: false, height: 0 }),
}));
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
      foreground: "#fff",
      muted: "#222",
      mutedForeground: "#888",
      popover: "#111",
      popoverForeground: "#fff",
      primary: "#9c6",
      primaryForeground: "#000",
    },
    radii: { md: 10, lg: 12, xl: 16 },
    scheme: "dark",
    fonts: {
      sansRegular: "System",
      sansMedium: "System",
      sansSemiBold: "System",
      serifSemiBold: "System",
    },
  }),
}));
vi.mock("@gorhom/bottom-sheet", async () => {
  const { useState, useImperativeHandle, forwardRef } = await import("react");
  const { View } = await import("react-native");
  return {
    BottomSheetScrollView: View,
    BottomSheetTextInput: ({
      value,
      accessibilityLabel,
      onChangeText,
    }: {
      value: string;
      accessibilityLabel: string;
      onChangeText: (text: string) => void;
    }) => {
      inputs[accessibilityLabel] = onChangeText;
      return <input aria-label={accessibilityLabel} value={value} readOnly />;
    },
    BottomSheetModal: forwardRef(
      (
        {
          children,
          onAnimate,
          onDismiss,
        }: {
          children: ReactNode;
          onAnimate?: (from: number, to: number) => void;
          onDismiss?: () => void;
        },
        ref,
      ) => {
        const [open, setOpen] = useState(false);
        useImperativeHandle(ref, () => ({
          present: () => {
            setOpen(true);
            onAnimate?.(-1, 0);
          },
          dismiss: () => {
            setOpen(false);
            onDismiss?.();
          },
        }));
        return open ? <div role="dialog">{children}</div> : null;
      },
    ),
  };
});
vi.mock("react-native", () => {
  const View = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    View,
    Text: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
    ActivityIndicator: () => null,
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
      accessibilityState?: { checked?: boolean; expanded?: boolean };
    }) => (
      <button
        role={accessibilityRole}
        aria-label={accessibilityLabel}
        aria-checked={accessibilityState?.checked}
        aria-expanded={accessibilityState?.expanded}
        disabled={disabled}
        onClick={onPress}
      >
        {children}
      </button>
    ),
  };
});

import { CreateProjectSheet, type CreateProjectSheetRef, type ProjectDetails } from "./CreateProjectSheet";
import type { ProjectListItem } from "@/lib/queries/projects";

let submitted: ProjectDetails[];

function Harness({ project }: { project?: ProjectListItem }) {
  const ref = useRef<CreateProjectSheetRef>(null);
  return (
    <>
      <button data-open onClick={() => ref.current?.present()} />
      <button data-close onClick={() => ref.current?.dismiss()} />
      <CreateProjectSheet
        ref={ref}
        project={project}
        submitting={false}
        onSubmit={(details) => submitted.push(details)}
      />
    </>
  );
}

let root: Root;
let container: HTMLElement;

beforeEach(() => {
  submitted = [];
  const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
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

async function open(project?: ProjectListItem) {
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <Harness project={project} />
      </I18nextProvider>,
    );
  });
  await click(container.querySelector("[data-open]"));
}

const click = (element: Element | null | undefined) =>
  act(async () => {
    (element as HTMLElement).click();
  });
const type = (label: string, text: string) =>
  act(async () => {
    inputs[label]!(text);
  });
const checked = (group: "icon" | "color") =>
  [...container.querySelectorAll('button[role="radio"][aria-checked="true"]')]
    .map((button) => button.getAttribute("aria-label"))
    .filter((label) => (group === "color" ? COLORS.includes(label!) : !COLORS.includes(label!)));
const button = (label: string) =>
  container.querySelector(`button[aria-label="${label}"]`) as HTMLButtonElement | null;
const buttonWithText = (text: string) =>
  [...container.querySelectorAll("button")].find((b) => b.textContent === text);

const COLORS = [
  "Red", "Orange", "Amber", "Yellow", "Olive", "Green", "Mint", "Teal", "Cyan",
  "Sky", "Blue", "Indigo", "Violet", "Purple", "Pink", "Rose", "Brown", "Gray",
];
const radios = () => container.querySelectorAll('button[role="radio"]');
const openPicker = () => click(button("Change icon and color"));

it("creates a project from a name alone, as a gray folder", async () => {
  await open();
  expect(button("Create")?.disabled).toBe(true);
  // The picker stays closed until the icon beside the name is tapped.
  expect(radios().length).toBe(0);
  expect(button("Change icon and color")?.getAttribute("aria-expanded")).toBe("false");

  await type("Name", "Homeserver");
  await click(button("Create"));
  expect(submitted).toEqual([{ name: "Homeserver", icon: null, color: null }]);
});

it("opens the picker from the icon and saves what is picked", async () => {
  await open();
  await openPicker();
  expect(checked("icon")).toEqual(["Folder"]);
  expect(checked("color")).toEqual(["Gray"]);

  await click(button("Travel"));
  await type("Name", "Japan");
  expect(checked("icon")).toEqual(["Travel"]);
  await click(button("Create"));
  // The color was left alone, so it stays the default.
  expect(submitted).toEqual([{ name: "Japan", icon: "travel", color: null }]);

  await click(button("Rose"));
  await click(button("Create"));
  expect(submitted[1]).toEqual({ name: "Japan", icon: "travel", color: "rose" });

  // The next opening starts over.
  await click(container.querySelector("[data-close]"));
  await click(container.querySelector("[data-open]"));
  expect(radios().length).toBe(0);
  await openPicker();
  expect(checked("icon")).toEqual(["Folder"]);
  expect(checked("color")).toEqual(["Gray"]);
});

it("finds icons by search", async () => {
  await open();
  await openPicker();
  await type("Search icons", "flight");
  expect(radios().length).toBe(COLORS.length + 1);
  expect(button("Travel")).not.toBeNull();
  await type("Search icons", "qwxz");
  expect(container.textContent).toContain("No icon found");
});

it("changes a saved project's icon and color, starting from its own", async () => {
  await open({
    id: "p1",
    name: "Japan",
    icon: "travel",
    color: "amber",
    instructions: null,
    defaultModelId: null,
    updatedAt: 0,
  });
  expect(container.textContent).toContain("Change icon and color");
  // The name is shown, and renamed elsewhere.
  expect(container.textContent).toContain("Japan");
  expect(container.querySelector('input[aria-label="Name"]')).toBeNull();
  expect(checked("icon")).toEqual(["Travel"]);
  expect(checked("color")).toEqual(["Amber"]);

  await click(button("Photos"));
  await click(button("Save"));
  expect(submitted).toEqual([{ name: "Japan", icon: "camera", color: "amber" }]);
});

it("draws a project saved before icons as a gray folder and keeps it one", async () => {
  await open({
    id: "old",
    name: "Old project",
    instructions: null,
    defaultModelId: null,
    updatedAt: 0,
  });
  expect(checked("icon")).toEqual(["Folder"]);
  expect(checked("color")).toEqual(["Gray"]);
  await click(button("Save"));
  expect(submitted).toEqual([{ name: "Old project", icon: null, color: null }]);
});

it("takes an emoji from the grid or from what is typed", async () => {
  await open();
  await openPicker();
  await type("Name", "Urlaub");
  await click(buttonWithText("Emoji"));
  await click(button("🐷"));
  expect(checked("icon")).toEqual(["🐷"]);
  // The keyboard's emoji, even after other text, becomes the icon.
  await type("Your own emoji", "ok 🦄");
  expect(checked("icon")).toEqual([]);
  await type("Your own emoji", "no emoji here");
  await click(button("Create"));
  expect(submitted).toEqual([{ name: "Urlaub", icon: "🦄", color: null }]);
});

it("opens a project with an emoji on the emoji choices", async () => {
  await open({
    id: "p2",
    name: "Beach",
    icon: "🏖️",
    color: "teal",
    instructions: null,
    defaultModelId: null,
    updatedAt: 0,
  });
  expect(checked("icon")).toEqual(["🏖️"]);
  expect(checked("color")).toEqual(["Teal"]);
});
