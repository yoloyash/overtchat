"use client";

import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { writeText as clipboardWriteText } from "clipboard-polyfill";
import type { FileUIPart, UIMessage } from "ai";
import {
  codeExecutionFileIndex,
  openUIStateKey,
  type CodeExecutionFile,
  type OpenUIAction,
  type OpenUIFormState,
} from "@overtchat/shared";
import { Streamdown } from "streamdown";
import { useMarkdownLabels } from "@/lib/chat/useMarkdownLabels";
import {
  SquareTerminal,
  Check,
  Copy,
  GitBranch,
  Loader2,
  Pencil,
  RotateCcw,
  Play,
  Square,
  Volume2,
} from "lucide-react";
import {
  groupMessageParts,
  isToolSettled,
  splitQuotedMessage,
} from "@overtchat/shared";
import { toast } from "@/components/ui/toast";
import { humanMediaLabel } from "@/lib/chat/attachments";
import {
  MESSAGE_MARKDOWN_PLUGINS,
  MODEL_TEXT_REMARK_PLUGINS,
} from "@/lib/chat/markdown";
import { streamingMathText } from "@/lib/chat/math-delimiters";
import { speakableText, textOf } from "@/lib/chat/message";
import { stripCitationMarkers, type CitationRefType } from "@/lib/citations";
import { unicodeCitation } from "@/lib/citations-remark";
import { CODE_FILE_ALLOWED_TAGS, CODE_FILE_TAG, codeFileLinks } from "@/lib/chat/code-file-links";
import type { MessageStats } from "@/lib/chat/stats";
import { motionClasses } from "@/lib/motion";
import { cn } from "@/lib/utils";
import type { useSpeech } from "@/lib/useSpeech";
import {
  Citation,
  CompositeCitation,
  HighlightedText,
  buildSourceLookup,
} from "./Citation";
import { Sources } from "./Sources";
import { MediaIcon } from "./attachment-icons";
import { ChainOfThought } from "./ChainOfThought";
import { CodeFileLink, CodeFilesProvider } from "./CodeExecutionFiles";
import { DocumentCard } from "./DocumentCard";
import { GeneratedImageCard } from "./GeneratedImageCard";
import { GmailEmailCard } from "./GmailEmailCard";
import { MemoryArtifact } from "./MemoryArtifact";
import { OpenUICard } from "./OpenUICard";
import { StatsPopover } from "./StatsPopover";
import {
  MessageActions,
  MessageActionButton as ActionButton,
  MessageTime,
} from "./MessageActions";
import { serverUrl } from "@/lib/api-url";
import type { ComposerEdit } from "./Composer";

const REPLY_REMARK_PLUGINS = [
  ...MODEL_TEXT_REMARK_PLUGINS,
  unicodeCitation,
  codeFileLinks,
];
const REPLY_ALLOWED_TAGS = {
  citation: ["turn", "reftype", "index", "citationid"],
  "composite-citation": ["citations", "citationid"],
  "highlighted-text": ["citationid"],
  ...CODE_FILE_ALLOWED_TAGS,
};

function CodeFileElement(props: Record<string, unknown>) {
  return (
    <CodeFileLink
      filename={props.filename as string | undefined}
      embed={props.embed as string | undefined}
    >
      {props.children as React.ReactNode}
    </CodeFileLink>
  );
}

