import { I18nextProvider } from "react-i18next";
import { i18n } from "@overtchat/shared/i18n";
import React, { act, type ReactElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("@expo/vector-icons", () => ({ Feather: () => null }));
vi.mock("expo-haptics", () => ({ selectionAsync: async () => {} }));
vi.mock("@/lib/theme", () => ({
  useTheme: () => ({ colors: {}, radii: {}, fonts: {} }),
}));
vi.mock("react-native", () => {
  const View = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    View,
    Text: View,
    StyleSheet: { create: (value: unknown) => value, hairlineWidth: 1 },
    Pressable: ({ children, onPress, accessibilityLabel }: {
      children: ReactNode;
      onPress: () => void;
      accessibilityLabel?: string;
    }) => <button aria-label={accessibilityLabel} onClick={onPress}>{children}</button>,
  };
});
vi.mock("react-native-popover-view", () => ({
  default: ({ children, isVisible }: { children: ReactNode; isVisible: boolean }) =>
    isVisible ? <div>{children}</div> : null,
  PopoverPlacement: { TOP: "top", BOTTOM: "bottom" },
}));

import { MessageActions } from "./MessageActions";
import { MessageMenu } from "./MessageMenu";

const FORK_LABEL = "Fork from this response";
const ESCALATE_LABEL = "Escalate to agent";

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

afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

async function render(element: ReactElement) {
  await act(async () =>
    root.render(<I18nextProvider i18n={i18n}>{element}</I18nextProvider>),
  );
}

function button(label: string) {
  return container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
}

it("offers the fork beside a reply's other actions", async () => {
  const onFork = vi.fn();
  await render(
    <MessageActions copied={false} onCopy={() => {}} onRegenerate={() => {}} onFork={onFork} />,
  );

  expect(button("Regenerate response")).not.toBeNull();
  await act(async () => button(FORK_LABEL)!.click());
  expect(onFork).toHaveBeenCalledOnce();
});

it("leaves the fork out where a reply cannot fork", async () => {
  await render(<MessageActions copied={false} onCopy={() => {}} />);

  expect(button("Copy message")).not.toBeNull();
  expect(button(FORK_LABEL)).toBeNull();
});

it("offers escalation to an agent session", async () => {
  const onEscalate = vi.fn();
  await render(
    <MessageActions
      copied={false}
      onCopy={() => {}}
      onEscalate={onEscalate}
    />,
  );

  await act(async () => button(ESCALATE_LABEL)!.click());
  expect(onEscalate).toHaveBeenCalledOnce();
});

it("leaves escalation out where the reader cannot start an agent", async () => {
  await render(<MessageActions copied={false} onCopy={() => {}} />);
  expect(button(ESCALATE_LABEL)).toBeNull();
});

it("lists the fork in a reply's long-press menu", async () => {
  const onSelect = vi.fn();
  const onClose = vi.fn();
  await render(
    <MessageMenu
      from={null}
      visible
      actions={["copy", "regenerate", "fork"]}
      placement="bottom"
      onSelect={onSelect}
      onClose={onClose}
    />,
  );

  const item = [...container.querySelectorAll("button")].find(
    (candidate) => candidate.textContent === FORK_LABEL,
  );
  await act(async () => item!.click());
  expect(onSelect).toHaveBeenCalledExactlyOnceWith("fork");
  expect(onClose).toHaveBeenCalledOnce();
});

it("lists escalation in a reply's long-press menu", async () => {
  const onSelect = vi.fn();
  const onClose = vi.fn();
  await render(
    <MessageMenu
      from={null}
      visible
      actions={["copy", "regenerate", "escalate"]}
      placement="bottom"
      onSelect={onSelect}
      onClose={onClose}
    />,
  );

  const item = [...container.querySelectorAll("button")].find(
    (candidate) => candidate.textContent === ESCALATE_LABEL,
  );
  await act(async () => item!.click());
  expect(onSelect).toHaveBeenCalledExactlyOnceWith("escalate");
  expect(onClose).toHaveBeenCalledOnce();
});
