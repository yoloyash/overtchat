import React, { act, useRef, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { autoProjectColor } from "@overtchat/shared";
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
      highlight: "#4081d2",
      highlightTint: "#4081d22e",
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

const COLOR_NAMES: Record<string, string> = {
  red: "Red",
  orange: "Orange",
  amber: "Amber",
  yellow: "Yellow",
  olive: "Olive",
  green: "Green",
  mint: "Mint",
  teal: "Teal",
  cyan: "Cyan",
  sky: "Sky",
  blue: "Blue",
  indigo: "Indigo",
  violet: "Violet",
  purple: "Purple",
  pink: "Pink",
  rose: "Rose",
  brown: "Brown",
  neutral: "Gray",
};
const COLORS = Object.values(COLOR_NAMES);

it("picks an icon and color from the name until one is picked by hand", async () => {
  await open();
  expect(checked("icon")).toEqual(["Folder"]);
  expect(button("Create")?.disabled).toBe(true);
  expect(buttonWithText("Automatic")).toBeUndefined();

  await type("Name", "Homeserver");
  expect(checked("icon")).toEqual(["Server"]);
  await click(button("Create"));
  expect(submitted).toEqual([
    { name: "Homeserver", icon: "server", color: autoProjectColor("Homeserver") },
  ]);

  // A pick holds while the name changes, until the automatic choice is asked for.
  await click(button("Travel"));
  await click(button("Rose"));
  await type("Name", "Homeserver backup");
  expect(checked("icon")).toEqual(["Travel"]);
  expect(checked("color")).toEqual(["Rose"]);
  await click(buttonWithText("Automatic"));
  expect(checked("icon")).toEqual(["Server"]);
  expect(buttonWithText("Automatic")).toBeUndefined();
});

it("offers icons that fit the name and finds icons by search", async () => {
  await open();
  await type("Name", "Smart home backup server");
  // The best fit is chosen; the next ones are offered beside the search.
  expect(checked("icon")).toEqual(["Home"]);
  expect(container.textContent).toContain("Fits the name");
  await click(container.querySelector('button[role="button"][aria-label="Server"]'));
  expect(checked("icon")).toEqual(["Server"]);

  await type("Search icons", "flight");
  expect(container.querySelectorAll('button[role="radio"]').length).toBe(COLORS.length + 1);
  expect(button("Travel")).not.toBeNull();
  await type("Search icons", "qwxz");
  expect(container.textContent).toContain("No icon found");
});

it("edits a saved project starting from its own choices", async () => {
  await open({
    id: "p1",
    name: "Japan",
    icon: "travel",
    color: "amber",
    instructions: null,
    defaultModelId: null,
    updatedAt: 0,
  });
  expect(container.textContent).toContain("Edit project");
  expect((container.querySelector('input[aria-label="Name"]') as HTMLInputElement).value).toBe("Japan");
  expect(checked("icon")).toEqual(["Travel"]);
  expect(checked("color")).toEqual(["Amber"]);

  await click(button("Photos"));
  await click(button("Save"));
  expect(submitted).toEqual([{ name: "Japan", icon: "camera", color: "amber" }]);
});

it("draws a project saved before icons with the folder and its own color", async () => {
  await open({
    id: "old",
    name: "Old project",
    instructions: null,
    defaultModelId: null,
    updatedAt: 0,
  });
  expect(checked("icon")).toEqual(["Folder"]);
  const auto = autoProjectColor("old");
  expect(checked("color")).toEqual([COLOR_NAMES[auto]]);
});

it("takes an emoji from the grid or from what is typed", async () => {
  await open();
  await type("Name", "Urlaub");
  await click(buttonWithText("Emoji"));
  await click(button("🐷"));
  expect(checked("icon")).toEqual(["🐷"]);
  // The keyboard's emoji, even after other text, becomes the icon.
  await type("Your own emoji", "ok 🦄");
  expect(checked("icon")).toEqual([]);
  await type("Your own emoji", "no emoji here");
  await click(button("Create"));
  expect(submitted).toEqual([
    { name: "Urlaub", icon: "🦄", color: autoProjectColor("Urlaub") },
  ]);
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
  await click(buttonWithText("Automatic"));
  expect(checked("icon")).toEqual(["Beach"]);
});
