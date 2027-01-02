import React, { act, type ReactElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { EnrichedMarkdownTextProps } from "react-native-enriched-markdown";
import type { CodeExecutionFile } from "@overtchat/shared";

const mocks = vi.hoisted(() => ({
  props: undefined as unknown,
  openURL: vi.fn(() => Promise.resolve()),
  save: vi.fn(),
}));

vi.mock("react-i18next", () => {
  // One function for every call, as the real hook returns while the language is unchanged.
  const t = (key: string) => key;
  return { useTranslation: () => ({ t }) };
});
vi.mock("react-native", () => ({
  Linking: { openURL: mocks.openURL },
  Text: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
  View: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  StyleSheet: { create: (value: unknown) => value, hairlineWidth: 1 },
}));
vi.mock("react-native-enriched-markdown", () => ({
  EnrichedMarkdownText: (props: unknown) => {
    mocks.props = props;
    return null;
  },
}));
vi.mock("@/lib/theme", () => {
  // One object for every call, as the real hook returns while the theme is unchanged.
  const theme = {
    colors: { foreground: "#fff", mutedForeground: "#999" },
    fonts: {},
    radii: {},
    scheme: "dark",
  };
  return { useTheme: () => theme };
});
vi.mock("./CodeExecutionFiles", () => ({
  CodeExecutionFiles: ({ files }: { files: CodeExecutionFile[] }) => <figure>{files[0].name}</figure>,
  useSaveFile: () => ({ saving: null, save: mocks.save }),
}));

import { CodeBlock } from "./CodeBlock";
import { MarkdownBody } from "./MarkdownBody";

const chart = { id: "chart", url: "/api/uploads/chart", name: "Chart.png", mediaType: "image/png", size: 1 };
const files = new Map([["chart.png", chart]]);
const source = { link: "https://commonmark.org/help/", title: "Help", snippet: "" };

let root: Root;
let container: HTMLElement;

beforeEach(() => {
  const { document, window } = parseHTML("<!doctype html><html><body><div id='root'></div></body></html>");
  Object.assign(globalThis, { document, window, IS_REACT_ACT_ENVIRONMENT: true });
  container = document.getElementById("root") as unknown as HTMLElement;
  root = createRoot(container);
  mocks.openURL.mockClear();
  mocks.save.mockClear();
});

afterEach(() => act(() => root.unmount()));

function render(element: ReactNode) {
  act(() => root.render(element));
  return mocks.props as EnrichedMarkdownTextProps;
}

/** What the renderer shows in place of a block, drawn into the page. */
function show(element: ReactElement | undefined) {
  act(() => root.render(<>{element ?? null}</>));
}

const image = (url: string, altText: string) =>
  ({ kind: "image", id: "i", placement: "root", url, altText, title: "", occurrenceId: "o" }) as const;
const link = (url: string, label: string) =>
  ({ kind: "link", id: "l", placement: "root", url, label, title: "" }) as const;

it("lets a finished reply be selected, and a held block be copied, with its links still opening", () => {
  const props = render(<MarkdownBody text="[site](https://example.org)" selectable />);
  expect(props.selectable).toBe(true);
  expect(props.enableBlockContextMenu).toBe(true);
  props.onLinkPress!({ url: "https://example.org" });
  expect(mocks.openURL).toHaveBeenCalledWith("https://example.org");
});

it("keeps selection off while a reply is written, and where nothing asks for it", () => {
  for (const props of [
    render(<MarkdownBody text="Streaming" selectable streaming />),
    render(<MarkdownBody text="Thinking" variant="thinking" />),
    render(<MarkdownBody text="Body" />),
  ]) {
    expect(props.selectable).toBe(false);
    expect(props.enableBlockContextMenu).toBe(false);
  }
});

it("names the copy menus from the catalog and leaves the Markdown copy out of a selection", () => {
  const props = render(<MarkdownBody text="Text" selectable />);
  expect(props.selectionMenuConfig).toEqual({
    copy: { label: "common.actions.copy" },
    copyAsMarkdown: { enabled: false, label: "common.markdown.copyAsMarkdown" },
    copyImageUrl: { enabled: false },
  });
});

it("turns a citation into a link that opens its source", () => {
  const props = render(
    <MarkdownBody text={"A claim \uE202turn0search0."} sourceLookup={() => ({ source, number: 1 })} />,
  );
  expect(props.markdown).toBe("A claim  [Commonmark](<cite:https://commonmark.org/help/>) .");
  expect(Object.keys(props.markdownStyle!.linkVariants!)).toEqual(["^cite:"]);

  props.onLinkPress!({ url: "cite:https://commonmark.org/help/" });
  expect(mocks.openURL).toHaveBeenCalledWith("https://commonmark.org/help/");
});

it("opens an ordinary link", () => {
  render(<MarkdownBody text="[site](https://example.org)" />).onLinkPress!({ url: "https://example.org" });
  expect(mocks.openURL).toHaveBeenCalledWith("https://example.org");
});

it("saves a run's file when its link is pressed, and ignores a name no run returned", () => {
  const props = render(<MarkdownBody text="[the chart](chart.png)" codeFiles={files} />);
  props.onLinkPress!({ url: "sandbox:/mnt/data/outputs/chart.png" });
  expect(mocks.save).toHaveBeenCalledWith(chart);

  props.onLinkPress!({ url: "missing.csv" });
  expect(mocks.save).toHaveBeenCalledTimes(1);
  expect(mocks.openURL).not.toHaveBeenCalled();
});

it("shows a run's file for an image or a line that is only its link", () => {
  const { renderers } = render(<MarkdownBody text="" codeFiles={files} />);
  show(renderers!.image!(image("sandbox:/mnt/data/chart.png", "Chart")));
  expect(container.querySelector("figure")?.textContent).toBe("Chart.png");
  show(renderers!.link!(link("chart.png", "chart.png")));
  expect(container.querySelector("figure")?.textContent).toBe("Chart.png");
});

it("gives each file link on a shared line a paragraph, so each shows its file", () => {
  const props = render(<MarkdownBody text="[a](chart.png) [b](report.csv)" codeFiles={files} />);
  expect(props.markdown).toBe("[a](chart.png)\n\n[b](report.csv)");
});

it("shows a file no run returned as its name, and nothing when it has none", () => {
  const { renderers } = render(<MarkdownBody text="" />);
  show(renderers!.image!(image("sandbox:/mnt/data/chart.png", "chart.png")));
  expect(container.querySelector("span")?.textContent).toBe("chart.png");
  expect(renderers!.image!(image("sandbox:/mnt/data/chart.png", ""))).toBeUndefined();
});

it("leaves web images and links to the native renderer", () => {
  const { renderers } = render(<MarkdownBody text="" codeFiles={files} />);
  expect(renderers!.image!(image("https://example.org/a.png", "A"))).toBeUndefined();
  expect(renderers!.link!(link("https://example.org", "site"))).toBeUndefined();
});

it("hands a table to the renderer as its own block that wraps", () => {
  const table = "| Shop | Preis |\n| --- | --: |\n| baby-online-kaufhaus.de | 56,99 € |";
  const props = render(<MarkdownBody text={table} />);
  expect(props.markdown.startsWith("```table-wrap\n")).toBe(true);
  expect(props.markdown).not.toContain("| ---");

  const code = JSON.stringify({ header: ["Shop", "Preis"], align: [null, "right"], rows: [["baby-online-kaufhaus.de", "56,99 €"]] });
  show(props.renderers!.code!({ kind: "code", id: "c", placement: "root", language: "table-wrap", code, isComplete: true }));
  expect(container.textContent).toContain("baby-online-kaufhaus.de");
  expect(container.textContent).toContain("56,99 €");
  // Any other fence stays native.
  expect(props.renderers!.code!({ kind: "code", id: "c", placement: "root", language: "ts", code: "a", isComplete: true })).toBeUndefined();
});

it("keeps the reply's file lookup when opening a file in a table cell", () => {
  const text = "| Name | File |\n| --- | --- |\n| Plot | [chart](chart.png) |";
  const props = render(<MarkdownBody text={text} codeFiles={files} />);
  const code = props.markdown.split("\n")[1];
  show(props.renderers!.code!({ kind: "code", id: "c", placement: "root", language: "table-wrap", code, isComplete: true }));
  const cell = mocks.props as EnrichedMarkdownTextProps;
  expect(cell.markdown).toBe("[chart](chart.png)");
  cell.onLinkPress!({ url: "chart.png" });
  expect(mocks.save).toHaveBeenCalledWith(chart);
  show(cell.renderers!.link!(link("chart.png", "chart")));
  expect(container.querySelector("figure")?.textContent).toBe("Chart.png");
});

it("keeps a table in reasoning as written", () => {
  const table = "| a | b |\n| --- | --- |\n| 1 | 2 |";
  expect(render(<MarkdownBody text={table} variant="thinking" />).markdown).toBe(table);
});

it("keeps its handlers when only the text grows, so earlier blocks are not redrawn", () => {
  const before = render(<MarkdownBody text="one" codeFiles={files} />);
  const after = render(<MarkdownBody text="one two" codeFiles={files} />);
  expect(after.onLinkPress).toBe(before.onLinkPress);
  expect(after.renderers).toBe(before.renderers);
  expect(after.markdownStyle).toBe(before.markdownStyle);
});

it("defers code highlighting only while the text is being written", () => {
  expect(render(<MarkdownBody text="one" />).streamingAnimation).toBe(false);
  const props = render(<MarkdownBody text="one" streaming />);
  expect(props.streamingAnimation).toBe(true);
  expect(props.streamingConfig).toMatchObject({ codeBlockMode: "progressive" });
});

it("draws reasoning smaller and muted", () => {
  const { markdownStyle } = render(<MarkdownBody text="thinking" variant="thinking" />);
  expect(markdownStyle!.paragraph).toMatchObject({ fontSize: 13, color: "#999" });
});

it("fences code with more backticks than the code contains", () => {
  const props = render(<CodeBlock code={"a ``` b ```` c"} language="ts {1}" />);
  expect(props.markdown).toBe("`````ts\na ``` b ```` c\n`````");
});

it("leaves the fence open while the code is being written", () => {
  const props = render(<CodeBlock code="let a" language="ts" streaming />);
  expect(props.markdown).toBe("```ts\nlet a");
  expect(props.streamingAnimation).toBe(true);
});
