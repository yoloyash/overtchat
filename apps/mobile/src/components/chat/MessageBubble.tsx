import { useChatPreferences } from "@/lib/chatPreferences";
import { readMessageStats } from "@overtchat/shared/message-stats";
import {
  codeExecutionFileIndex,
  openUIStateKey,
  type CodeExecutionFile,
  type OpenUIAction,
  type OpenUIFormState,
} from "@overtchat/shared";
import type { FileUIPart, UIMessage } from "ai";
import {
  groupMessageParts,
  isToolSettled,
  questionImagesAllowed,
  questionStreamId,
  splitQuotedMessage,
} from "@overtchat/shared";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { useFormatLocale } from "@/components/I18nProvider";
import { useMeasuredPopoverAnchor } from "@/components/ui/useMeasuredPopoverAnchor";
import { buildSourceLookup } from "@/lib/chat/citations";
import { textOf } from "@/lib/chat/text";
import { formatMessageTime } from "@/lib/messageTime";
import { useTheme } from "@/lib/theme";
import type { useSpeech } from "@/lib/useSpeech";
import { useStableEvent } from "@/lib/useStableEvent";
import { AttachmentChip } from "./AttachmentChip";
import { type ActivityPart, ChainOfThought } from "./ChainOfThought";
import { DocumentCard } from "./DocumentCard";
import { EditBubble } from "./EditBubble";
import { MarkdownBody } from "./MarkdownBody";
import { GeneratedImageCard } from "./GeneratedImageCard";
import { GmailEmailCard } from "./GmailEmailCard";
import { MemoryArtifact } from "./MemoryArtifact";
import { OpenUICard } from "./OpenUICard";
import { QuestionCard } from "./QuestionCard";
import { MessageActions } from "./MessageActions";
import { type MessageAction, MessageMenu } from "./MessageMenu";
import { Sources } from "./Sources";
import { UserQuote } from "./UserQuote";

/** What a message needs of speech: which message is playing, and how to play one. */
export type MessageSpeech = Pick<ReturnType<typeof useSpeech>, "activeId" | "status" | "play">;

