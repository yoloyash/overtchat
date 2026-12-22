import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { i18n } from "@overtchat/shared/i18n";

const mocks = vi.hoisted(() => ({
  storage: new Map<string, string>(),
  screen: { width: 412, height: 915 },
  choices: [] as {
    title: string;
    value: string;
    options: readonly { value: string; label: string }[];
    onChange: (value: string) => void;
  }[],
}));
vi.mock("expo-secure-store", () => ({
  getItem: (key: string) => mocks.storage.get(key) ?? null,
  setItem: (key: string, value: string) => mocks.storage.set(key, value),
  deleteItemAsync: async (key: string) => {
    mocks.storage.delete(key);
  },
}));
vi.mock("react-native", () => ({
  Dimensions: { get: () => mocks.screen },
  View: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
  useWindowDimensions: () => mocks.screen,
}));
vi.mock("@/components/settings/SettingsUI", () => ({
  SettingsPage: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
  Section: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
  Choice: (props: (typeof mocks.choices)[number]) => {
    mocks.choices.push(props);
    return null;
  },
}));
vi.mock("@/components/ui/AccentPicker", () => ({ AccentPicker: () => null }));
vi.mock("@/lib/appearance", () => ({
  useThemePref: () => "system",
  setThemePref: () => {},
}));
vi.mock("@/lib/fontPref", () => ({ useFontPref: () => "system", setFontPref: () => {} }));
vi.mock("@/lib/fonts", () => ({ FONT_OPTIONS: [] }));
vi.mock("@/lib/languagePref", () => ({
  useLanguagePref: () => "system",
  setLanguagePref: () => {},
}));

let root: Root;
let column: unknown;
let composer: unknown;

beforeEach(() => {
  vi.resetModules();
  mocks.storage.clear();
  mocks.screen = { width: 412, height: 915 };
  mocks.choices = [];
  const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
  for (const [key, value] of Object.entries({
    window,
    document: window.document,
    navigator: window.navigator,
    HTMLElement: window.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  }))
    vi.stubGlobal(key, value);
  root = createRoot(window.document.getElementById("root") as unknown as HTMLElement);
});

afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

async function renderColumns() {
  const layout = await import("./layout");
  function Probe() {
    column = layout.useReadingColumn();
    composer = layout.useComposerColumn();
    return null;
  }
  await act(async () => root.render(<Probe />));
  return layout;
}

async function renderAppearance() {
  const { default: Appearance } = await import("@/app/(authed)/settings/appearance");
  await act(async () =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <Appearance />
      </I18nextProvider>,
    ),
  );
  return mocks.choices.findLast((choice) => choice.title === "Chat width");
}

describe("whether the chat width is worth a setting", () => {
  it("is not on phones, which stay in portrait and narrower than the column", async () => {
    const { canWidenReadingColumn } = await import("./layout");
    expect(canWidenReadingColumn({ width: 412, height: 915 })).toBe(false);
    expect(canWidenReadingColumn({ width: 915, height: 412 })).toBe(false);
    expect(canWidenReadingColumn({ width: 480, height: 1040 })).toBe(false);
  });

  it("offers Wide only where the conversation beside the sidebar is wider than it", async () => {
    const { canNarrowWideColumn } = await import("./layout");
    expect(canNarrowWideColumn({ width: 800, height: 1280 })).toBe(false);
    expect(canNarrowWideColumn({ width: 924, height: 1480 })).toBe(false);
    expect(canNarrowWideColumn({ width: 1024, height: 1366 })).toBe(false);
    expect(canNarrowWideColumn({ width: 1000, height: 1600 })).toBe(true);
  });

  it("is on tablets, which turn wider than the column", async () => {
    const { canWidenReadingColumn } = await import("./layout");
    expect(canWidenReadingColumn({ width: 600, height: 960 })).toBe(true);
    expect(canWidenReadingColumn({ width: 1280, height: 800 })).toBe(true);
    expect(canWidenReadingColumn({ width: 1024, height: 1366 })).toBe(true);
  });
});

describe("the reading and composer columns", () => {
  it("keep the reading column by default", async () => {
    const layout = await renderColumns();
    expect(column).toBe(layout.readingColumn);
    expect(composer).toBe(layout.composerColumn);
  });

  it("take the wide column once chosen", async () => {
    await renderColumns();
    const { setChatWidthPref } = await import("./chatWidthPref");
    await act(async () => setChatWidthPref("wide"));
    expect(column).toMatchObject({ width: "100%", maxWidth: 1152 });
    expect(composer).toMatchObject({ width: "100%", maxWidth: 1184 });
    expect(mocks.storage.get("overtchat.chatWidthPref")).toBe("wide");
  });

  it("take the full width once chosen, and remember it on the device", async () => {
    await renderColumns();
    const { setChatWidthPref } = await import("./chatWidthPref");
    await act(async () => setChatWidthPref("full"));
    expect(column).not.toHaveProperty("maxWidth");
    expect(composer).not.toHaveProperty("maxWidth");
    expect(column).toMatchObject({ width: "100%" });
    expect(mocks.storage.get("overtchat.chatWidthPref")).toBe("full");

    await act(async () => setChatWidthPref("default"));
    expect(column).toHaveProperty("maxWidth", 768);
    expect(mocks.storage.has("overtchat.chatWidthPref")).toBe(false);
  });

  it("start at the full width a device saved", async () => {
    mocks.storage.set("overtchat.chatWidthPref", "full");
    await renderColumns();
    expect(column).not.toHaveProperty("maxWidth");
  });

  it("ignore a stored value they do not know", async () => {
    mocks.storage.set("overtchat.chatWidthPref", "huge");
    const layout = await renderColumns();
    expect(column).toBe(layout.readingColumn);
  });
});

describe("the Appearance setting", () => {
  it("is hidden on a phone", async () => {
    expect(await renderAppearance()).toBeUndefined();
    expect(mocks.choices.map((choice) => choice.title)).toEqual([
      "Theme",
      "Interface font",
      "Language",
    ]);
  });

  // A tablet of 1280 points is narrower than the wide column beside the
  // sidebar, so Wide and Full width would look the same.
  it("offers Standard and Full width on a tablet narrower than the wide column", async () => {
    mocks.screen = { width: 800, height: 1280 };
    const choice = await renderAppearance();
    expect(choice?.value).toBe("default");
    expect(choice?.options).toEqual([
      { value: "default", label: "Standard" },
      { value: "full", label: "Full width" },
    ]);
  });

  it("shows a saved Wide as the full width it gives there", async () => {
    mocks.screen = { width: 800, height: 1280 };
    mocks.storage.set("overtchat.chatWidthPref", "wide");
    expect((await renderAppearance())?.value).toBe("full");
  });

  it("offers Wide as well where the conversation beside the sidebar is wider than it", async () => {
    mocks.screen = { width: 1000, height: 1600 };
    const choice = await renderAppearance();
    expect(choice?.options).toEqual([
      { value: "default", label: "Standard" },
      { value: "wide", label: "Wide" },
      { value: "full", label: "Full width" },
    ]);
    await act(async () => choice!.onChange("full"));
    expect(mocks.choices.findLast((entry) => entry.title === "Chat width")?.value).toBe(
      "full",
    );
    expect(mocks.storage.get("overtchat.chatWidthPref")).toBe("full");
  });
});
