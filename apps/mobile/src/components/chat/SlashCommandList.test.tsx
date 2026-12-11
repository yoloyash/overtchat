import React, { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("@expo/vector-icons", () => ({
  Ionicons: ({ name }: { name: string }) => <i data-icon={name} />,
}));
vi.mock("@/lib/theme", () => ({
  useTheme: () => ({ colors: {}, radii: {}, fonts: {} }),
}));
vi.mock("react-native", () => {
  const View = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    View,
    Text: View,
    ScrollView: View,
    StyleSheet: { create: (value: unknown) => value, hairlineWidth: 1 },
    Pressable: ({
      children,
      onPress,
      disabled,
      accessibilityLabel,
      accessibilityState,
    }: {
      children: ReactNode;
      onPress: () => void;
      disabled?: boolean;
      accessibilityLabel?: string;
      accessibilityState?: { selected?: boolean };
    }) => (
      <button
        aria-label={accessibilityLabel}
        aria-pressed={accessibilityState?.selected}
        disabled={disabled}
        onClick={onPress}
      >
        {children}
      </button>
    ),
  };
});

import { SlashCommandList, type SlashCommandRow } from "./SlashCommandList";

let root: Root;
let container: HTMLElement;

beforeEach(() => {
  const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
  for (const [key, value] of Object.entries({
    window,
    document: window.document,
    navigator: window.navigator,
    HTMLElement: window.HTMLElement,
    Event: window.Event,
    IS_REACT_ACT_ENVIRONMENT: true,
  })) vi.stubGlobal(key, value);
  container = window.document.getElementById("root") as unknown as HTMLElement;
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
});

function row(overrides: Partial<SlashCommandRow> & Pick<SlashCommandRow, "name">): SlashCommandRow {
  return {
    title: overrides.name,
    description: "",
    icon: "contract-outline",
    onPress: vi.fn(),
    ...overrides,
  };
}

const button = (label: string) =>
  container.querySelector(`button[aria-label="${label}"]`) as HTMLButtonElement;

it("lists the commands under their group and runs the one that is pressed", async () => {
  const compact = vi.fn();
  const settings = vi.fn();
  await act(async () => {
    root.render(
      <SlashCommandList
        sections={[
          {
            label: "Actions",
            rows: [
              row({
                name: "compact",
                title: "Compact conversation",
                description: "Summarize older context now",
                onPress: compact,
              }),
            ],
          },
          {
            label: "Navigate",
            rows: [
              row({
                name: "settings",
                title: "Settings",
                description: "Models, tools, and preferences",
                onPress: settings,
              }),
            ],
          },
        ]}
      />,
    );
  });
  const text = container.textContent ?? "";
  expect(text.indexOf("Actions")).toBeLessThan(text.indexOf("Compact conversation"));
  expect(text.indexOf("/compact")).toBeLessThan(text.indexOf("Navigate"));
  expect(text).toContain("Models, tools, and preferences");
  await act(async () => button("Settings, /settings").click());
  expect(settings).toHaveBeenCalledTimes(1);
  expect(compact).not.toHaveBeenCalled();
});

it("says why a command cannot run instead of describing it, and does not run it", async () => {
  const compact = vi.fn();
  await act(async () => {
    root.render(
      <SlashCommandList
        sections={[
          {
            label: "Actions",
            rows: [
              row({
                name: "compact",
                title: "Compact conversation",
                description: "Summarize older context now",
                unavailableReason: "Start a conversation first",
                onPress: compact,
              }),
            ],
          },
        ]}
      />,
    );
  });
  expect(container.textContent).toContain("Start a conversation first");
  expect(container.textContent).not.toContain("Summarize older context now");
  const compactButton = button("Compact conversation, /compact");
  expect(compactButton.disabled).toBe(true);
  await act(async () => compactButton.click());
  expect(compact).not.toHaveBeenCalled();
});

it("marks a switch that is on", async () => {
  await act(async () => {
    root.render(
      <SlashCommandList
        sections={[
          {
            label: "Actions",
            rows: [
              row({ name: "search", title: "Web search", icon: "globe-outline", active: true }),
              row({ name: "openui", title: "Interactive UI", icon: "grid-outline" }),
            ],
          },
        ]}
      />,
    );
  });
  const search = button("Web search, /search");
  const openui = button("Interactive UI, /openui");
  expect(search.getAttribute("aria-pressed")).toBe("true");
  expect(search.querySelector('[data-icon="checkmark"]')).not.toBeNull();
  expect(openui.getAttribute("aria-pressed")).toBe("false");
  expect(openui.querySelector('[data-icon="checkmark"]')).toBeNull();
});