function MessageBubbleView({
  message,
  sentAt = null,
  streaming,
  editing,
  speech,
  onStartEdit,
  onCancelEdit,
  onSaveEdit,
  onRegenerate,
  onContinue,
  onFork,
  onHandOff,
  onImageReference,
  onOpenUIAction,
  openuiStates,
  liveOpenUI,
  codeFiles,
  replacedEmails,
  readOnly = false,
}: {
  message: UIMessage;
  /** When the message was saved, in epoch ms; null until the server reports it. */
  sentAt?: number | null;
  streaming: boolean;
  editing: boolean;
  speech: MessageSpeech;
  onStartEdit: (id: string) => void;
  onCancelEdit: () => void;
  onSaveEdit: (id: string, text: string, files: FileUIPart[]) => void;
  onRegenerate: (id: string) => void;
  onContinue?: (id: string) => void;
  /** Starts a chat from the conversation up to this reply. */
  onFork?: (id: string) => void;
  /** Hands the conversation up to this reply to a new agent session. */
  onHandOff?: (id: string) => void;
  onImageReference?: (file: FileUIPart) => void;
  onOpenUIAction?: (action: OpenUIAction) => void;
  openuiStates?: Map<string, OpenUIFormState>;
  liveOpenUI?: ReadonlySet<string>;
  /** Files the conversation's runs returned, which replies link by name. */
  codeFiles?: ReadonlyMap<string, CodeExecutionFile>;
  /** Emails a model wrote that a later version in the conversation replaced. */
  replacedEmails?: ReadonlySet<string>;
  readOnly?: boolean;
}) {
  const { colors, radii, fonts } = useTheme();
  const { t } = useTranslation();
  const locale = useFormatLocale();
  const preferences = useChatPreferences();
  const stats = preferences.messageStats ? readMessageStats(message) : null;
  const sentTime =
    preferences.messageStats && sentAt !== null
      ? formatMessageTime(sentAt, locale)
      : undefined;
  const [copied, setCopied] = useState(false);
  // Taken apart here: the React Compiler treats an object that carries a ref as
  // a ref itself, and reading one while rendering leaves the component unoptimized.
  const {
    anchorRef,
    anchorRect,
    visible: menuVisible,
    open: showMenu,
    close: closeMenu,
  } = useMeasuredPopoverAnchor();
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sourceLookup = useMemo(() => buildSourceLookup(message), [message]);
  const ownFiles = useMemo(
    () => (codeFiles ? undefined : codeExecutionFileIndex([message])),
    [codeFiles, message],
  );

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const text = textOf(message);

  function copyText(t: string) {
    Clipboard.setStringAsync(t).catch(() => {});
    setCopied(true);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setCopied(false), 1200);
  }

  if (message.role === "user") {
    const fileParts = message.parts.filter(
      (p): p is FileUIPart => p.type === "file",
    );
    if (!text && fileParts.length === 0 && !editing) return null;
    const { quotes, body } = splitQuotedMessage(text);

    const actions: MessageAction[] = streaming
      ? []
      : text
        ? readOnly
          ? ["copy"]
          : ["copy", "edit"]
        : readOnly
          ? []
          : ["edit"];

    function onMenuSelect(action: MessageAction) {
      if (action === "copy") copyText(text);
      else if (action === "edit") onStartEdit(message.id);
    }

    function openUserMenu() {
      if (actions.length === 0) return;
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
      showMenu();
    }

    return (
      <View ref={anchorRef} collapsable={false} style={styles.userRow}>
        {fileParts.length > 0 && !editing ? (
          <View style={styles.attachmentsRow}>
            {fileParts.map((part, i) => (
              <AttachmentChip
                key={`${part.url}-${i}`}
                attachment={part}
                onLongPress={openUserMenu}
              />
            ))}
          </View>
        ) : null}
        <View>
          {editing ? (
            <EditBubble
              initialText={text}
              initialFiles={fileParts}
              onCancel={onCancelEdit}
              onSave={(next, files) => onSaveEdit(message.id, next, files)}
            />
          ) : text ? (
            <Pressable
              onLongPress={openUserMenu}
              delayLongPress={300}
              style={({ pressed }) => [
                styles.userBubble,
                {
                  backgroundColor: colors.secondary,
                  borderRadius: radii.xxl,
                  opacity: pressed ? 0.9 : 1,
                },
              ]}
            >
              {quotes.map((quote, i) => (
                <UserQuote key={i} text={quote} />
              ))}
              {body ? (
                <Text
                  style={[
                    styles.userText,
                    {
                      color: colors.secondaryForeground,
                      fontFamily: fonts.sansRegular,
                    },
                  ]}
                  selectable
                >
                  {body}
                </Text>
              ) : null}
            </Pressable>
          ) : null}
        </View>
        <MessageMenu
          from={anchorRect}
          visible={menuVisible}
          actions={actions}
          placement="top"
          onSelect={onMenuSelect}
          onClose={closeMenu}
        />
      </View>
    );
  }

  const hasAnyText = text.trim().length > 0;
  const showActions = !streaming && hasAnyText;
  const assistantActions: MessageAction[] =
    !streaming && hasAnyText
      ? readOnly
        ? ["copy"]
        : [
            "copy",
            "regenerate",
            ...(onContinue ? ["continue" as const] : []),
            ...(onFork ? ["fork" as const] : []),
            ...(onHandOff ? ["handOff" as const] : []),
          ]
      : [];
  function onAssistantMenuSelect(action: MessageAction) {
    if (action === "copy") copyText(text);
    else if (action === "regenerate") onRegenerate(message.id);
    else if (action === "continue") onContinue?.(message.id);
    else if (action === "fork") onFork?.(message.id);
    else if (action === "handOff") onHandOff?.(message.id);
  }

  function openAssistantMenu() {
    if (assistantActions.length === 0) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    showMenu();
  }

  return (
    <View ref={anchorRef} collapsable={false} style={styles.assistantRow}>
      <View style={styles.assistantInner}>
        {groupMessageParts(message.parts).map((seg, i, segs) => {
          const isLast = i === segs.length - 1;
          if (seg.kind === "text") {
            return (
              <ReplyText key={`t-${seg.index}`} onLongPress={openAssistantMenu}>
                <MarkdownBody
                  text={(seg.part as { text: string }).text}
                  sourceLookup={sourceLookup}
                  codeFiles={codeFiles ?? ownFiles}
                  streaming={streaming && isLast}
                />
              </ReplyText>
            );
          }
          if (seg.kind === "image") {
            return (
              <GeneratedImageCard
                key={`i-${seg.index}`}
                part={seg.part}
                streaming={streaming}
                onReference={readOnly ? undefined : onImageReference}
              />
            );
          }
          if (seg.kind === "openui") {
            return (
              <OpenUICard
                messageId={message.id}
                initialState={openuiStates?.get(openUIStateKey(message.id, seg.part.toolCallId))}
                onAction={readOnly ? undefined : onOpenUIAction}
                key={seg.part.toolCallId}
                part={seg.part}
                streaming={streaming}
                deferred={
                  liveOpenUI !== undefined &&
                  !liveOpenUI.has(openUIStateKey(message.id, seg.part.toolCallId))
                }
              />
            );
          }
          if (seg.kind === "question") {
            return (
              <QuestionCard
                key={seg.part.toolCallId}
                part={seg.part}
                streamId={
                  streaming && !readOnly ? questionStreamId(message) : undefined
                }
                imagesAllowed={questionImagesAllowed(message)}
              />
            );
          }
          if (seg.kind === "memory") {
            return (
              <MemoryArtifact key={`m-${seg.startIndex}`} parts={seg.parts} />
            );
          }
          if (seg.kind === "document") {
            return (
              <DocumentCard
                key={seg.part.toolCallId}
                part={seg.part}
                streaming={streaming}
              />
            );
          }
          if (seg.kind === "gmail-email") {
            return (
              <GmailEmailCard
                key={seg.part.toolCallId}
                part={seg.part}
                replaced={replacedEmails}
                canSend={!readOnly && !streaming}
              />
            );
          }
          const trailing = seg.parts[seg.parts.length - 1];
          const trailingDone =
            trailing.type === "reasoning"
              ? (trailing as { state?: string }).state === "done"
              : isToolSettled(trailing as Parameters<typeof isToolSettled>[0]);
          const active = streaming && isLast && !trailingDone;
          return (
            <ChainOfThought
              key={`a-${seg.startIndex}`}
              parts={seg.parts as ActivityPart[]}
              active={active}
            />
          );
        })}
        {!streaming ? <Sources message={message} /> : null}
        {!streaming && (stats || sentTime) && (
          <Text
            style={{
              color: colors.mutedForeground,
              fontFamily: fonts.sansRegular,
              fontSize: 12,
            }}
          >
            {[
              sentTime,
              stats?.totalTokens !== undefined
                ? t("chat.usage.tokensCount", { count: stats.totalTokens.toLocaleString(locale) })
                : undefined,
              stats?.responseTokens !== undefined
                ? t("chat.mobile.stats.outputTokens", { count: stats.responseTokens.toLocaleString(locale) })
                : undefined,
              stats?.tps !== undefined
                ? t("chat.stats.tpsValue", { value: stats.tps.toFixed(1) })
                : undefined,
              stats?.ttftMs !== undefined
                ? t("chat.mobile.stats.ttft", { seconds: (stats.ttftMs / 1000).toFixed(2) })
                : undefined,
            ]
              .filter(Boolean)
              .join(" · ")}
          </Text>
        )}
        {streaming && !hasAnyText ? (
          // eslint-disable-next-line i18next/no-literal-string -- Streaming cursor glyph
          <Text style={{ color: colors.mutedForeground }}>▍</Text>
        ) : null}
        {showActions ? (
          <MessageActions
            copied={copied}
            onCopy={() => copyText(text)}
            onRegenerate={readOnly ? undefined : () => onRegenerate(message.id)}
            onContinue={
              readOnly || !onContinue ? undefined : () => onContinue(message.id)
            }
            onFork={readOnly || !onFork ? undefined : () => onFork(message.id)}
            onHandOff={
              readOnly || !onHandOff ? undefined : () => onHandOff(message.id)
            }
            onSpeak={
              text ? () => void speech.play(message.id, text) : undefined
            }
            speechStatus={
              speech.activeId === message.id ? speech.status : "idle"
            }
          />
        ) : null}
      </View>
      <MessageMenu
        from={anchorRect}
        visible={menuVisible}
        actions={assistantActions}
        placement="bottom"
        onSelect={onAssistantMenuSelect}
        onClose={closeMenu}
      />
    </View>
  );
}

/**
 * A reply's text, which opens the message menu on a long press. The press is
 * a gesture and not a `Pressable`: on Android a `Pressable` takes the touch,
 * and its view then keeps every later move from the tables and code blocks
 * inside it, so they could not be panned sideways.
 */
function ReplyText({
  onLongPress,
  children,
}: {
  onLongPress: () => void;
  children: React.ReactNode;
}) {
  const open = useStableEvent(onLongPress);
  const longPress = useMemo(
    () => Gesture.LongPress().minDuration(300).runOnJS(true).onStart(open),
    [open],
  );
  return (
    <GestureDetector gesture={longPress}>
      <View collapsable={false}>{children}</View>
    </GestureDetector>
  );
}

/** A message that did not change is not drawn again while another one is written. */
export const MessageBubble = memo(MessageBubbleView);

const styles = StyleSheet.create({
  userRow: { alignItems: "flex-end", gap: 6 },
  assistantRow: { alignItems: "stretch" },
  assistantInner: { gap: 4 },
  attachmentsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "flex-end",
    gap: 6,
    maxWidth: "85%",
  },
  userBubble: {
    maxWidth: "85%",
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 8,
  },
  userText: { fontSize: 15, lineHeight: 22 },
});
