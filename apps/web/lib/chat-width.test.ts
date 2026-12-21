import { parseHTML } from "linkedom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CHAT_WIDTH_ATTRIBUTE,
  DEFAULT_CHAT_WIDTH,
  applyChatWidth,
  resolveChatWidth,
} from "./chat-width";

describe("the chat width preference", () => {
  it("is full only when full was chosen", () => {
    expect(resolveChatWidth("full")).toBe("full");
    expect(resolveChatWidth("default")).toBe("default");
    for (const stored of [null, undefined, "", "wide", true, 1, { width: "full" }]) {
      expect(resolveChatWidth(stored)).toBe(DEFAULT_CHAT_WIDTH);
    }
  });
});

describe("applying the chat width", () => {
  let root: HTMLElement;

  beforeEach(() => {
    const { window } = parseHTML("<html><body></body></html>");
    vi.stubGlobal("document", window.document);
    root = window.document.documentElement as unknown as HTMLElement;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("marks the document for the full width", () => {
    applyChatWidth("full");
    expect(root.getAttribute(CHAT_WIDTH_ATTRIBUTE)).toBe("full");
  });

  it("leaves the default and anything unknown unmarked", () => {
    applyChatWidth("full");
    applyChatWidth("default");
    expect(root.hasAttribute(CHAT_WIDTH_ATTRIBUTE)).toBe(false);
    applyChatWidth("full");
    applyChatWidth("wide");
    expect(root.hasAttribute(CHAT_WIDTH_ATTRIBUTE)).toBe(false);
  });
});
