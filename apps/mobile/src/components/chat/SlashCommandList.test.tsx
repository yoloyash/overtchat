import React, { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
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
    }: {
      children: ReactNode;
      onPress: () => void;
      disabled?: boolean;
      accessibilityLabel?: string;
    }) => (
      <button aria-label={accessibilityLabel} disabled={disabled} onClick={onPress}>
        {children}
      </button>
    ),
  };
});

import { SlashCommandList } from "./SlashCommandList";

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

it("lists the commands and runs the one that is pressed", async () => {
  const compact = vi.fn();
  const model = vi.fn();
  await act(async () => {
    root.render(
      <SlashCommandList
        rows={[
          { name: "compact", description: "Summarize older context now", icon: "contract-outline", onPress: compact },
          { name: "model", description: "Choose which model answers", icon: "hardware-chip-outline", onPress: model },
        ]}
      />,
    );
  });
  expect(container.textContent).toContain("/compact");
  expect(container.textContent).toContain("Choose which model answers");
  const button = container.querySelector('button[aria-label="/model"]') as HTMLButtonElement;
  await act(async () => button.click());
  expect(model).toHaveBeenCalledTimes(1);
  expect(compact).not.toHaveBeenCalled();
});

it("does not run a disabled command", async () => {
  const compact = vi.fn();
  await act(async () => {
    root.render(
      <SlashCommandList
        rows={[
          { name: "compact", description: "Summarize older context now", icon: "contract-outline", disabled: true, onPress: compact },
        ]}
      />,
    );
  });
  const button = container.querySelector('button[aria-label="/compact"]') as HTMLButtonElement;
  expect(button.disabled).toBe(true);
  await act(async () => button.click());
  expect(compact).not.toHaveBeenCalled();
});
