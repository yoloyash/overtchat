import React, { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { i18n } from "@overtchat/shared/i18n";

vi.mock("react-native", () => ({
  View: ({
    children,
    accessibilityLabel,
    accessibilityRole,
  }: {
    children?: ReactNode;
    accessibilityLabel?: string;
    accessibilityRole?: string;
  }) => (
    <div aria-label={accessibilityLabel} role={accessibilityRole}>
      {children}
    </div>
  ),
}));
vi.mock("@/components/agents/AgentSessionStatus", () => ({
  AgentSessionStatusIcon: ({ state }: { state: string }) => <i data-state={state} />,
}));

import { ChatRowMark } from "./ChatRowMark";

let root: Root;
let container: HTMLElement;

beforeEach(() => {
  const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
  vi.stubGlobal("window", window);
  vi.stubGlobal("document", window.document);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = window.document.getElementById("root") as unknown as HTMLElement;
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

async function mark(props: Partial<React.ComponentProps<typeof ChatRowMark>>) {
  await act(async () =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <ChatRowMark title="Trip plan" writing={false} unread={false} scheduled={false} {...props} />
      </I18nextProvider>,
    ),
  );
  const icon = container.querySelector("i");
  return {
    state: icon?.getAttribute("data-state") ?? null,
    label: container.querySelector("div")?.getAttribute("aria-label") ?? null,
  };
}

it("turns the agents' ring while a reply is being written, even over an unread one", async () => {
  expect(await mark({ writing: true, unread: true })).toEqual({
    state: "working",
    label: "Generating response for Trip plan",
  });
  expect((await mark({ writing: true, title: null })).label).toBe(
    "Generating response for Untitled",
  );
});

it("shows the agents' green dot for a reply or a result not yet read", async () => {
  expect(await mark({ unread: true })).toEqual({ state: "unread", label: "New reply" });
  expect((await mark({ unread: true, scheduled: true })).label).toBe("New result");
});

it("shows nothing once the chat has been read, not even a faint dot", async () => {
  expect(await mark({})).toEqual({ state: null, label: null });
  expect(container.innerHTML).toBe("");
});
