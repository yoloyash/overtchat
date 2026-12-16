"use client";

import {
  type QueryClient,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import type { UIMessage } from "ai";
import {
  chatTitleRefetchInterval,
  getChatQueueStore,
  type ChatKind,
} from "@overtchat/shared";
import { CHAT_MESSAGE_PAGE_SIZE } from "@/lib/chat/history";
import { chatKeys, libraryKeys } from "@/lib/queries/keys";
import type { ChatUsageResponse } from "@/lib/usage/types";
import { apiUrl } from "@/lib/api-url";

export type ChatListItem = {
  id: string;
  title: string | null;
  pinned?: boolean;
  kind: ChatKind;
  projectId: string | null;
  updatedAt: number;
  /** The scheduled task whose run started this chat, when one did. */
  scheduledTaskName?: string;
  /** A reply ended here that the owner has not had in front of them. */
  unread?: boolean;
};

export type ActiveChatIdsResponse = {
  activeChatIds: string[];
};

export const ACTIVE_CHATS_POLL_MS = 2_000;

async function fetchChats(): Promise<ChatListItem[]> {
  const r = await fetch(apiUrl("/api/chats"));
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const json = (await r.json()) as { chats: ChatListItem[] };
  return json.chats;
}

export const chatListQuery = queryOptions({
  queryKey: chatKeys.list(),
  queryFn: fetchChats,
});

export function useChats() {
  return useQuery({
    ...chatListQuery,
    refetchInterval: (query) => chatTitleRefetchInterval(query.state.data),
  });
}

async function fetchActiveChatIds(): Promise<string[]> {
  const response = await fetch(apiUrl("/api/chats/active"), { cache: "no-store" });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const body = (await response.json()) as ActiveChatIdsResponse;
  return body.activeChatIds;
}

export function activeChatsRefetchInterval(
  activeChatIds: string[] | undefined,
): number | false {
  return activeChatIds && activeChatIds.length > 0
    ? ACTIVE_CHATS_POLL_MS
    : false;
}

export const activeChatIdsQuery = queryOptions({
  queryKey: chatKeys.active(),
  queryFn: fetchActiveChatIds,
});

export function useActiveChatIds() {
  return useQuery({
    ...activeChatIdsQuery,
    staleTime: 1_000,
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
    refetchInterval: (query) => activeChatsRefetchInterval(query.state.data),
    retry: false,
  });
}

export function setActiveChatInCache(
  queryClient: QueryClient,
  chatId: string,
  active: boolean,
) {
  queryClient.setQueryData<string[]>(chatKeys.active(), (current = []) => {
    const containsChat = current.includes(chatId);
    if (active) return containsChat ? current : [...current, chatId];
    return containsChat ? current.filter((id) => id !== chatId) : current;
  });
}

/** Tells the server the chat is in front of its owner, and drops its dot here. */
export async function markChatSeen(
  queryClient: QueryClient,
  chatId: string,
): Promise<void> {
  queryClient.setQueryData<ChatListItem[]>(chatKeys.list(), (chats) =>
    chats?.map((chat) =>
      chat.id === chatId && chat.unread ? { ...chat, unread: false } : chat,
    ),
  );
  const response = await fetch(
    apiUrl(`/api/chats/${encodeURIComponent(chatId)}/seen`),
    { method: "POST" },
  );
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
}

export function useChatUsage(id: string, enabled = true) {
  return useQuery({
    queryKey: chatKeys.usage(id),
    queryFn: async (): Promise<ChatUsageResponse> => {
      const response = await fetch(
        apiUrl(`/api/chat/${encodeURIComponent(id)}/usage`),
      );
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return (await response.json()) as ChatUsageResponse;
    },
    enabled,
  });
}

export type ChatMessagesPage = {
  messages: UIMessage[];
  /** Absent when the desktop app talks to a server older than this field. */
  messageTimes?: Record<string, number>;
  nextCursor: string | null;
  projectId: string | null;
  kind: ChatKind;
  modelConfigId: string | null;
  /** The scheduled task whose run started this chat, when one did. */
  scheduledTaskName?: string;
  /** The MCP servers the user chose for this chat, once they have. */
  mcpServerIds?: string[];
  /** The difficulty tier the user chose, once they have. Absent on an older server. */
  modelSelectionMode?: string | null;
};

/** Fetches one page of a chat's history, newest first. Null when the chat does not exist. */
export async function fetchChatMessagesPage(
  id: string,
  cursor?: string,
  limit = CHAT_MESSAGE_PAGE_SIZE,
): Promise<ChatMessagesPage | null> {
  const params = new URLSearchParams({
    openui: "1",
    // Reading a chat here is not a look: the page reports its own.
    tracksSeen: "1",
    ...(cursor ? { cursor } : {}),
    limit: String(limit),
  });
  const response = await fetch(
    apiUrl(`/api/chat/${encodeURIComponent(id)}/messages?${params}`),
  );
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return (await response.json()) as ChatMessagesPage;
}

export function useLoadOlderChatMessages(id: string) {
  return useMutation({
    mutationFn: async ({ cursor, limit }: { cursor: string; limit?: number }) => {
      const page = await fetchChatMessagesPage(id, cursor, limit);
      if (!page) throw new Error("HTTP 404");
      return page;
    },
  });
}

export function useRenameChat() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, title }: { id: string; title: string }) => {
      const r = await fetch(apiUrl(`/api/chats/${id}`), {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title }),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: chatKeys.list() }),
  });
}

export function useSetChatPinned() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, pinned }: { id: string; pinned: boolean }) => {
      const response = await fetch(apiUrl(`/api/chats/${encodeURIComponent(id)}`), {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pinned }),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: chatKeys.list() }),
  });
}

export function useDeleteChat() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const r = await fetch(apiUrl(`/api/chats/${id}`), { method: "DELETE" });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
    },
    onSuccess: (_, id) => {
      getChatQueueStore(qc).deleteChat(id);
      return Promise.all([
        qc.invalidateQueries({ queryKey: chatKeys.list() }),
        qc.invalidateQueries({ queryKey: libraryKeys.all() }),
      ]);
    },
  });
}

/** Starts a chat from another one, up to and including one of its replies. */
export function useForkChat() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, messageId }: { id: string; messageId: string }) => {
      const response = await fetch(
        apiUrl(`/api/chat/${encodeURIComponent(id)}/fork`),
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ messageId }),
        },
      );
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return (await response.json()) as { id: string };
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: chatKeys.list() });
    },
  });
}

export function useMoveChat() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      projectId,
    }: {
      id: string;
      projectId: string | null;
    }) => {
      const r = await fetch(apiUrl(`/api/chats/${id}`), {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId }),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: chatKeys.list() }),
  });
}
