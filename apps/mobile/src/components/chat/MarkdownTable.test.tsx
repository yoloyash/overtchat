import React, { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("react-native", () => ({
  Text: ({ children, style }: { children?: ReactNode; style?: unknown }) => (
    <span data-style={JSON.stringify(style)}>{children}</span>
  ),
  View: ({ children, style }: { children?: ReactNode; style?: unknown }) => (
    <div data-style={JSON.stringify(style)}>{children}</div>
  ),
  StyleSheet: { create: (value: unknown) => value, hairlineWidth: 1 },
}));
vi.mock("@/lib/theme", () => {
  const theme = {
    colors: { foreground: "#fff", mutedForeground: "#999", card: "#111", input: "#333" },
    fonts: { sansRegular: "R", sansSemiBold: "S" },
    radii: { md: 8 },
  };
  return { useTheme: () => theme };
});

import { MarkdownTable } from "./MarkdownTable";
import type { ParsedTable } from "@/lib/chat/markdown-tables";

const table: ParsedTable = {
  header: ["Shop", "Artikel", "Gesamt"],
  align: [null, null, "right"],
  rows: [
    ["baby-online-kaufhaus.de", "46,99 €", "56,99 €"],
    ["**BabyOne**", "44,99 €", "49,98 €"],
  ],
};

let root: Root;
let container: HTMLElement;

beforeEach(() => {
  const { document, window } = parseHTML("<!doctype html><html><body><div id='root'></div></body></html>");
  Object.assign(globalThis, { document, window, IS_REACT_ACT_ENVIRONMENT: true });
  container = document.getElementById("root") as unknown as HTMLElement;
  root = createRoot(container);
});

afterEach(() => act(() => root.unmount()));

const renderTable = (value: ParsedTable = table) =>
  act(() =>
    root.render(<MarkdownTable table={value} renderCell={(text) => <em data-md>{text}</em>} />),
  );

const style = (element: Element | null) => JSON.parse(element?.getAttribute("data-style") ?? "{}");
const spans = () => [...container.querySelectorAll("span")];
const cell = (text: string) => spans().find((span) => span.textContent === text) ?? null;

it("shows the header and every cell", () => {
  renderTable();
  for (const text of ["Shop", "Artikel", "Gesamt", "baby-online-kaufhaus.de", "46,99 €", "49,98 €"]) {
    expect(cell(text), text).not.toBeNull();
  }
});

it("draws a cell with Markdown through the renderer and a plain one as text", () => {
  renderTable();
  expect([...container.querySelectorAll("em[data-md]")].map((el) => el.textContent)).toEqual(["**BabyOne**"]);
  expect(cell("44,99 €")).not.toBeNull();
});

it("lets the columns share the width by what they hold, so a long name gets more room", () => {
  renderTable();
  const box = container.querySelector("div") as Element;
  const headerRow = box.children[0];
  const cells = [...headerRow.children];
  const grows = cells.map((el) => style(el)[1].flexGrow);
  expect(grows[0]).toBeGreaterThan(grows[1]);
  expect(grows[0]).toBeGreaterThan(grows[2]);
  // Every column starts from nothing and may shrink, so the width is split, never exceeded.
  expect(style(cells[0])[0]).toMatchObject({ flexBasis: 0, flexShrink: 1 });
});

it("lines numbers up on the right and names on the left", () => {
  renderTable();
  expect(style(cell("46,99 €")).textAlign).toBe("right");
  expect(style(cell("baby-online-kaufhaus.de")).textAlign).toBe("left");
  expect(style(cell("Gesamt")).textAlign).toBe("right");
});

it("follows the alignment a table asks for", () => {
  renderTable({ ...table, align: ["center", null, null] });
  expect(style(cell("baby-online-kaufhaus.de")).textAlign).toBe("center");
});

it("names the first column in bold", () => {
  renderTable();
  expect(style(cell("baby-online-kaufhaus.de")).fontFamily).toBe("S");
  expect(style(cell("46,99 €")).fontFamily).toBe("R");
});
