import { renderToStaticMarkup } from "react-dom/server";
import { parseHTML } from "linkedom";
import { I18nextProvider } from "react-i18next";
import { Streamdown, defaultRemarkPlugins } from "streamdown";
import { describe, expect, it } from "vitest";
import { i18n } from "@overtchat/shared/i18n";
import { RICH_MARKDOWN_COMPONENTS } from "@/components/chat/RichMarkdown";
import { CALLOUT_ALLOWED_TAGS, CALLOUT_KINDS, chatCallouts } from "./callouts";

function render(markdown: string) {
  return parseHTML(
    renderToStaticMarkup(
      <I18nextProvider i18n={i18n}>
        <Streamdown
          mode="static"
          remarkPlugins={[...Object.values(defaultRemarkPlugins), chatCallouts]}
          allowedTags={CALLOUT_ALLOWED_TAGS}
          components={RICH_MARKDOWN_COMPONENTS}
        >
          {markdown}
        </Streamdown>
      </I18nextProvider>,
    ),
  ).document;
}

describe("rich response markdown", () => {
  it("renders every supported callout from portable Markdown quotes", () => {
    const document = render(
      CALLOUT_KINDS.map((kind) => `> [!${kind.toUpperCase()}]\n> Body for ${kind}.`).join("\n\n"),
    );

    for (const kind of CALLOUT_KINDS) {
      const callout = document.querySelector(`[data-chat-callout="${kind}"]`);
      expect(callout?.textContent).toContain(`Body for ${kind}.`);
      expect(callout?.textContent).not.toContain(`[!${kind.toUpperCase()}]`);
      expect(callout?.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
    }
    expect(document.querySelectorAll("[data-chat-callout]")).toHaveLength(CALLOUT_KINDS.length);
  });

  it("supports inline callout bodies and preserves Markdown inside them", () => {
    const document = render("> [!warning] **Stop** before continuing.\n>\n> - First\n> - Second");

    const callout = document.querySelector("[data-chat-callout=warning]");
    expect(callout?.querySelector("[data-streamdown=strong]")?.textContent).toBe("Stop");
    expect(callout?.querySelectorAll("li")).toHaveLength(2);
  });

  it("keeps ordinary and unknown quotes unchanged", () => {
    const document = render("> A regular quote.\n\n> [!INFO]\n> Not a supported callout.");

    expect(document.querySelector("[data-chat-callout]")).toBeNull();
    const quotes = [...document.querySelectorAll("blockquote")];
    expect(quotes).toHaveLength(2);
    expect(quotes[1]?.textContent).toContain("[!INFO]");
  });

  it("makes wide tables scrollable without losing their built-in controls", () => {
    const document = render("| Option | Result |\n| --- | --- |\n| A | Ready |\n| B | Later |");

    const table = document.querySelector("table");
    expect(table?.className).toContain("min-w-[32rem]");
    expect(document.querySelector("[data-streamdown=table-wrapper]")).not.toBeNull();
    expect(document.querySelector("button[title='Copy table']")).not.toBeNull();
    expect(document.querySelector("button[title='Download table']")).not.toBeNull();
    expect(document.querySelectorAll("[data-streamdown=table-row]")).toHaveLength(3);
    expect(document.querySelector("[data-streamdown=table-cell]")?.className).toContain("align-top");
  });
});
