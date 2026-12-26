import { useEffect, useMemo, useRef } from "react";
import { i18n } from "@overtchat/shared/i18n";
import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import {
  chatTitleRefetchInterval,
  getChatQueueStore,
  type ChatKind,
} from "@overtchat/shared";
import { authFetch, getApiBase } from "@/lib/api";
import { queryKeys } from "@/lib/queries/keys";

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

export function useChats() {
  return useQuery({
    queryKey: queryKeys.chats(),
    queryFn: async (): Promise<ChatListItem[]> => {
      const res = await authFetch(`${getApiBase()}/api/chats`);
      if (!res.ok) throw new Error(i18n.t("common.mobile.errors.loadChats", { status: res.status }));
      const json = (await res.json()) as { chats: ChatListItem[] };
      return json.chats;
    },
    staleTime: 30_000,
    // A title can land after the reply that started it has ended.
    refetchInterval: (query) => chatTitleRefetchInterval(query.state.data),
  });
}

/** Tells the server the chat is in front of its owner, and drops its dot here. */
export async function markChatSeen(
  client: QueryClient,
  chatId: string,
): Promise<void> {
  client.setQueryData<ChatListItem[]>(queryKeys.chats(), (chats) =>
    chats?.map((chat) =>
      chat.id === chatId && chat.unread ? { ...chat, unread: false } : chat,
    ),
  );
  const res = await authFetch(
    `${getApiBase()}/api/chats/${encodeURIComponent(chatId)}/seen`,
    { method: "POST" },
  );
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
}

/**
 * Marks a chat's replies as read while it is the chat on screen. `watching`
 * is false when another screen covers it or the app is away. A server from
 * before chats kept this marker never reports one unread, so is never told.
 */
export function useReadChatReplies(chatId: string, watching: boolean) {
  const client = useQueryClient();
  const { data: chats } = useChats();
  const unread =
    watching && chats?.some((chat) => chat.id === chatId && chat.unread) === true;
  useEffect(() => {
    if (!unread) return;
    // A look the server missed is reported again with the next list.
    void markChatSeen(client, chatId).catch(() => undefined);
  }, [chatId, client, unread]);
}

const ACTIVE_CHATS_POLL_MS = 2_000;

async function fetchActiveChatIds(): Promise<string[]> {
  const res = await authFetch(`${getApiBase()}/api/chats/active`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = (await res.json()) as { activeChatIds: string[] };
  return json.activeChatIds;
}

/**
 * Keeps a chat list that is on screen in step with replies: which chats are
 * writing, for the drawer to mark, and the list read again when one stops, so
 * a reply that ended in a chat nobody is on shows as new. `watching` is true
 * while the list is in front of the person, and `openChatId` is the chat on
 * screen: leaving a chat is when its reply can go on unwatched. The server is
 * asked which chats are writing, again and again only while one is.
 */
export function useChatReplyWatch(
  watching: boolean,
  openChatId: string | null,
): ReadonlySet<string> {
  const client = useQueryClient();
  const { data: activeChatIds, refetch } = useQuery({
    queryKey: queryKeys.activeChats(),
    queryFn: fetchActiveChatIds,
    enabled: watching,
    refetchInterval: (query) =>
      (query.state.data?.length ?? 0) > 0 ? ACTIVE_CHATS_POLL_MS : false,
    retry: false,
  });
  useEffect(() => {
    if (watching) void refetch({ cancelRefetch: false });
  }, [watching, openChatId, refetch]);

  const writing = useRef<readonly string[]>([]);
  useEffect(() => {
    if (!activeChatIds) return;
    const ended = writing.current.some((id) => !activeChatIds.includes(id));
    writing.current = activeChatIds;
    if (ended) void client.invalidateQueries({ queryKey: queryKeys.chats() });
  }, [activeChatIds, client]);
  return useMemo(() => new Set(activeChatIds ?? []), [activeChatIds]);
}

/**
 * Marks a chat as writing as soon as it sends, and as done once its reply
 * ends, before the server is next asked, as the web's chat does.
 */
export function setActiveChatInCache(
  client: QueryClient,
  chatId: string,
  active: boolean,
) {
  client.setQueryData<string[]>(queryKeys.activeChats(), (current = []) => {
    const contains = current.includes(chatId);
    if (active) return contains ? current : [...current, chatId];
    return contains ? current.filter((id) => id !== chatId) : current;
  });
}

export function useRenameChat() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, title }: { id: string; title: string }) => {
      const res = await authFetch(`${getApiBase()}/api/chats/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title }),
      });
      if (!res.ok) throw new Error(i18n.t("common.mobile.errors.renameFailed", { status: res.status }));
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.chats() }),
  });
}

export function useSetChatPinned() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, pinned }: { id: string; pinned: boolean }) => {
      const res = await authFetch(`${getApiBase()}/api/chats/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pinned }),
      });
      if (!res.ok) throw new Error(i18n.t("common.mobile.errors.updatePinFailed", { status: res.status }));
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.chats() }),
  });
}

export function useDeleteChat() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const res = await authFetch(`${getApiBase()}/api/chats/${id}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error(i18n.t("common.mobile.errors.deleteFailed", { status: res.status }));
    },
    onSuccess: (_, id) => {
      getChatQueueStore(qc).deleteChat(id);
      return qc.invalidateQueries({ queryKey: queryKeys.chats() });
    },
  });
}

/** Starts a chat from another one, up to and including one of its replies. */
export function useForkChat() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, messageId }: { id: string; messageId: string }) => {
      const res = await authFetch(
        `${getApiBase()}/api/chat/${encodeURIComponent(id)}/fork`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ messageId }),
        },
      );
      if (!res.ok) throw new Error(i18n.t("common.mobile.errors.forkFailed", { status: res.status }));
      return (await res.json()) as { id: string };
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.chats() });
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
      const res = await authFetch(`${getApiBase()}/api/chats/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId }),
      });
      if (!res.ok) throw new Error(i18n.t("common.mobile.errors.moveFailed", { status: res.status }));
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.chats() }),
  });
}