export function MessageBubble({
  message,
  streaming,
  canAct,
  readOnly = false,
  pinActions = false,
  sentAt = null,
  onRegenerate,
  onContinue,
  onFork,
  onHandOff,
  onImageReference,
  onOpenUIAction,
  openuiStates,
  codeFiles,
  replacedEmails,
  onEdit,
  editing = false,
  speech,
  showStats,
  stats,
}: {
  message: UIMessage;
  streaming: boolean;
  canAct: boolean;
  readOnly?: boolean;
  /** Keeps a reply's actions on screen instead of revealing them on hover. */
  pinActions?: boolean;
  /** When the message was sent, in epoch milliseconds, if known. */
  sentAt?: number | null;
  onRegenerate?: (id: string) => void;
  onContinue?: (id: string) => void;
  /** Starts a chat from the conversation up to this reply. */
  onFork?: (id: string) => void;
  /** Starts an agent session from the conversation up to this reply. */
  onHandOff?: (id: string) => void;
  onImageReference?: (file: FileUIPart) => void;
  onOpenUIAction?: (action: OpenUIAction) => void;
  openuiStates?: Map<string, OpenUIFormState>;
  /** Files the conversation's runs returned, which replies link by name. */
  codeFiles?: ReadonlyMap<string, CodeExecutionFile>;
  /** Emails a model wrote that a later version in the conversation replaced. */
  replacedEmails?: ReadonlySet<string>;
  /** Loads this message into the composer to edit it. */
  onEdit?: (edit: ComposerEdit) => void;
  /** The composer is editing this message. */
  editing?: boolean;
  speech?: ReturnType<typeof useSpeech>;
  showStats: boolean;
  stats: MessageStats | null;
}) {
  const { t } = useTranslation();

  if (message.role === "user") {
    const text = textOf(message);
    const { quotes, body } = splitQuotedMessage(text);
    const files = message.parts.filter(
      (p): p is Extract<typeof p, { type: "file" }> => p.type === "file",
    );
    return (
      <div
        className="group flex flex-col items-end gap-1"
        data-editing={editing ? "" : undefined}
      >
        {files.length > 0 && (
          <div className="flex max-w-[80%] flex-wrap justify-end gap-2">
            {files.map((part, i) => (
              <MessageAttachment key={i} part={part} />
            ))}
          </div>
        )}
        {text && (
          <div
            data-chat-find-text=""
            className={cn(
              "min-w-0 max-w-[80%] rounded-2xl bg-secondary px-4 py-2.5 text-sm whitespace-pre-wrap wrap-anywhere text-secondary-foreground",
              editing && "ring-2 ring-ring",
            )}
          >
            {quotes.length > 0 && (
              <div className={cn("flex flex-col gap-1.5", body && "mb-2")}>
                {quotes.map((quote, i) => (
                  <UserQuote key={i} text={quote} />
                ))}
              </div>
            )}
            {body}
          </div>
        )}
        <MessageActions show={canAct || readOnly}>
          {sentAt !== null && <MessageTime at={sentAt} />}
          <CopyButton text={text} />
          {!readOnly && onEdit && <ActionButton
            label={t("common.actions.edit")}
            onClick={() => onEdit({ messageId: message.id, text, files })}
            icon={<Pencil className="size-3.5" />}
          />}
        </MessageActions>
      </div>
    );
  }

  return (
    <AssistantBubble
      message={message}
      streaming={streaming}
      canAct={canAct && !readOnly}
      readOnly={readOnly}
      pinActions={pinActions}
      sentAt={sentAt}
      onRegenerate={onRegenerate}
      onContinue={onContinue}
      onFork={onFork}
      onHandOff={onHandOff}
      onImageReference={onImageReference}
      onOpenUIAction={onOpenUIAction}
      openuiStates={openuiStates}
      codeFiles={codeFiles}
      replacedEmails={replacedEmails}
      speech={speech}
      showStats={showStats}
      stats={stats}
    />
  );
}

const QUOTE_COLLAPSED_LINES = 4;
const QUOTE_COLLAPSED_LENGTH = 320;

/** A passage the message replies to; long ones open on request. */
function UserQuote({ text }: { text: string }) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const long =
    text.length > QUOTE_COLLAPSED_LENGTH ||
    text.split("\n").length > QUOTE_COLLAPSED_LINES;
  return (
    <blockquote className="border-l-2 border-foreground/25 pl-2.5 text-muted-foreground">
      <div className={cn(long && !expanded && "line-clamp-4")}>{text}</div>
      {long && (
        <button
          type="button"
          data-chat-find-ignore=""
          className="mt-1 text-xs font-medium select-none motion-colors hover:text-foreground"
          aria-expanded={expanded}
          onClick={() => setExpanded((current) => !current)}
        >
          {expanded ? t("common.actions.showLess") : t("common.actions.showMore")}
        </button>
      )}
    </blockquote>
  );
}

