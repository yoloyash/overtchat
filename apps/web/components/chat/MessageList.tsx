"use client";

import { ErrorNotice } from "@/components/ui/error-notice";
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useFormatLocale } from "@/components/I18nProvider";
import { useVirtualizer } from "@tanstack/react-virtual";
import type { ChatStatus, FileUIPart, UIMessage } from "ai";
import {
  codeExecutionFileIndex,
  collectOpenUIStates,
  replacedGmailEmailIds,
  type OpenUIAction,
} from "@overtchat/shared";
import {
  ChevronDown,
  LoaderCircle,
  RotateCcw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { chatErrorMessage } from "@/lib/chat/message";
import type { InferenceActivity } from "@/lib/chat/inference-activity";
import type { MessageTimes } from "@/lib/chat/message-times";
import {
  isManualCompactionMessage,
  isContextStatus,
  canContinueMessage,
  type ContextStatus,
} from "@overtchat/shared";
import {
  formatInteger,
  formatTps,
  readMessageStats,
  type StoredMessageStats,
} from "@/lib/chat/stats";
import { motionClasses } from "@/lib/motion";
import type { useSpeech } from "@/lib/useSpeech";
import { ChatFindBar } from "./ChatFindBar";
import { RoutingChip } from "./RoutingChip";
import { readMessageRouting } from "@/lib/chat/routing/message";
import { MessageBubble } from "./MessageBubble";
import { QuoteSelectionButton } from "./QuoteSelectionButton";
import { useChatFind } from "./useChatFind";

const CONTEXT_STATUS_KEYS = {
  compacting: "chat.messages.contextStatus.compacting",
  "manual-compacting": "chat.messages.contextStatus.manualCompacting",
  "manual-compacted": "chat.messages.contextStatus.manualCompacted",
  compacted: "chat.messages.contextStatus.compacted",
} as const;

export function MessageList({
  messages,
  streaming,
  status,
  inferenceActivity,
  contextStatus,
  error,
  reconnecting = false,
  configured,
  speech,
  showStats,
  storedStats,
  messageTimes,
  hasOlderMessages,
  loadingOlderMessages,
  olderMessagesFailed,
  onLoadOlderMessages,
  onLoadAllOlderMessages,
  onRegenerate,
  onContinue,
  onFork,
  onHandOff,
  onImageReference,
  onOpenUIAction,
  onQuote,
  onEdit,
  onReconnect,
  routingModelLabel,
}: {
  messages: UIMessage[];
  streaming: boolean;
  status: ChatStatus;
  inferenceActivity: InferenceActivity | null;
  contextStatus?: ContextStatus | null;
  error: Error | undefined;
  /** The reply is still running, and its connection is being restored. */
  reconnecting?: boolean;
  configured: boolean;
  speech: ReturnType<typeof useSpeech>;
  showStats: boolean;
  storedStats: StoredMessageStats;
  messageTimes: MessageTimes;
  hasOlderMessages: boolean;
  loadingOlderMessages: boolean;
  olderMessagesFailed: boolean;
  onLoadOlderMessages: () => void;
  onLoadAllOlderMessages: () => void;
  onRegenerate: (id: string) => void;
  onContinue?: (id: string) => void;
  /** Starts a chat from the conversation up to a reply. */
  onFork?: (id: string) => void;
  /** Starts an agent session from the conversation up to a reply. */
  onHandOff?: (id: string) => void;
  onImageReference?: (file: FileUIPart) => void;
  onOpenUIAction?: (action: OpenUIAction) => void;
  /** Stages selected transcript text as a quote for the next message. */
  onQuote?: (text: string) => void;
  onEdit: (id: string, text: string, files: FileUIPart[]) => void;
  onReconnect: () => void;
  /** Names the model Auto chose, when the picker knows it. */
  routingModelLabel?: (modelConfigId: string) => string | null;
}) {
  const { t } = useTranslation();
  const openuiStates = useMemo(() => collectOpenUIStates(messages), [messages]);
  const codeFiles = useMemo(() => codeExecutionFileIndex(messages), [messages]);
  const replacedEmails = useMemo(() => replacedGmailEmailIds(messages), [messages]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const initialScrollCompleteRef = useRef(false);
  const latestMessageIdRef = useRef(messages.at(-1)?.id);
  const [isAtBottom, setIsAtBottom] = useState(true);
  const [isAtTop, setIsAtTop] = useState(false);
  const errorOffset = messages.length;
  const count = error ? errorOffset + 1 : errorOffset;

  const getItemKey = useCallback(
    (index: number) => {
      if (index < messages.length) {
        return `message:${messages[index].id}`;
      }
      return "chat-error";
    },
    [messages],
  );

  // TanStack Virtual intentionally exposes imperative scroll/measure methods.
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count,
    getScrollElement: () => scrollRef.current,
    estimateSize: (index) => {
      if (error && index === errorOffset) return 64;
      return 220;
    },
    getItemKey,
    overscan: 5,
    gap: 24,
    paddingStart: 40,
    paddingEnd: 32,
    // TanStack recommends disabling its synchronous adapter updates on
    // React 19, which otherwise calls flushSync during a layout lifecycle.
    useFlushSync: false,
    anchorTo: "end",
    followOnAppend: true,
    scrollEndThreshold: 80,
    onChange(instance) {
      const atBottom = instance.isAtEnd(80);
      setIsAtBottom((current) => (current === atBottom ? current : atBottom));
      const atTop = (instance.scrollOffset ?? 0) <= 80;
      setIsAtTop((current) => (current === atTop ? current : atTop));
      if (
        initialScrollCompleteRef.current &&
        hasOlderMessages &&
        atTop
      ) {
        onLoadOlderMessages();
      }
    },
  });

  // The newest reply keeps its actions on screen; a compaction marker after it
  // renders no bubble, so it does not count as newer.
  let lastBubbleIndex = messages.length - 1;
  while (
    lastBubbleIndex >= 0 &&
    isManualCompactionMessage(messages[lastBubbleIndex])
  ) {
    lastBubbleIndex -= 1;
  }
  const liveMessage = streaming ? messages.at(-1) : undefined;
  const find = useChatFind({
    messages,
    liveMessageId:
      liveMessage?.role === "assistant" ? liveMessage.id : undefined,
    historyComplete: !hasOlderMessages,
    scrollRef,
    // Positions the list directly rather than through scrollToIndex, whose
    // own correction loop would keep moving the list after the reader scrolls.
    jumpToIndex: (index) => {
      const offset = virtualizer.getOffsetForIndex(index, "center")?.[0];
      if (offset !== undefined && scrollRef.current) {
        scrollRef.current.scrollTop = offset;
      }
    },
    // Find covers the whole chat, so fetch the history that is not loaded yet.
    onOpen: hasOlderMessages ? onLoadAllOlderMessages : undefined,
  });

  useLayoutEffect(() => {
    const frame = requestAnimationFrame(() => {
      virtualizer.scrollToEnd();
      initialScrollCompleteRef.current = true;
    });
    return () => cancelAnimationFrame(frame);
    // Initial positioning only. Subsequent appends are handled by
    // followOnAppend and dynamic measurement anchoring.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const latestMessage = messages.at(-1);
  const latestMessageId = latestMessage?.id;
  const latestMessageRole = latestMessage?.role;
  useLayoutEffect(() => {
    const previousLatestMessageId = latestMessageIdRef.current;
    latestMessageIdRef.current = latestMessageId;
    if (
      !initialScrollCompleteRef.current ||
      !latestMessageId ||
      latestMessageRole !== "user" ||
      latestMessageId === previousLatestMessageId
    ) {
      return;
    }

    // A send is an explicit request to return to the active turn, even if the
    // reader had scrolled up. Assistant appends and streaming growth still use
    // followOnAppend, which only follows while the reader remains at the end.
    virtualizer.scrollToEnd();
  }, [latestMessageId, latestMessageRole, virtualizer]);

  return (
    <div className="relative min-h-0 flex-1 overflow-hidden">
      <div
        ref={scrollRef}
        data-chat-transcript-scroll=""
        className="h-full overflow-y-auto overscroll-contain"
      >
        <div
          className="relative mx-auto w-full max-w-3xl"
          style={{ height: virtualizer.getTotalSize() }}
        >
          {virtualizer.getVirtualItems().map((item) => {
            let content;
            const message = messages[item.index];
            if (message) {
              const isLast = item.index === messages.length - 1;
              const routing = readMessageRouting(message);
              const savedContextStatus = (
                message.metadata as Record<string, unknown> | undefined
              )?.contextStatus;
              const visibleContextStatus =
                isLast && streaming && contextStatus
                  ? contextStatus
                  : isContextStatus(savedContextStatus) &&
                      savedContextStatus !== "compacting" &&
                      savedContextStatus !== "manual-compacting"
                    ? savedContextStatus
                    : null;
              const contextIndicator = visibleContextStatus && (
                <p
                  className="my-2 flex items-center gap-2 text-xs text-muted-foreground"
                  role="status"
                >
                  {(visibleContextStatus === "compacting" ||
                    visibleContextStatus === "manual-compacting") && (
                    <LoaderCircle className="size-3.5 animate-spin" />
                  )}
                  {t(CONTEXT_STATUS_KEYS[visibleContextStatus])}
                </p>
              );
              content = (
                <>
                  {message.role === "assistant" && routing ? (
                    <RoutingChip
                      decision={routing}
                      modelLabel={routingModelLabel?.(routing.modelConfigId) ?? null}
                    />
                  ) : null}
                  {message.role === "assistant" && contextIndicator}
                  {!isManualCompactionMessage(message) && (
                    <MessageBubble
                      message={message}
                      streaming={streaming && isLast}
                      canAct={!streaming && configured}
                      pinActions={item.index === lastBubbleIndex}
                      sentAt={messageTimes[message.id] ?? null}
                      onRegenerate={onRegenerate}
                      onContinue={isLast && canContinueMessage(message) ? onContinue : undefined}
                      onFork={onFork}
                      onHandOff={onHandOff}
                      onImageReference={onImageReference}
                      onOpenUIAction={onOpenUIAction}
                      openuiStates={openuiStates}
                      codeFiles={codeFiles}
                      replacedEmails={replacedEmails}
                      onEdit={onEdit}
                      speech={speech}
                      showStats={showStats}
                      stats={
                        readMessageStats(message) ??
                        storedStats[message.id] ??
                        null
                      }
                    />
                  )}
                  {message.role !== "assistant" && contextIndicator}
                  {isLast && !error && reconnecting && <ReconnectingIndicator />}
                  {isLast &&
                    !error &&
                    !reconnecting &&
                    streaming &&
                    inferenceActivity && (
                      <InferenceActivityIndicator activity={inferenceActivity} />
                    )}
                  {isLast &&
                    !error &&
                    !reconnecting &&
                    !inferenceActivity &&
                    !contextStatus &&
                    status === "submitted" &&
                    message.role === "user" && <PendingIndicator />}
                </>
              );
            } else if (error && item.index === errorOffset) {
              content = (
                <ChatErrorBubble error={error} onReconnect={onReconnect} />
              );
            }

            return (
              <div
                key={item.key}
                ref={virtualizer.measureElement}
                data-index={item.index}
                data-transcript-item=""
                data-message-id={message?.id}
                className="absolute top-0 left-0 w-full px-4"
                style={{ transform: `translateY(${item.start}px)` }}
              >
                {content}
              </div>
            );
          })}
        </div>
      </div>

      {onQuote && (
        <QuoteSelectionButton scrollRef={scrollRef} onQuote={onQuote} />
      )}

      {find.open && (
        <ChatFindBar
          inputRef={find.inputRef}
          query={find.query}
          total={find.total}
          activeIndex={find.activeIndex}
          pending={find.pending}
          counting={hasOlderMessages && !olderMessagesFailed}
          notice={
            hasOlderMessages && olderMessagesFailed
              ? {
                  title: t("chat.find.incompleteHistoryTitle"),
                  onRetry: onLoadAllOlderMessages,
                }
              : undefined
          }
          onQueryChange={find.setQuery}
          onNext={find.next}
          onPrevious={find.previous}
          onClose={find.close}
        />
      )}

      {(loadingOlderMessages || (hasOlderMessages && isAtTop)) && (
        <div className="pointer-events-none absolute inset-x-0 top-2 z-10 flex justify-center">
          {loadingOlderMessages ? (
            <span
              className="flex items-center gap-2 rounded-full border bg-background/95 px-3 py-1.5 text-xs text-muted-foreground shadow-sm backdrop-blur"
              role="status"
            >
              <LoaderCircle className="size-3.5 animate-spin" />
              {t("chat.messages.loadingEarlier")}
            </span>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="pointer-events-auto rounded-full bg-background/95 shadow-sm backdrop-blur"
              onClick={onLoadOlderMessages}
            >
              {t("chat.messages.loadEarlier")}
            </Button>
          )}
        </div>
      )}

      {!isAtBottom && (
        <div className="pointer-events-none absolute inset-x-0 bottom-3 z-10 flex justify-center">
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            className="pointer-events-auto rounded-full bg-background/95 shadow-md backdrop-blur"
            onClick={() => virtualizer.scrollToEnd({ behavior: "smooth" })}
            aria-label={t("chat.messages.scrollToBottom")}
          >
            <ChevronDown />
          </Button>
        </div>
      )}
    </div>
  );
}

function InferenceActivityIndicator({
  activity,
}: {
  activity: InferenceActivity;
}) {
  const { t } = useTranslation();
  const locale = useFormatLocale();
  const details: string[] = [];
  let label: string;

  if (activity.phase === "prompt") {
    const cachedTokens = activity.cachedTokens ?? 0;
    label =
      activity.progress === undefined
        ? t("chat.inference.processingPrompt")
        : t("chat.inference.processingPromptPercent", {
            percent: Math.round(activity.progress * 100),
          });
    if (activity.totalTokens !== undefined) {
      details.push(
        cachedTokens > 0
          ? t("chat.inference.tokensProgressNew", {
              completed: formatInteger(activity.completedTokens, locale),
              total: formatInteger(activity.totalTokens, locale),
            })
          : t("chat.inference.tokensProgress", {
              completed: formatInteger(activity.completedTokens, locale),
              total: formatInteger(activity.totalTokens, locale),
            }),
      );
    }
    if (cachedTokens > 0) {
      details.push(
        t("chat.inference.cachedTokens", {
          count: formatInteger(cachedTokens, locale),
        }),
      );
    }
  } else {
    label = t("chat.inference.generating");
    details.push(
      t("chat.inference.generatedTokens", {
        count: formatInteger(activity.completedTokens, locale),
      }),
    );
  }

  if (activity.tokensPerSecond !== undefined) {
    details.push(formatTps(activity.tokensPerSecond, t));
  }

  const description = [label, ...details].join(" · ");
  return (
    <div
      className="flex flex-wrap items-center gap-x-2 gap-y-1 py-2 text-xs text-muted-foreground"
      role="status"
      aria-label={description}
      aria-live="polite"
    >
      <PendingDots />
      <span className="font-medium text-foreground/80">{label}</span>
      {details.length > 0 && (
        <span className="tabular-nums">{details.join(" · ")}</span>
      )}
    </div>
  );
}

function ReconnectingIndicator() {
  const { t } = useTranslation();
  return (
    <p
      className="my-2 flex items-center gap-2 text-xs text-muted-foreground"
      role="status"
    >
      <LoaderCircle className="size-3.5 animate-spin" />
      {t("chat.messages.reconnecting")}
    </p>
  );
}

function PendingIndicator() {
  const { t } = useTranslation();
  return (
    <div
      className="flex items-center gap-1.5 py-2"
      role="status"
      aria-label={t("chat.messages.assistantResponding")}
    >
      <PendingDots />
    </div>
  );
}

function PendingDots() {
  return (
    <span className="flex items-center gap-1.5" aria-hidden="true">
      <span className={`size-1.5 rounded-full bg-muted-foreground/70 [animation-delay:-0.3s] ${motionClasses.pendingDot}`} />
      <span className={`size-1.5 rounded-full bg-muted-foreground/70 [animation-delay:-0.15s] ${motionClasses.pendingDot}`} />
      <span className={`size-1.5 rounded-full bg-muted-foreground/70 ${motionClasses.pendingDot}`} />
    </span>
  );
}

function ChatErrorBubble({
  error,
  onReconnect,
}: {
  error: Error;
  onReconnect: () => void;
}) {
  const { t } = useTranslation();
  return (
    <ErrorNotice message={chatErrorMessage(error, t)} actions={
      <Button variant="outline" size="sm" onClick={onReconnect}>
        <RotateCcw /> {t("chat.messages.reconnect")}
      </Button>
    } />
  );
}
