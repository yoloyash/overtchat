import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  ChatGenerationCoordinator,
  type ChatGenerationState,
  type ChatReplyTransport,
} from "@overtchat/shared";
import type { UIMessage } from "ai";
import { authFetch } from "@/lib/api";
import { replyLifecycle } from "@/lib/chat/replyLifecycle";

/** A break shorter than this is not worth telling the person about. */
const RECONNECTING_NOTICE_MS = 2_000;

const busy = (status: string) =>
  status === "submitted" || status === "streaming";

/** Puts a reply's saved message in place of what was read of it. */
function takeSavedMessage(
  setMessages: (update: (current: UIMessage[]) => UIMessage[]) => void,
  state: ChatGenerationState,
) {
  const message = state.responseMessage;
  if (!message) return;
  setMessages((current) =>
    current.some((item) => item.id === message.id)
      ? current.map((item) => (item.id === message.id ? message : item))
      : [...current, message],
  );
}

/**
 * Ties the chat screen to the reply running on the server: joins one that is
 * already running when the chat opens or the app comes back, takes over the
 * saved message of one that ended out of sight, and gives the queue and the
 * Stop button their say over it. Reading the reply, and reading it again when
 * the connection breaks, is the transport's job.
 */
export function useChatGeneration({
  baseURL,
  chatId,
  transport,
  status,
  temporary = false,
  enabled,
  suspended = false,
  resumeOnMount,
  stopLocalStream,
  resumeStream,
  clearError,
  setMessages,
  onSettled,
}: {
  baseURL: string;
  chatId: string;
  transport: ChatReplyTransport;
  status: string;
  temporary?: boolean;
  enabled: boolean;
  /** Voice owns the chat for now: nothing is joined, stopped or applied. */
  suspended?: boolean;
  resumeOnMount: boolean;
  stopLocalStream: () => void | Promise<void>;
  resumeStream: (options?: { body?: object }) => Promise<void>;
  clearError: () => void;
  setMessages: (
    messages: UIMessage[] | ((current: UIMessage[]) => UIMessage[]),
  ) => void;
  onSettled: () => void;
}) {
  const latest = useRef({
    status,
    temporary,
    stopLocalStream,
    resumeStream,
    clearError,
    setMessages,
    onSettled,
  });
  const generation = useMemo(
    () => new ChatGenerationCoordinator("ready"),
    // A chat, or a server, gets a coordinator of its own.
    [baseURL, chatId],
  );
  /** How a reply ended, held until the chat has finished reading it. */
  const ended = useRef<ChatGenerationState | null>(null);

  useLayoutEffect(() => {
    latest.current = {
      status,
      temporary,
      stopLocalStream,
      resumeStream,
      clearError,
      setMessages,
      onSettled,
    };
    generation.observeStatus(status);
  });

  useEffect(() => {
    if (suspended) return;
    return generation.attach({
      temporary: () => latest.current.temporary,
      read: async (signal) => {
        const response = await authFetch(
          `${baseURL}/api/chat/${encodeURIComponent(chatId)}/stream/status`,
          { signal },
        );
        if (response.status === 404) return null;
        if (!response.ok) throw new Error("Could not inspect generation");
        return (await response.json()) as ChatGenerationState;
      },
      cancel: async (signal) => {
        const response = await authFetch(
          `${baseURL}/api/chat/${encodeURIComponent(chatId)}/stream/cancel`,
          { method: "POST", signal },
        );
        if (!response.ok) throw new Error("Could not cancel generation");
      },
      stopReader: () => latest.current.stopLocalStream(),
      apply: (state) => {
        takeSavedMessage(latest.current.setMessages, state);
        latest.current.clearError();
        latest.current.onSettled();
      },
    });
  }, [generation, baseURL, chatId, suspended]);

  // A reply that ended out of sight is taken from the server's record. The
  // chat may still be reading the last of the events it did receive, and
  // would write them over the saved message, so that is put in place once
  // the chat has finished. True when another reply is running by now.
  const settle = useCallback(() => {
    const state = ended.current;
    if (!state || busy(latest.current.status)) return false;
    ended.current = null;
    takeSavedMessage(latest.current.setMessages, state);
    latest.current.onSettled();
    return state.active;
  }, []);

  // Joins a reply that is running on the server without this screen reading
  // it. The server is asked first, apart from the chat: the chat is only told
  // to read once there is a reply to read, because being told so with none
  // would leave it idle in the middle of a message it is sending.
  const asking = useRef<AbortController | null>(null);
  const join = useCallback(
    (asked = false) => {
      // An error stays until the person asks; nothing else is in the way.
      const idle = () =>
        !transport.busy &&
        (asked ? !busy(latest.current.status) : latest.current.status === "ready");
      if (asking.current || !replyLifecycle.active() || !idle()) return;
      const attempt = new AbortController();
      asking.current = attempt;
      void transport
        .find(chatId, attempt.signal)
        .catch(() => null)
        .then((state) => {
          if (asking.current !== attempt) return;
          asking.current = null;
          if (!state || !idle()) return;
          if (state.active && state.streamId) {
            void latest.current
              .resumeStream({ body: { streamId: state.streamId } })
              .catch(() => undefined);
            return;
          }
          ended.current = state;
          settle();
        });
    },
    [chatId, transport, settle],
  );
  useEffect(
    () => () => {
      asking.current?.abort();
      asking.current = null;
    },
    [join, suspended],
  );

  useEffect(() => {
    if (suspended) return;
    const unsubscribe = transport.onSettled((state) => {
      ended.current = state;
      if (settle()) join();
    });
    return () => {
      unsubscribe();
      ended.current = null;
    };
  }, [transport, settle, join, suspended]);
  useEffect(() => {
    if (settle()) join();
  }, [status, settle, join]);

  // The chat was just opened, the app was away, or the reply was started
  // somewhere else.
  useEffect(() => {
    if (!enabled || suspended) return;
    const unsubscribe = replyLifecycle.subscribe(() => join());
    if (resumeOnMount) join();
    return unsubscribe;
  }, [enabled, suspended, resumeOnMount, join]);

  /** The person asked to look for the reply again, after an error. */
  const reconnect = useCallback(() => {
    latest.current.clearError();
    join(true);
  }, [join]);

  const connection = useSyncExternalStore(
    transport.subscribeConnection,
    transport.getConnection,
    transport.getConnection,
  );
  const waiting = connection === "reconnecting" && busy(status);
  const [noticeDue, setNoticeDue] = useState(false);
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => setNoticeDue(true), RECONNECTING_NOTICE_MS);
    return () => {
      clearTimeout(timer);
      setNoticeDue(false);
    };
  }, [waiting]);
  const reconnecting = waiting && noticeDue;

  return { generation, reconnecting, reconnect };
}
