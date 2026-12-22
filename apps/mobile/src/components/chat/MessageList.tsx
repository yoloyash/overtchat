import {
  codeExecutionFileIndex,
  replacedGmailEmailIds,
  collectOpenUIStates,
  isOpenUIToolPart,
  openUIStateKey,
  type OpenUIAction,
} from "@overtchat/shared";
import { ErrorNotice } from "@/components/ErrorNotice";
import { Ionicons } from "@expo/vector-icons";
import { FlashList, type FlashListRef } from "@shopify/flash-list";
import type { ChatStatus, FileUIPart, UIMessage } from "ai";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ActivityIndicator,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { createEndFollower } from "@/lib/chat/endFollower";
import { sameMap, sameSet, useStable } from "@/lib/equal";
import { readingColumn } from "@/lib/layout";
import { useTheme } from "@/lib/theme";
import { ResponsePending } from "./ChainOfThought";
import { MessageBubble, type MessageSpeech } from "./MessageBubble";
import { ResponseStatusContext, useResponseStartedAt } from "./ResponseTimer";
import {
  contextStatusLabel,
  isManualCompactionMessage,
  isContextStatus,
  canContinueMessage,
  type ContextStatus,
} from "@overtchat/shared";

// Following the end is this component's job (see endFollower), so the list's
// own near-the-end scrolling stays off.
const CHAT_MAINTAIN_VISIBLE_POSITION = {
  startRenderingFromBottom: true,
} as const;

// Each live OpenUI card is a WebView. Older cards show text until opened.
const LIVE_OPENUI_CARDS = 2;

function recentOpenUICards(messages: UIMessage[]): Set<string> {
  const keys = new Set<string>();
  for (let i = messages.length - 1; i >= 0 && keys.size < LIVE_OPENUI_CARDS; i--) {
    const message = messages[i];
    for (let j = message.parts.length - 1; j >= 0 && keys.size < LIVE_OPENUI_CARDS; j--) {
      const part = message.parts[j];
      if (isOpenUIToolPart(part)) keys.add(openUIStateKey(message.id, part.toolCallId));
    }
  }
  return keys;
}

/** Form states are small nested values, compared as written. */
function sameSerialized(a: ReadonlyMap<string, unknown>, b: ReadonlyMap<string, unknown>) {
  return a.size === b.size && JSON.stringify([...a]) === JSON.stringify([...b]);
}