function AssistantBubble({
  message,
  streaming,
  canAct,
  readOnly = false,
  pinActions,
  sentAt,
  onRegenerate,
  onContinue,
  onFork,
  onHandOff,
  onImageReference,
  onOpenUIAction,
  openuiStates,
  codeFiles,
  replacedEmails,
  speech,
  showStats,
  stats,
}: {
  message: UIMessage;
  streaming: boolean;
  canAct: boolean;
  readOnly?: boolean;
  pinActions: boolean;
  sentAt: number | null;
  onRegenerate?: (id: string) => void;
  onContinue?: (id: string) => void;
  onFork?: (id: string) => void;
  onHandOff?: (id: string) => void;
  onImageReference?: (file: FileUIPart) => void;
  onOpenUIAction?: (action: OpenUIAction) => void;
  openuiStates?: Map<string, OpenUIFormState>;
  codeFiles?: ReadonlyMap<string, CodeExecutionFile>;
  replacedEmails?: ReadonlySet<string>;
  speech?: ReturnType<typeof useSpeech>;
  showStats: boolean;
  stats: MessageStats | null;
}) {
  const markdownLabels = useMarkdownLabels();
  const { t } = useTranslation();
  const text = textOf(message);
  const lookup = useMemo(() => buildSourceLookup(message), [message]);
  const ownFiles = useMemo(
    () => (codeFiles ? undefined : codeExecutionFileIndex([message])),
    [codeFiles, message],
  );
  const citationComponents = useMemo(
    () => ({
      citation: (props: Record<string, unknown>) => (
        <Citation
          turn={props.turn as string | number | undefined}
          reftype={props.reftype as CitationRefType | undefined}
          index={props.index as string | number | undefined}
          lookup={lookup}
        />
      ),
      "composite-citation": (props: Record<string, unknown>) => (
        <CompositeCitation
          citations={props.citations as string | undefined}
          lookup={lookup}
        />
      ),
      "highlighted-text": (props: Record<string, unknown>) => (
        <HighlightedText>{props.children as React.ReactNode}</HighlightedText>
      ),
      [CODE_FILE_TAG]: CodeFileElement,
    }),
    [lookup],
  );

  return (
    <CodeFilesProvider value={codeFiles ?? ownFiles!}>
    <div className="group flex flex-col items-start gap-2">
      <div className="w-full max-w-full space-y-3 text-sm leading-relaxed">
        {(() => {
          const segments = groupMessageParts(message.parts);
          return segments.map((seg, i) => {
            const isLast = i === segments.length - 1;
            if (seg.kind === "text") {
              const showCaret = streaming && isLast;
              const text = (seg.part as { text: string }).text;
              return (
                <div key={seg.index} data-chat-find-text="">
                  <Streamdown
                    translations={markdownLabels}
                    className="font-sans space-y-3 text-[15px] leading-relaxed"
                    plugins={MESSAGE_MARKDOWN_PLUGINS}
                    remarkPlugins={REPLY_REMARK_PLUGINS}
                    allowedTags={REPLY_ALLOWED_TAGS}
                    components={citationComponents}
                    isAnimating={streaming}
                    caret={showCaret ? "block" : undefined}
                  >
                    {showCaret ? streamingMathText(text) : text}
                  </Streamdown>
                </div>
              );
            }
            if (seg.kind === "image") {
              return (
                <GeneratedImageCard
                  readOnly={readOnly}
                  key={seg.index}
                  part={seg.part}
                  streaming={streaming}
                  onReference={canAct ? onImageReference : undefined}
                />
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
            if (seg.kind === "openui") {
              return (
                <OpenUICard
                  key={seg.part.toolCallId}
                  messageId={message.id}
                  part={seg.part}
                  streaming={streaming}
                  initialState={openuiStates?.get(openUIStateKey(message.id, seg.part.toolCallId))}
                  onAction={canAct ? onOpenUIAction : undefined}
                />
              );
            }
            if (seg.kind === "memory") {
              return <MemoryArtifact key={seg.startIndex} parts={seg.parts} />;
            }
            if (seg.kind === "gmail-email") {
              return (
                <GmailEmailCard
                  key={seg.part.toolCallId}
                  part={seg.part}
                  replaced={replacedEmails}
                  canSend={canAct}
                />
              );
            }
            const trailing = seg.parts[seg.parts.length - 1];
            const trailingDone =
              trailing.type === "reasoning"
                ? (trailing as { state?: string }).state === "done"
                : isToolSettled(
                    trailing as Parameters<typeof isToolSettled>[0],
                  );
            const active = streaming && isLast && !trailingDone;
            return (
              <ChainOfThought
                key={seg.startIndex}
                parts={
                  seg.parts as Parameters<typeof ChainOfThought>[0]["parts"]
                }
                active={active}
              />
            );
          });
        })()}
        {!streaming && <Sources message={message} />}
      </div>
      {!streaming && (
        <MessageActions show={canAct || readOnly} alwaysVisible={pinActions}>
          <CopyButton text={stripCitationMarkers(text)} />
          {!readOnly && speech && <SpeakButton
            messageId={message.id}
            text={speakableText(message)}
            speech={speech}
          />}
          {!readOnly && onRegenerate && <ActionButton
            label={t("chat.messages.regenerate")}
            onClick={() => onRegenerate(message.id)}
            icon={<RotateCcw className="size-3.5" />}
          />}
          {!readOnly && onContinue && (
            <ActionButton
              label={t("chat.messages.continueResponse")}
              onClick={() => onContinue(message.id)}
              icon={<Play className="size-3.5" />}
            />
          )}
          {!readOnly && onFork && (
            <ActionButton
              label={t("chat.messages.forkFromResponse")}
              onClick={() => onFork(message.id)}
              icon={<GitBranch className="size-3.5" />}
            />
          )}
          {!readOnly && onHandOff && (
            <ActionButton
              label={t("chat.messages.handOffToAgent")}
              onClick={() => onHandOff(message.id)}
              icon={<SquareTerminal className="size-3.5" />}
            />
          )}
          {showStats && stats && <StatsPopover stats={stats} />}
          {sentAt !== null && (
            <MessageTime at={sentAt} revealOnHover={pinActions} />
          )}
        </MessageActions>
      )}
    </div>
    </CodeFilesProvider>
  );
}

function MessageAttachment({ part }: { part: FileUIPart }) {
  const { t } = useTranslation();
  const isImage = part.mediaType?.startsWith("image/") ?? false;
  const label =
    part.filename ??
    (isImage ? t("chat.composer.fallbackImage") : t("chat.composer.fallbackFile"));
  if (isImage) {
    return (
      <a href={serverUrl(part.url)} target="_blank" rel="noopener noreferrer">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={serverUrl(part.url)}
          alt={label}
          className="max-h-64 max-w-full rounded-xl border object-cover"
        />
      </a>
    );
  }
  return (
    <a href={serverUrl(part.url)} target="_blank" rel="noopener noreferrer" className="flex items-center gap-3 rounded-xl border bg-muted/40 px-3 py-2.5">
      <div className="flex size-9 shrink-0 items-center justify-center rounded-md bg-background text-muted-foreground">
        <MediaIcon
          mediaType={part.mediaType}
          filename={part.filename}
          className="size-4"
        />
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-medium">{label}</div>
        <div className="text-xs text-muted-foreground">
          {humanMediaLabel(part.mediaType, t)}
        </div>
      </div>
    </a>
  );
}

function CopyButton({ text }: { text: string }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  return (
    <ActionButton
      label={copied ? t("common.states.copied") : t("common.actions.copy")}
      icon={
        copied ? (
          <Check className="size-3.5" />
        ) : (
          <Copy className="size-3.5" />
        )
      }
      onClick={() => {
        void clipboardWriteText(text)
          .then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1200);
          })
          .catch(() => {
            toast.error({
              title: t("chat.messages.copyFailedTitle"),
              description: t("chat.messages.copyFailedDescription"),
            });
          });
      }}
    />
  );
}

function SpeakButton({
  messageId,
  text,
  speech,
}: {
  messageId: string;
  text: string;
  speech: ReturnType<typeof useSpeech>;
}) {
  const { t } = useTranslation();
  if (!text) return null;
  const active = speech.activeId === messageId;
  const loading = active && speech.status === "loading";
  const live = active && (speech.status === "playing" || speech.status === "paused");
  const label = live
    ? t("chat.messages.stopSpeaking")
    : loading
      ? t("common.states.loading")
      : t("chat.messages.speak");
  const icon = loading ? (
    <Loader2 className={`size-3.5 ${motionClasses.spinner}`} />
  ) : live ? (
    <Square className="size-3 fill-current" />
  ) : (
    <Volume2 className="size-3.5" />
  );
  return (
    <ActionButton
      label={label}
      icon={icon}
      onClick={() => void speech.play(messageId, text)}
    />
  );
}
