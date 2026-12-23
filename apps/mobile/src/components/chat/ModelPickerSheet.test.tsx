import React, { act, useRef, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import type { PublicModelConfig } from "@overtchat/shared";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { I18nextProvider } from "react-i18next";
import { i18n } from "@overtchat/shared/i18n";

const sheet = vi.hoisted(() => ({ scrolledToTop: 0, remembered: [] as string[] }));

vi.mock("@expo/vector-icons", () => ({
  Ionicons: ({ name }: { name: string }) => <i data-icon={name} />,
}));
vi.mock("expo-haptics", () => ({ selectionAsync: async () => {} }));
vi.mock("expo-localization", () => ({
  getLocales: () => [{ languageTag: "en-US" }],
  useLocales: () => [{ languageTag: "en-US" }],
}));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock("@/components/ui/SheetChrome", () => ({
  SheetBackdrop: () => null,
  SheetHandle: () => null,
}));
vi.mock("@/components/ModelBrandIcon", () => ({ ModelBrandIcon: () => null }));
vi.mock("@/lib/recentModels", () => ({
  useRecentModelIds: () => [],
  rememberRecentModel: (id: string) => sheet.remembered.push(id),
}));
vi.mock("@/lib/queries/modelPreferences", () => ({
  useModelPreferences: () => ({ data: { defaultModelId: null }, refetch: async () => {} }),
  useSetDefaultModel: () => ({ mutate: () => {}, isPending: false }),
}));
vi.mock("@/lib/theme", () => ({
  useTheme: () => ({
    colors: {
      accent: "#2a2a2a",
      border: "#333",
      destructive: "#f00",
      foreground: "#fff",
      highlight: "#4081d2",
      highlightTint: "#4081d22e",
      muted: "#222",
      mutedForeground: "#888",
      popover: "#111",
      popoverForeground: "#fff",
    },
    radii: { md: 10, xl: 16, xxl: 18 },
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
    BottomSheetTextInput: () => <input />,
    BottomSheetScrollView: forwardRef(({ children }: { children: ReactNode }, ref) => {
      useImperativeHandle(ref, () => ({
        scrollTo: ({ y }: { y: number }) => {
          if (y === 0) sheet.scrolledToTop += 1;
        },
      }));
      return <View>{children}</View>;
    }),
    BottomSheetModal: forwardRef(({ children }: { children: ReactNode }, ref) => {
      const [open, setOpen] = useState(false);
      useImperativeHandle(ref, () => ({
        present: () => setOpen(true),
        dismiss: () => setOpen(false),
      }));
      return open ? <div role="dialog">{children}</div> : null;
    }),
  };
});
vi.mock("react-native", () => {
  const View = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    View,
    Text: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
    ActivityIndicator: () => null,
    Alert: { alert: () => {} },
    Keyboard: { dismiss: () => {} },
    StyleSheet: { create: (value: unknown) => value, hairlineWidth: 1 },
    useWindowDimensions: () => ({ width: 400, height: 800 }),
    Pressable: ({
      children,
      onPress,
      accessibilityLabel,
    }: {
      children?: ReactNode;
      onPress?: () => void;
      accessibilityLabel?: string;
    }) => (
      <button aria-label={accessibilityLabel} onClick={onPress}>
        {children}
      </button>
    ),
  };
});

import { ModelPickerSheet, type ModelPickerSheetRef } from "./ModelPickerSheet";

const model = (id: string, label: string, extra: Partial<PublicModelConfig> = {}) =>
  ({ id, label, model: id, displayProvider: "Test", ...extra }) as PublicModelConfig;

const MODELS = [
  model("plain", "Plain"),
  model("thinker", "Thinker", {
    capabilities: {
      reasoningControls: { toggle: true, defaultLevel: "medium", efforts: ["low", "medium", "high"] },
    },
  }),
];

let selected: string[];

function Harness() {
  const ref = useRef<ModelPickerSheetRef>(null);
  return (
    <>
      <button data-open onClick={() => ref.current?.present()} />
      <ModelPickerSheet
        ref={ref}
        models={MODELS}
        selectedId="plain"
        reasoningLevel="default"
        onSelect={(id) => selected.push(id)}
        onSelectReasoningLevel={() => {}}
      />
    </>
  );
}

let root: Root;
let container: HTMLElement;

beforeEach(async () => {
  selected = [];
  sheet.scrolledToTop = 0;
  sheet.remembered = [];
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
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <Harness />
      </I18nextProvider>,
    );
  });
  await click(container.querySelector("[data-open]"));
});

afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

const click = (element: Element | null | undefined) =>
  act(async () => {
    (element as HTMLElement).click();
  });
const open = () => container.querySelector('[role="dialog"]') !== null;

it("stays open on a model with thinking levels, to set one next", async () => {
  await click(container.querySelector('button[aria-label="Thinker"]'));
  expect(selected).toEqual(["thinker"]);
  expect(sheet.remembered).toEqual(["thinker"]);
  expect(open()).toBe(true);
  expect(sheet.scrolledToTop).toBe(1);
});

it("closes on a model without thinking levels, as nothing is left to choose", async () => {
  await click(container.querySelector('button[aria-label="Plain"]'));
  expect(selected).toEqual(["plain"]);
  expect(open()).toBe(false);
});
