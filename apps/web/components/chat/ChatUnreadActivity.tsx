"use client";

import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useLocation } from "@tanstack/react-router";
import {
  markChatSeen,
  useActiveChatIds,
  useChats,
} from "@/lib/queries/chats";
import { chatKeys } from "@/lib/queries/keys";
import { chatIdOfPath } from "@/lib/scheduled-tasks/activity";

/** Whether the window is the one the person is looking at. */
function useWindowAttended(): boolean {
  const [attended, setAttended] = useState(true);
  useEffect(() => {
    const update = () =>
      setAttended(document.visibilityState === "visible" && document.hasFocus());
    update();
    document.addEventListener("visibilitychange", update);
    window.addEventListener("focus", update);
    window.addEventListener("blur", update);
    return () => {
      document.removeEventListener("visibilitychange", update);
      window.removeEventListener("focus", update);
      window.removeEventListener("blur", update);
    };
  }, []);
  return attended;
}

/**
 * Keeps the chat list's unread dots in step with what the person has seen: a
 * reply that ends in a chat they are not on shows its dot, and the open
 * chat's replies are marked seen while the window is in front.
 */
export function ChatUnreadActivity() {
  const queryClient = useQueryClient();
  const { data: chats } = useChats();
  const { data: activeChatIds } = useActiveChatIds();
  const pathname = useLocation({ select: (location) => location.pathname });
  const attended = useWindowAttended();

  // The list says which chats are unread, and a reply that ends changes that.
  const generating = useRef<readonly string[]>([]);
  useEffect(() => {
    if (!activeChatIds) return;
    const ended = generating.current.some((id) => !activeChatIds.includes(id));
    generating.current = activeChatIds;
    if (ended) void queryClient.invalidateQueries({ queryKey: chatKeys.list() });
  }, [activeChatIds, queryClient]);

  const openChatId = chatIdOfPath(pathname);
  const openIsUnread =
    openChatId !== null &&
    chats?.some((chat) => chat.id === openChatId && chat.unread) === true;
  useEffect(() => {
    if (!openIsUnread || !attended || !openChatId) return;
    // A look the server missed is reported again with the next list.
    void markChatSeen(queryClient, openChatId).catch(() => undefined);
  }, [attended, openChatId, openIsUnread, queryClient]);

  return null;
}
