/**
 * How wide chats and agent sessions read: the default reading column, or the
 * full width beside the sidebar. A device preference, like the font.
 * `--chat-max-width` in `app/globals.css` follows the attribute.
 */
export const CHAT_WIDTH_STORAGE_KEY = "overtchat_chat_width";
export const CHAT_WIDTH_ATTRIBUTE = "data-chat-width";

export const CHAT_WIDTHS = ["default", "full"] as const;
export type ChatWidth = (typeof CHAT_WIDTHS)[number];
export const DEFAULT_CHAT_WIDTH: ChatWidth = "default";

export function resolveChatWidth(value: unknown): ChatWidth {
  return value === "full" ? "full" : DEFAULT_CHAT_WIDTH;
}

/** The default column needs no mark, so a fresh device matches the CSS. */
export function applyChatWidth(value: unknown): void {
  const root = document.documentElement;
  if (resolveChatWidth(value) === "full") root.setAttribute(CHAT_WIDTH_ATTRIBUTE, "full");
  else root.removeAttribute(CHAT_WIDTH_ATTRIBUTE);
}
