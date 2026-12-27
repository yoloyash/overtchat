import { i18n } from "@overtchat/shared/i18n";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useRef, useState } from "react";
import type { UIMessage } from "ai";
import type { ChatKind } from "@overtchat/shared";
import { authFetch, getApiBase } from "@/lib/api";
import { queryKeys } from "@/lib/queries/keys";

export type ChatMessagesResponse = {
  messages: UIMessage[];
  /** When each saved message was sent, in epoch ms. Older servers leave it out. */
  messageTimes?: Record<string, number>;
  projectId: string | null;
  kind: ChatKind;
  modelConfigId?: string | null;
  /** The MCP servers the user chose for this chat, once they have. */
  mcpServerIds?: string[];
};

/** The server refused to give a chat's messages; 404 means it has no such chat. */
export class ChatLoadError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** Whether a chat failed to load because the server has no such chat. */
export function isChatGone(error: unknown): boolean {
  return error instanceof ChatLoadError && error.status === 404;
}

/**
 * Whether a failed request is made again: the query library's own three
 * retries, except for a chat the server does not have, which asking again
 * will not bring back.
 */
export function retryFailedQuery(failures: number, error: unknown): boolean {
  return !isChatGone(error) && failures < 3;
}

export function useChatMessages(chatId: string | null) {
  const [refreshing, setRefreshing] = useState(false);
  const refreshLock = useRef(false);
  const query = useQuery({
    queryKey: chatId ? queryKeys.chatMessages(chatId) : ["chat", "messages", "none"],
    enabled: !!chatId,
    queryFn: async (): Promise<ChatMessagesResponse> => {
      // Reading a chat is not a look: the chat screen reports its own.
      const res = await authFetch(
        `${getApiBase()}/api/chat/${chatId}/messages?openui=1&tracksSeen=1`,
      );
      if (!res.ok) {
        throw new ChatLoadError(
          i18n.t("common.mobile.errors.loadChat", { status: res.status }),
          res.status,
        );
      }
      return (await res.json()) as ChatMessagesResponse;
    },
  });
  const { refetch } = query;
  // Background hydration/recovery must not activate the native pull indicator.
  const refresh = useCallback(async () => {
    if (!chatId || refreshLock.current) return;
    refreshLock.current = true;
    setRefreshing(true);
    try {
      return await refetch();
    } finally {
      refreshLock.current = false;
      setRefreshing(false);
    }
  }, [chatId, refetch]);
  return { ...query, refreshing, refresh };
}