export function MessageList({
  messages,
  messageTimes,
  streaming,
  status,
  contextStatus,
  error,
  reconnecting = false,
  editingId,
  speech,
  refreshing,
  onRefresh,
  onReconnect,
  onStartEdit,
  onCancelEdit,
  onSaveEdit,
  onRegenerate,
  onContinue,
  onFork,
  onHandOff,
  onImageReference,
  onOpenUIAction,
  localAnchorRequestKey,
  readOnly = false,
}: {
  messages: UIMessage[];
  messageTimes?: Readonly<Record<string, number>>;
  streaming: boolean;
  status: ChatStatus;
  contextStatus?: ContextStatus | null;
  error: Error | undefined;
  /** The reply is still running, and its connection is being restored. */
  reconnecting?: boolean;
  editingId: string | null;
  speech: MessageSpeech;
  refreshing?: boolean;
  onRefresh?: () => void;
  onReconnect?: () => void;
  onStartEdit: (id: string) => void;
  onCancelEdit: () => void;
  onSaveEdit: (id: string, text: string, files: FileUIPart[]) => void;
  onRegenerate: (id: string) => void;
  onContinue?: (id: string) => void;
  /** Starts a chat from the conversation up to a reply. */
  onFork?: (id: string) => void;
  /** Hands the conversation up to this reply to a new agent session. */
  onHandOff?: (id: string) => void;
  onImageReference?: (file: FileUIPart) => void;
  onOpenUIAction?: (action: OpenUIAction) => void;
  localAnchorRequestKey: number;
  readOnly?: boolean;
}) {
  // Every streamed update is a new list of messages, so these are rebuilt each
  // time. Holding on to the earlier one while its content is unchanged keeps
  // the messages that receive them from rendering again.
  const openuiStates = useStable(
    useMemo(() => collectOpenUIStates(messages), [messages]),
    sameSerialized,
  );
  const codeFiles = useStable(useMemo(() => codeExecutionFileIndex(messages), [messages]), sameMap);
  const replacedEmails = useStable(
    useMemo(() => replacedGmailEmailIds(messages), [messages]),
    sameSet,
  );
  const liveOpenUI = useStable(useMemo(() => recentOpenUICards(messages), [messages]), sameSet);
  const { colors, fonts } = useTheme();
  const { t, i18n } = useTranslation();
  const latestMessage = messages.at(-1);
  const latestMessageId = latestMessage?.id;
  const latestMessageRole = latestMessage?.role;
  const listRef = useRef<FlashListRef<UIMessage>>(null);
  const [following, setFollowing] = useState(true);
  const [follower] = useState(createEndFollower);
  const replyInFlight = status === "submitted" || status === "streaming";
  const lastIsUser = latestMessageRole === "user";
  const liveContextStatus = streaming && !error && !reconnecting ? contextStatus : null;
  const startedAt = useResponseStartedAt(replyInFlight || reconnecting);
  const showResponseStatus = !error && !reconnecting && !contextStatus;
  const responseStatus = useMemo(
    () => ({ startedAt, visible: showResponseStatus }),
    [startedAt, showResponseStatus],
  );
  const listExtraData = useMemo(
    () => ({
      liveContextStatus,
      editingId,
      forkable: onFork !== undefined,
      canHandOff: onHandOff !== undefined,
      language: i18n.language,
      messageTimes,
      readOnly,
      replacedEmails,
      speechActiveId: speech.activeId,
      speechStatus: speech.status,
      streaming,
    }),
    [
      liveContextStatus,
      editingId,
      onFork,
      onHandOff,
      i18n.language,
      messageTimes,
      readOnly,
      replacedEmails,
      speech.activeId,
      speech.status,
      streaming,
    ],
  );

  const handleScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
    follower.scrolled({
      content: contentSize.height,
      viewport: layoutMeasurement.height,
      offset: contentOffset.y,
    });
  };

  useEffect(
    () =>
      follower.attach({
        // FlashList lays out the rows at the end before it goes there. The
        // scroll view's own call does not, and shows an empty list for a
        // moment after a long jump.
        scrollToEnd: (animated) => {
          void listRef.current?.scrollToEnd({ animated });
        },
        onChange: setFollowing,
      }),
    [follower],
  );

  // A send returns the list to its end, and so does opening the chat.
  useEffect(() => {
    follower.follow();
  }, [follower, localAnchorRequestKey]);

  useEffect(() => {
    follower.chatChanged(replyInFlight);
  }, [follower, messages, replyInFlight]);

  const footer = (
    <View style={readingColumn}>
      {!error && reconnecting && (
        <View style={styles.contextStatus}>
          <ActivityIndicator size="small" color={colors.mutedForeground} />
          <Text
            accessibilityLiveRegion="polite"
            style={[
              styles.reconnecting,
              { color: colors.mutedForeground, fontFamily: fonts.sansRegular },
            ]}
          >
            {t("chat.messages.reconnecting")}
          </Text>
        </View>
      )}
      {showResponseStatus && replyInFlight && lastIsUser && (
        <ResponsePending />
      )}
      {error && <ErrorNotice message={error} fallback={t("chat.errors.responseFailed")} action={onReconnect ? { label: t("chat.messages.reconnect"), onPress: onReconnect } : undefined} />}

    </View>
  );

  const content = (
    <View
      style={styles.root}
      onLayout={(event) => follower.viewportResized(event.nativeEvent.layout.height)}
      onTouchStart={follower.touched}
    >
      <FlashList
        ref={listRef}
        data={messages}
        extraData={listExtraData}
        keyExtractor={(message) => message.id}
        style={styles.scroll}
        contentContainerStyle={styles.content}
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
        maintainVisibleContentPosition={CHAT_MAINTAIN_VISIBLE_POSITION}
        onScroll={handleScroll}
        scrollEventThrottle={16}
        onScrollBeginDrag={follower.dragBegan}
        onScrollEndDrag={follower.dragEnded}
        onMomentumScrollBegin={follower.coastBegan}
        onMomentumScrollEnd={follower.coastEnded}
        onScrollToTop={follower.wentToTop}
        onContentSizeChange={(_width, height) => follower.contentResized(height)}
        refreshControl={
          onRefresh ? (
            <RefreshControl
              refreshing={!!refreshing}
              onRefresh={onRefresh}
              tintColor={colors.mutedForeground}
            />
          ) : undefined
        }
        renderItem={({ item: message }) => {
          const savedContextStatus = (
            message.metadata as Record<string, unknown> | undefined
          )?.contextStatus;
          const visibleContextStatus =
            message.id === latestMessageId && liveContextStatus
              ? liveContextStatus
              : isContextStatus(savedContextStatus) &&
                  savedContextStatus !== "compacting" &&
                  savedContextStatus !== "manual-compacting"
                ? savedContextStatus
                : null;
          const contextIndicator = visibleContextStatus && (
            <View style={styles.contextStatus}>
              {(visibleContextStatus === "compacting" ||
                visibleContextStatus === "manual-compacting") && (
                <ActivityIndicator
                  size="small"
                  color={colors.mutedForeground}
                />
              )}
              <Text
                accessibilityLiveRegion="polite"
                style={{
                  color: colors.mutedForeground,
                  fontFamily: fonts.sansRegular,
                  fontSize: 12,
                }}
              >
                {contextStatusLabel(visibleContextStatus, t)}
              </Text>
            </View>
          );
          return (
            <View style={styles.messageRow}>
              {message.role === "assistant" && contextIndicator}
              {!isManualCompactionMessage(message) && (
                <MessageBubble
                  message={message}
                  sentAt={messageTimes?.[message.id] ?? null}
                  streaming={streaming && message.id === latestMessageId}
                  editing={editingId === message.id}
                  speech={speech}
                  onStartEdit={onStartEdit}
                  onCancelEdit={onCancelEdit}
                  onSaveEdit={onSaveEdit}
                  onRegenerate={onRegenerate}
                  onContinue={
                    message.id === latestMessageId && !streaming && canContinueMessage(message)
                      ? onContinue
                      : undefined
                  }
                  onFork={onFork}
                  onHandOff={onHandOff}
                  onImageReference={onImageReference}
                  onOpenUIAction={onOpenUIAction}
                  openuiStates={openuiStates}
                  codeFiles={codeFiles}
                  replacedEmails={replacedEmails}
                  liveOpenUI={liveOpenUI}
                  readOnly={readOnly}
                />
              )}
              {message.role !== "assistant" && contextIndicator}
            </View>
          );
        }}
        ListFooterComponent={footer}
      />

      {!following && (
        <View style={styles.scrollToBottomContainer} pointerEvents="box-none">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("chat.messages.scrollToBottom")}
            hitSlop={8}
            onPress={() => follower.follow(true)}
            style={({ pressed }) => [
              styles.scrollToBottomButton,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
                opacity: pressed ? 0.75 : 1,
              },
            ]}
          >
            <Ionicons name="chevron-down" size={22} color={colors.foreground} />
          </Pressable>
        </View>
      )}
    </View>
  );
  return <ResponseStatusContext.Provider value={responseStatus}>{content}</ResponseStatusContext.Provider>;
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: { flex: 1 },
  content: { paddingHorizontal: 16, paddingVertical: 16 },
  messageRow: { ...readingColumn, marginBottom: 16 },
  contextStatus: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginVertical: 8,
  },
  reconnecting: { fontSize: 12 },
  scrollToBottomContainer: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 12,
    alignItems: "center",
  },
  scrollToBottomButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 4,
    elevation: 4,
  },
});
