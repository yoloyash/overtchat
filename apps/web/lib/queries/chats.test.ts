import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import {
  CHAT_TITLE_POLL_MS,
  CHAT_TITLE_TIMEOUT_MS,
  chatTitleRefetchInterval,
} from "@overtchat/shared";
import {
  ACTIVE_CHATS_POLL_MS,
  activeChatsRefetchInterval,
  setActiveChatInCache,
} from "./chats";
import { chatKeys } from "./keys";

describe("active chat query state", () => {
  it("polls only while at least one chat is active", () => {
    expect(activeChatsRefetchInterval(undefined)).toBe(false);
    expect(activeChatsRefetchInterval([])).toBe(false);
    expect(activeChatsRefetchInterval(["chat"])).toBe(ACTIVE_CHATS_POLL_MS);
  });

  it("optimistically adds, deduplicates, and removes chat IDs", () => {
    const queryClient = new QueryClient();

    setActiveChatInCache(queryClient, "chat-a", true);
    setActiveChatInCache(queryClient, "chat-a", true);
    setActiveChatInCache(queryClient, "chat-b", true);
    expect(queryClient.getQueryData(chatKeys.active())).toEqual([
      "chat-a",
      "chat-b",
    ]);

    setActiveChatInCache(queryClient, "chat-a", false);
    expect(queryClient.getQueryData(chatKeys.active())).toEqual(["chat-b"]);
  });
});

describe("chat list refresh while a title is on its way", () => {
  const now = 1_000_000_000;

  it("does not poll a list whose chats all have titles", () => {
    expect(chatTitleRefetchInterval(undefined, now)).toBe(false);
    expect(chatTitleRefetchInterval([], now)).toBe(false);
    expect(
      chatTitleRefetchInterval([{ title: "Titled", updatedAt: now }], now),
    ).toBe(false);
  });

  it("polls while a recently updated chat has no title", () => {
    expect(
      chatTitleRefetchInterval(
        [
          { title: "Titled", updatedAt: now },
          { title: null, updatedAt: now - CHAT_TITLE_TIMEOUT_MS },
        ],
        now,
      ),
    ).toBe(CHAT_TITLE_POLL_MS);
  });

  it("stops once the title can no longer be on its way", () => {
    expect(
      chatTitleRefetchInterval(
        [{ title: null, updatedAt: now - CHAT_TITLE_TIMEOUT_MS - 15_000 }],
        now,
      ),
    ).toBe(false);
  });
});
