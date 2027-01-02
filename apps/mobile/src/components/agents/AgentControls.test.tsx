import React, { act, useImperativeHandle, type ReactNode, type RefObject } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import type { AgentModel } from "@overtchat/agent-bridge";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { I18nextProvider } from "react-i18next";
import { i18n } from "@overtchat/shared/i18n";

const sheet = vi.hoisted(() => ({ scrolledToTop: 0 }));

vi.mock("@expo/vector-icons", () => ({
  Ionicons: ({ name }: { name: string }) => <i data-icon={name} />,
}));
vi.mock("expo-localization", () => ({
  getLocales: () => [{ languageTag: "en-US" }],
  useLocales: () => [{ languageTag: "en-US" }],
}));
vi.mock("@/components/ErrorNotice", () => ({ ErrorNotice: () => null }));
vi.mock("./AgentProviderIcon", () => ({ AgentProviderIcon: () => <i data-provider-icon="" /> }));
vi.mock("./AgentPrimitives", () => ({
  AgentSheet: ({
    title,
    visible,
    children,
    scrollRef,
  }: {
    title: string;
    visible: boolean;
    children: ReactNode;
    scrollRef?: RefObject<unknown>;
  }) => {
    useImperativeHandle(scrollRef as RefObject<unknown>, () => ({
      scrollTo: ({ y }: { y: number }) => {
        if (y === 0) sheet.scrolledToTop += 1;
      },
    }));
    return visible ? <section data-sheet={title}>{children}</section> : null;
  },
  AgentButton: ({ label, onPress }: { label: string; onPress: () => void }) => (
    <button data-agent-button="" onClick={onPress}>
      {label}
    </button>
  ),
  AgentInput: ({ accessibilityLabel }: { accessibilityLabel: string }) => (
    <input aria-label={accessibilityLabel} />
  ),
  AgentText: ({ children }: { children: ReactNode }) => <p>{children}</p>,
}));
vi.mock("@/lib/theme", () => ({
  useTheme: () => ({
    colors: {
      accent: "#2a2a2a",
      border: "#333",
      highlight: "#4081d2",
      highlightTint: "#4081d22e",
      muted: "#222",
      mutedForeground: "#888",
      popover: "#111",
      popoverForeground: "#fff",
    },
    radii: { md: 10, xl: 16, xxl: 18 },
    fonts: { sansRegular: "System", sansMedium: "System", sansSemiBold: "System" },
  }),
}));
vi.mock("react-native", () => {
  const View = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    View,
    Text: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
    Alert: { alert: () => {} },
    Keyboard: { dismiss: () => {} },
    StyleSheet: { create: (value: unknown) => value, hairlineWidth: 1 },
    Pressable: ({
      children,
      onPress,
      accessibilityLabel,
      accessibilityRole,
      accessibilityState,
    }: {
      children?: ReactNode | ((state: { pressed: boolean }) => ReactNode);
      onPress?: () => void;
      accessibilityLabel?: string;
      accessibilityRole?: string;
      accessibilityState?: { checked?: boolean; selected?: boolean };
    }) => (
      <button
        aria-label={accessibilityLabel}
        data-role={accessibilityRole}
        data-on={String(Boolean(accessibilityState?.checked || accessibilityState?.selected))}
        onClick={onPress}
      >
        {typeof children === "function" ? children({ pressed: false }) : children}
      </button>
    ),
  };
});

import { AgentControls } from "./AgentControls";

const model = (id: string, label: string, extra: Partial<AgentModel> = {}) =>
  ({
    provider: "pi",
    id,
    label,
    api: "test",
    baseUrl: "",
    reasoning: false,
    input: ["text"],
    contextWindow: null,
    maxTokens: null,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    ...extra,
  }) as AgentModel;

const LEVELS = [
  { id: "low", label: "Low" },
  { id: "medium", label: "Medium", isDefault: true },
  { id: "high", label: "High" },
];
const MODELS = [
  model("quick", "Quick", { contextWindow: 128_000 }),
  model("deep", "Deep", {
    contextWindow: 200_000,
    input: ["text", "image"],
    isDefault: true,
    thinkingOptions: LEVELS,
  }),
];

let root: Root;
let container: HTMLElement;
let calls: { model: string[]; thinking: string[]; closed: number };

beforeEach(() => {
  sheet.scrolledToTop = 0;
  calls = { model: [], thinking: [], closed: 0 };
  const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
  for (const [key, value] of Object.entries({
    window,
    document: window.document,
    navigator: window.navigator,
    HTMLElement: window.HTMLElement,
    Event: window.Event,
    IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    vi.stubGlobal(key, value);
  }
  container = window.document.getElementById("root") as unknown as HTMLElement;
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

async function show(modelId: string, models = MODELS, thinking?: string) {
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <AgentControls
          visible
          initialPanel="models"
          provider="pi"
          onClose={() => (calls.closed += 1)}
          models={models}
          modelId={modelId}
          modes={[]}
          modeId=""
          thinking={thinking}
          onModel={(item) => calls.model.push(item.id)}
          onMode={() => {}}
          onThinking={(option) => calls.thinking.push(option.id)}
        />
      </I18nextProvider>,
    );
  });
}

const row = (label: string) =>
  container.querySelector(`button[aria-label="${label}"]`) as unknown as HTMLButtonElement;

it("lists agent models like the chat picker: context, images, default and the current one", async () => {
  await show("quick");
  const text = container.textContent ?? "";
  expect(text).toContain("128k context");
  expect(text).toContain("200k context");
  expect(text).toContain("Images");
  expect(text).toContain("Default");
  expect(row("Quick").getAttribute("data-on")).toBe("true");
  expect(row("Deep").getAttribute("data-on")).toBe("false");
  // Two models need no search field.
  expect(container.querySelector("input")).toBeNull();
});

it("keeps the list open after a model with thinking levels and scrolls to them", async () => {
  await show("quick");
  await act(async () => row("Deep").click());
  expect(calls.model).toEqual(["deep"]);
  expect(calls.closed).toBe(0);
  expect(sheet.scrolledToTop).toBe(1);
});

it("closes after a model without thinking levels", async () => {
  await show("deep");
  await act(async () => row("Quick").click());
  expect(calls.model).toEqual(["quick"]);
  expect(calls.closed).toBe(1);
});

it("shows the current model's thinking levels as chips and keeps the list open on a pick", async () => {
  await show("deep", MODELS, undefined);
  const chips = [...container.querySelectorAll('button[data-role="radio"]')];
  expect(chips.map((chip) => chip.textContent)).toEqual(["Low", "MediumDefault", "High"]);
  // Without a choice the model's default level is the selected one.
  expect(chips[1].getAttribute("data-on")).toBe("true");
  await act(async () => (chips[2] as unknown as HTMLButtonElement).click());
  expect(calls.thinking).toEqual(["high"]);
  expect(calls.closed).toBe(0);
});

it("leaves out the chips for a model without thinking levels", async () => {
  await show("quick");
  expect(container.querySelector('button[data-role="radio"]')).toBeNull();
});

it("offers a search field once the list is long", async () => {
  const many = Array.from({ length: 8 }, (_, i) => model(`m${i}`, `Model ${i}`));
  await show("m0", many);
  expect(container.querySelector("input")).not.toBeNull();
});
