import type { Blockquote, Root } from "mdast";
import { visit } from "unist-util-visit";

/** Custom element used internally; the source remains a portable Markdown quote. */
export const CALLOUT_TAG = "chat-callout";
export const CALLOUT_ALLOWED_TAGS = { [CALLOUT_TAG]: ["kind"] };

export const CALLOUT_KINDS = ["note", "tip", "important", "warning", "caution"] as const;
export type CalloutKind = (typeof CALLOUT_KINDS)[number];

const CALLOUT_PREFIX = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:[\t ]*\r?\n|[\t ]+|$)/i;

export function isCalloutKind(value: unknown): value is CalloutKind {
  return typeof value === "string" && (CALLOUT_KINDS as readonly string[]).includes(value);
}

/** Adds GitHub-style callout semantics without teaching models a new HTML format. */
export function chatCallouts() {
  return (tree: Root) => {
    visit(tree, "blockquote", (node: Blockquote) => {
      const paragraph = node.children[0];
      if (paragraph?.type !== "paragraph") return;
      const text = paragraph.children[0];
      if (text?.type !== "text") return;

      const match = CALLOUT_PREFIX.exec(text.value);
      if (!match) return;

      text.value = text.value.slice(match[0].length);
      if (!text.value) paragraph.children.shift();
      if (paragraph.children.length === 0) node.children.shift();

      node.data = {
        ...node.data,
        hName: CALLOUT_TAG,
        hProperties: {
          ...node.data?.hProperties,
          kind: match[1].toLowerCase(),
        },
      };
    });
  };
}
