"use client";

import { writeText as clipboardWriteText } from "clipboard-polyfill";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Streamdown } from "streamdown";
import { useMarkdownLabels } from "@/lib/chat/useMarkdownLabels";
import { useStickToBottom } from "use-stick-to-bottom";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Info,
  GitBranch,
  ListChecks,
  Minimize2,
  Play,
  Terminal,
  Loader2,
  Square,
  Volume2,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { useFormatLocale } from "@/components/I18nProvider";
import { stripMarkdown } from "@/lib/chat/message";
import { motionClasses } from "@/lib/motion";
import type { useSpeech } from "@/lib/useSpeech";
import { Button } from "@/components/ui/button";
import {
  MessageActions,
  MessageActionButton,
} from "@/components/chat/MessageActions";
import { toast } from "@/components/ui/toast";
import {
  MODEL_TEXT_REMARK_PLUGINS,
  STREAMDOWN_DEFAULT_REMARK_PLUGINS,
  STREAMDOWN_PLUGINS,
} from "@/lib/chat/markdown";
import { streamingMathText } from "@/lib/chat/math-delimiters";
import { remarkAgentLinks } from "@/lib/agents/links";
import {
  agentActivitySequencePosition,
  agentActiveTurnStart,
  agentResponseActions,
  agentActivityIsLive,
  presentAgentError,
  projectAgentTranscript,
  foldAgentTranscript,
  agentWorkLabel,
  type AgentActivitySequencePosition,
  type AgentErrorPresentation,
  type AgentTranscriptItem,
  type AgentResponseActions,
} from "@/lib/agents/presentation";
import { agentFindFolds } from "@/lib/agents/find";
import { cn } from "@/lib/utils";
import { AgentAttachedHistory } from "./AgentAttachedHistory";
import { ChatFindBar } from "@/components/chat/ChatFindBar";
import { AGENT_FIND_ROW_ATTRIBUTE, useAgentFind } from "./useAgentFind";
import {
  AgentActivityGroup,
  AgentLiveRow,
  AgentRunHeader,
  AgentRunIndicator,
  formatAgentElapsed,
  type AgentRunActivity,
} from "./AgentActivity";
import { AgentTaskProgressCard } from "./AgentTaskList";
import { AgentTurnChangesCard } from "./AgentTurnChanges";
import { AgentForkMenu } from "./AgentForkMenu";
import { AgentRewindMenu } from "./AgentRewindMenu";
import {
  splitAgentPromptHistory,
  type AgentRewindMode,
} from "@overtchat/agent-bridge";
import { AgentLinkIcon } from "./AgentLinkIcon";
import { AgentWorkspaceLink } from "./AgentWorkspaceLink";
import {
  AgentDisclosureContext,
  AgentTranscriptMotion,
  useAgentDisclosureAnchor,
  useAgentScrollRelease,
} from "./AgentTranscriptMotion";
import { serverUrl } from "@/lib/api-url";

export type { AgentRunActivity } from "./AgentActivity";

type UnknownRecord = Record<string, unknown>;

const AGENT_REMARK_PLUGINS = [
  ...STREAMDOWN_DEFAULT_REMARK_PLUGINS,
  remarkAgentLinks,
];
// An agent's replies and plans, where it writes formulas as a chat model does.
const AGENT_REPLY_REMARK_PLUGINS = [
  ...MODEL_TEXT_REMARK_PLUGINS,
  remarkAgentLinks,
];

const AGENT_MARKDOWN_ALLOWED_TAGS = {
  "agent-link-icon": ["kind"],
  "agent-workspace-link": ["path", "linestart", "lineend"],
};

const AGENT_MARKDOWN_COMPONENTS = {
  "agent-link-icon": AgentLinkIcon,
  "agent-workspace-link": AgentWorkspaceLink,
};

const AGENT_MARKDOWN_CLASSES = cn(
  "font-sans space-y-3 text-[15px] leading-relaxed",
  "[&_[data-streamdown=link]]:inline-flex [&_[data-streamdown=link]]:max-w-full [&_[data-streamdown=link]]:items-baseline",
  "[&_[data-streamdown=link]]:font-medium [&_[data-streamdown=link]]:text-primary [&_[data-streamdown=link]]:no-underline",
  "[&_[data-streamdown=link]]:motion-colors [&_[data-streamdown=link]]:hover:underline",
);

function recordOf(value: unknown): UnknownRecord | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as UnknownRecord)
    : null;
}

function roleOf(message: unknown): string {
  return String(recordOf(message)?.role ?? "");
}

function contentOf(message: unknown): unknown {
  return recordOf(message)?.content;
}

function textOfContent(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .flatMap((part) => {
      const record = recordOf(part);
      return record?.type === "text" && typeof record.text === "string"
        ? [record.text]
        : [];
    })
    .join("\n");
}

export function AgentMessageList({
  sessionId,
  speech,
  history,
  providerLabel,
  question,
  messages,
  streaming,
  activity,
  activityStartedAt,
  error,
  workspaceName,
  rewindOptions,
  canForkMessages,
  actionsDisabled,
  suppressScrollButton,
  onRewindMessage,
  onForkMessage,
  onImplementPlan,
}: {
  sessionId: string;
  speech: ReturnType<typeof useSpeech>;
  history?: {
    hasOlder: boolean;
    /** The cursor older messages load from, which find searches behind. */
    anchor?: string | null;
    loading: boolean;
    error?: string;
    load: () => void;
  };
  providerLabel: string;
  question?: React.ReactNode;
  messages: unknown[];
  streaming: boolean;
  activity: AgentRunActivity | null;
  activityStartedAt: number | null;
  error?: string;
  workspaceName: string;
  rewindOptions: Array<{ mode: AgentRewindMode; label: string }>;
  canForkMessages: boolean;
  actionsDisabled: boolean;
  suppressScrollButton: boolean;
  onRewindMessage: (messageId: string, mode: AgentRewindMode) => Promise<void>;
  onForkMessage: (messageId: string, chooseWorkspace?: boolean) => void;
  onImplementPlan: (plan: string) => void;
}) {
  const { t } = useTranslation();
  const locale = useFormatLocale();
  const { scrollRef, contentRef, isAtBottom, scrollToBottom, stopScroll } =
    useStickToBottom({
      initial: "instant",
      resize: "instant",
    });
  const historyAnchor = useRef<{ element: HTMLElement; top: number } | null>(null);
  useLayoutEffect(() => {
    const anchor = historyAnchor.current;
    if (!anchor || history?.loading) return;
    if (anchor.element.isConnected && scrollRef.current) {
      scrollRef.current.scrollTop += anchor.element.getBoundingClientRect().top - anchor.top;
    }
    historyAnchor.current = null;
  }, [messages, history?.loading, scrollRef]);
  const [expandedTurns, setExpandedTurns] = useState<ReadonlySet<string>>(new Set());
  const projectedTranscript = useMemo(
    () => projectAgentTranscript(messages, t, locale),
    [messages, t, locale],
  );
  const unsettled = streaming || Boolean(activity || error || question);
  const transcript = useMemo(
    () => foldAgentTranscript(projectedTranscript, { unsettled, expanded: expandedTurns, retainFolded: true }),
    [projectedTranscript, unsettled, expandedTurns],
  );
  const anchorDisclosure = useAgentDisclosureAnchor();
  const scrollRelease = useAgentScrollRelease(scrollRef, stopScroll);
  const holdDisclosure = (control: HTMLElement) => {
    stopScroll();
    anchorDisclosure(control, scrollRef.current);
  };
  const latestPrompt = useMemo(() => {
    let count = 0;
    let id: unknown;
    for (const message of messages) {
      if (roleOf(message) !== "user") continue;
      count += 1;
      id = recordOf(message)?.id;
    }
    return { count, id };
  }, [messages]);
  const previousPrompt = useRef(latestPrompt);
  useEffect(() => {
    const previous = previousPrompt.current;
    previousPrompt.current = latestPrompt;
    // Sending a prompt returns the reader to its reply, wherever they had scrolled.
    // Older history adds prompts too, but leaves the latest one unchanged.
    if (latestPrompt.count > previous.count && latestPrompt.id !== previous.id) {
      void scrollToBottom("instant");
    }
  }, [latestPrompt, scrollToBottom]);
  const toggleWork = (key: string, button: HTMLElement) => {
    holdDisclosure(button);
    setExpandedTurns((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };
  const findFolds = useMemo(() => agentFindFolds(transcript), [transcript]);
  const liveItem = streaming ? projectedTranscript.at(-1) : undefined;
  const find = useAgentFind({
    sessionId,
    items: projectedTranscript,
    liveKey: liveItem?.type === "assistant_text" ? liveItem.key : undefined,
    anchor: history?.anchor,
    history,
    scrollRef,
    onSelect: (key) => {
      // The view goes to the match, not back to the newest message, and the
      // turn fold over the match opens.
      stopScroll();
      const fold = findFolds.get(key);
      if (fold) setExpandedTurns((current) => new Set(current).add(fold));
    },
  });
  const responseActions = useMemo(
    () => agentResponseActions(projectedTranscript, unsettled),
    [projectedTranscript, unsettled],
  );
  const transcriptGroups = useMemo(() => {
    const groups: Array<Array<{ item: AgentTranscriptItem; index: number }>> = [];
    transcript.forEach((item, index) => {
      const previousGroup = groups.at(-1);
      const previousItem = previousGroup?.at(-1)?.item;
      // An answer moves as one with what closes it: its changes, its footer.
      const answer = previousItem?.type === "turn_changes"
        ? previousGroup?.at(-2)?.item
        : previousItem;
      if (
        previousGroup &&
        answer?.type === "assistant_text" &&
        (item.type === "turn_changes"
          ? previousItem === answer
          : item.type === "turn_footer" &&
            item.messageId !== null &&
            answer.messageId === item.messageId)
      ) {
        previousGroup.push({ item, index });
      } else {
        groups.push([{ item, index }]);
      }
    });
    return groups;
  }, [transcript]);
  const trailingItem = transcript.at(-1);
  const activeTurnStart = agentActiveTurnStart(transcript, streaming);
  // The timer belongs to the turn, so it leads the turn's rows from start to end.
  const runHeaderVisible = activity === "working" && !question;
  const activityAlreadyVisible =
    (activity === "compacting" && transcript.some((item) => item.type === "compaction" && item.active)) ||
    (activity === "working" && streaming && trailingItem?.type === "activity" &&
      agentActivityIsLive(trailingItem.entries));

  return (
    <div
      className="relative min-h-0 flex-1 overflow-hidden"
      data-testid="agent-message-list"
    >
      <div
        ref={scrollRef}
        className="h-full overflow-y-auto overscroll-contain"
        {...scrollRelease}
      >
        <AgentDisclosureContext.Provider value={holdDisclosure}>
        <div
          ref={contentRef}
          className="mx-auto flex min-h-full w-full max-w-(--chat-max-width) flex-col px-4 pt-8 pb-8"
        >
          {history?.hasOlder && (
            <div className="mb-6 text-center">
              <Button
                variant="outline"
                size="sm"
                disabled={history.loading}
                onClick={() => {
                  stopScroll();
                  const element = contentRef.current?.querySelector<HTMLElement>("[data-transcript-row]");
                  historyAnchor.current = element ? { element, top: element.getBoundingClientRect().top } : null;
                  history.load();
                }}
              >
                {history.loading
                  ? t("common.states.loading")
                  : t("agents.messages.loadOlder")}
              </Button>
              {history.error && (
                <p role="alert" className="mt-2 text-sm text-destructive">
                  {history.error}
                </p>
              )}
            </div>
          )}
          {messages.length === 0 && !error && !activity && !question ? (
            <div className="flex flex-1 flex-col items-center justify-center py-12 text-center">
              <Terminal className="size-6 text-muted-foreground" />
              <p className="mt-3 text-sm font-medium">{workspaceName}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {t("agents.newSession.heading", { provider: providerLabel })}
              </p>
            </div>
          ) : (
            <div className="flex flex-col">
              {transcriptGroups.map((group) => (
                <AgentTranscriptMotion key={group[0].item.key} collapsed={group.every(({ item }) => item.folded)}>
                  {group.map(({ item, index }) => {
                    const previous = transcript[index - 1];
                    const sequencePosition = agentActivitySequencePosition(
                      transcript,
                      index,
                    );
                    const compact =
                      previous &&
                      (item.type === "activity" ||
                        previous.type === "activity" ||
                        item.type === "turn_changes" ||
                        item.type === "turn_footer");
                    return (
                      <div
                        key={item.key}
                        {...{ [AGENT_FIND_ROW_ATTRIBUTE]: item.key }}
                        className={cn(
                          index > 0 && (compact ? "mt-3" : "mt-6"),
                          (sequencePosition === "middle" ||
                            sequencePosition === "last") &&
                            "mt-0",
                          item.type === "turn_footer" && "mt-2",
                          runHeaderVisible && index === activeTurnStart && index > 0 && "mt-6",
                        )}
                      >
                        {runHeaderVisible && index === activeTurnStart && (
                          <AgentRunHeader
                            startedAt={activityStartedAt}
                            className={item.type === "activity" ? "mb-3" : "mb-6"}
                          />
                        )}
                        <AgentTranscriptRow
                          speech={speech}
                          item={item}
                          onToggleWork={toggleWork}
                          active={streaming && index === transcript.length - 1}
                          turnActive={index >= activeTurnStart}
                          responseActions={responseActions.get(item.key)}
                          rewindOptions={rewindOptions}
                          canForkMessages={canForkMessages}
                          actionsDisabled={actionsDisabled}
                          onRewindMessage={onRewindMessage}
                          onForkMessage={onForkMessage}
                          onImplementPlan={onImplementPlan}
                          activitySequencePosition={sequencePosition}
                          findMove={
                            find.activeKey === item.key ? find.activeMove : null
                          }
                        />
                      </div>
                    );
                  })}
                </AgentTranscriptMotion>
              ))}
              {runHeaderVisible && activeTurnStart >= transcript.length && (
                <AgentRunHeader
                  startedAt={activityStartedAt}
                  className={transcript.length > 0 ? "mt-6" : undefined}
                />
              )}
              {activity && !question && !activityAlreadyVisible && (
                activity === "working" ? (
                  <AgentLiveRow providerLabel={providerLabel} />
                ) : (
                  <AgentRunIndicator
                    activity={activity}
                    startedAt={activityStartedAt}
                    providerLabel={providerLabel}
                  />
                )
              )}
              {question && <div className="mt-4">{question}</div>}
              {error && <AgentErrorNotice error={presentAgentError(error, t)} />}
            </div>
          )}
        </div>
        </AgentDisclosureContext.Provider>
      </div>

      {find.open && (
        <ChatFindBar
          inputRef={find.inputRef}
          label={t("agents.find.label")}
          query={find.query}
          total={find.total}
          activeIndex={find.activeIndex}
          pending={find.pending}
          counting={find.counting}
          notice={find.notice}
          onQueryChange={find.setQuery}
          onNext={find.next}
          onPrevious={find.previous}
          onClose={find.close}
        />
      )}

      {!isAtBottom && !suppressScrollButton && (
        <div className="pointer-events-none absolute inset-x-0 bottom-3 z-10 flex justify-center">
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            className="pointer-events-auto rounded-full bg-background/95 shadow-md backdrop-blur"
            onClick={() => void scrollToBottom()}
            aria-label={t("agents.messages.scrollToBottom")}
          >
            <ChevronDown />
          </Button>
        </div>
      )}
    </div>
  );
}

function AgentTranscriptRow({
  speech,
  item,
  onToggleWork,
  active,
  turnActive,
  responseActions,
  rewindOptions,
  canForkMessages,
  actionsDisabled,
  onRewindMessage,
  onForkMessage,
  onImplementPlan,
  activitySequencePosition,
  findMove,
}: {
  speech: ReturnType<typeof useSpeech>;
  item: AgentTranscriptItem;
  onToggleWork: (key: string, button: HTMLElement) => void;
  active: boolean;
  turnActive: boolean;
  responseActions: AgentResponseActions | undefined;
  rewindOptions: Array<{ mode: AgentRewindMode; label: string }>;
  canForkMessages: boolean;
  actionsDisabled: boolean;
  onRewindMessage: (messageId: string, mode: AgentRewindMode) => Promise<void>;
  onForkMessage: (messageId: string, chooseWorkspace?: boolean) => void;
  onImplementPlan: (plan: string) => void;
  activitySequencePosition: AgentActivitySequencePosition | null;
  /** The find move that selected a match in this row, if it holds one. */
  findMove: number | null;
}) {
  const { t } = useTranslation();
  const actionBar = responseActions && (
    <div className="mt-2">
      <MessageActions show alwaysVisible>
        <AgentCopyButton text={responseActions.text} disabled={actionsDisabled} />
        <AgentSpeakButton id={item.key} text={responseActions.text} speech={speech} />
        {canForkMessages && responseActions.messageId && (
          <AgentForkMenu
            disabled={actionsDisabled}
            onFork={(chooseWorkspace) =>
              onForkMessage(responseActions.messageId!, chooseWorkspace)
            }
          />
        )}
      </MessageActions>
    </div>
  );
  if (item.type === "compaction") {
    return (
      <div role="separator" aria-label={item.label} data-testid="agent-compaction"
        className="flex items-center gap-3 py-2 text-xs text-muted-foreground">
        <span className="h-px min-w-4 flex-1 bg-border" />
        <span className={cn("flex min-w-0 items-center gap-2", item.failed && "text-destructive")}>
          {item.active ? <Loader2 className="size-3.5 shrink-0 motion-safe:animate-spin" />
            : <Minimize2 className="size-3.5 shrink-0" />}
          <span className="text-center">
            {item.label}
            {item.detail && <span className="mt-0.5 block tabular-nums">{item.detail}</span>}
          </span>
        </span>
        <span className="h-px min-w-4 flex-1 bg-border" />
      </div>
    );
  }
  if (item.type === "work_summary") {
    return (
      <div className="flex items-center border-b border-border/60 pb-2 pt-1">
        <button
          type="button"
          aria-expanded={item.expanded}
          onClick={(event) => onToggleWork(item.key, event.currentTarget)}
          className="flex min-h-8 cursor-pointer items-center gap-1 rounded-md px-1 text-sm leading-relaxed text-muted-foreground tabular-nums motion-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70"
          data-testid="agent-work-summary"
        >
          {agentWorkLabel(item.durationMs, t)}
          <ChevronRight className={cn("size-3.5 motion-transform", item.expanded && "rotate-90")} />
        </button>
      </div>
    );
  }
  if (item.type === "message") {
    return (
      <AgentMessage
        message={item.message}
        rewindOptions={rewindOptions}
        actionsDisabled={actionsDisabled}
        onRewindMessage={onRewindMessage}
        findMove={findMove}
      />
    );
  }
  if (item.type === "assistant_text") {
    return (
      <div className="group/assistant relative text-sm leading-relaxed">
        <div data-chat-find-text="">
          <Markdown math streaming={active}>{item.text}</Markdown>
        </div>
        {actionBar}
      </div>
    );
  }
  if (item.type === "turn_changes") {
    return (
      <div>
        <AgentTurnChangesCard changes={item.changes} />
        {actionBar}
      </div>
    );
  }
  if (item.type === "assistant_error") {
    return <AgentErrorNotice error={item.error} />;
  }
  if (item.type === "notification") {
    return <AgentNotificationNotice notification={item.notification} />;
  }
  if (item.type === "turn_footer") {
    return (
      <AgentTurnFooter
        speech={speech}
        item={item}
        canFork={canForkMessages}
        actionsDisabled={actionsDisabled}
        onForkMessage={onForkMessage}
      />
    );
  }
  if (item.type === "plan") {
    return (
      <AgentPlanCard
        speech={speech}
        active={turnActive}
        item={item}
        disabled={actionsDisabled || turnActive}
        onImplement={() => onImplementPlan(item.text)}
      />
    );
  }
  if (item.type === "task_list") {
    return <AgentTaskProgressCard snapshot={item.snapshot} />;
  }
  return (
    <AgentActivityGroup
      entries={item.entries}
      active={active}
      sequencePosition={activitySequencePosition ?? "single"}
    />
  );
}

function AgentNotificationNotice({
  notification,
}: {
  notification: Extract<
    AgentTranscriptItem,
    { type: "notification" }
  >["notification"];
}) {
  const warning = notification.level === "warning";
  const error = notification.level === "error";
  const Icon = warning || error ? AlertTriangle : Info;
  return (
    <div
      className="flex items-start gap-2 py-1 text-sm text-muted-foreground"
      role={error ? "alert" : "status"}
    >
      <Icon
        className={cn(
          "mt-0.5 size-4 shrink-0",
          warning && "text-amber-500",
          error && "text-destructive",
        )}
      />
      <span className="min-w-0 flex-1 text-foreground/90">
        {notification.message}
      </span>
    </div>
  );
}

function AgentTurnFooter({
  speech,
  item,
  canFork,
  actionsDisabled,
  onForkMessage,
}: {
  speech: ReturnType<typeof useSpeech>;
  item: Extract<AgentTranscriptItem, { type: "turn_footer" }>;
  canFork: boolean;
  actionsDisabled: boolean;
  onForkMessage: (messageId: string, chooseWorkspace?: boolean) => void;
}) {
  const { t } = useTranslation();
  const showFork = canFork && item.messageId !== null;

  if (!item.text && !showFork && item.durationMs === null) return null;

  return (
    <div
      className="flex min-h-7 items-center gap-1 text-xs text-muted-foreground"
      data-testid="agent-turn-footer"
    >
      <MessageActions show={!!item.text || showFork} alwaysVisible>
        {item.text && (
          <>
            <AgentCopyButton text={item.text} disabled={actionsDisabled} />
            <AgentSpeakButton id={item.key} text={item.text} speech={speech} />
          </>
        )}
        {showFork && (
          <AgentForkMenu
            disabled={actionsDisabled}
            onFork={(chooseWorkspace) =>
              onForkMessage(item.messageId!, chooseWorkspace)
            }
          />
        )}
      </MessageActions>
      {item.durationMs !== null && (
        <span className="ml-1 tabular-nums">
          {t("agents.messages.workedFor", {
            duration: formatAgentElapsed(item.durationMs, t),
          })}
        </span>
      )}
    </div>
  );
}

function AgentPlanCard({
  speech,
  active,
  item,
  disabled,
  onImplement,
}: {
  speech: ReturnType<typeof useSpeech>;
  active: boolean;
  item: Extract<AgentTranscriptItem, { type: "plan" }>;
  disabled: boolean;
  onImplement: () => void;
}) {
  const { t } = useTranslation();
  return (
    <section
      className="overflow-hidden rounded-lg border bg-muted/15"
      data-testid="agent-plan-card"
    >
      <div className="flex items-center gap-2 border-b px-3 py-2">
        <ListChecks className="size-4 text-muted-foreground" />
        <h3 className="text-sm font-medium">{t("agents.messages.plan")}</h3>
      </div>
      <div className="space-y-3 px-3 py-3 text-sm">
        {item.explanation && (
          <p className="text-muted-foreground">{item.explanation}</p>
        )}
        {item.text ? (
          <Markdown math>{item.text}</Markdown>
        ) : item.steps.length > 0 ? (
          <ol className="space-y-2">
            {item.steps.map((step, index) => (
              <li key={`${step.step}:${index}`} className="flex gap-2">
                <span className="text-muted-foreground tabular-nums">
                  {index + 1}.
                </span>
                <span className="min-w-0 flex-1">{step.step}</span>
              </li>
            ))}
          </ol>
        ) : null}
        {!active && (
          <div className="mt-1">
            <AgentSpeakButton id={item.key} text={item.text} speech={speech} />
          </div>
        )}
        {item.actionable && (
          <div className="flex justify-end border-t pt-3">
            <Button
              type="button"
              size="sm"
              disabled={disabled}
              onClick={onImplement}
            >
              <Play />
              {t("agents.messages.implementPlan")}
            </Button>
          </div>
        )}
      </div>
    </section>
  );
}

function AgentSpeakButton({
  id,
  text,
  speech,
}: {
  id: string;
  text: string;
  speech: ReturnType<typeof useSpeech>;
}) {
  const { t } = useTranslation();
  const spokenText = useMemo(() => stripMarkdown(text), [text]);
  if (!spokenText) return null;
  const active = speech.activeId === id;
  const loading = active && speech.status === "loading";
  const tooLong = spokenText.length > 5_000;
  const label = active
    ? loading
      ? t("agents.messages.cancelLoadingSpeech")
      : t("agents.messages.stopReading")
    : tooLong
      ? t("agents.messages.readAloudLimit")
      : t("agents.messages.readAloud");
  return (
    <MessageActionButton
      label={label}
      disabled={!active && tooLong}
      onClick={() => void speech.play(id, spokenText)}
      icon={loading ? (
        <Loader2 className={cn("size-3.5", motionClasses.spinner)} />
      ) : active ? (
        <Square className="size-3.5" />
      ) : (
        <Volume2 className="size-3.5" />
      )}
    />
  );
}

function AgentCopyButton({
  text,
  disabled,
  subject = "response",
}: {
  text: string;
  disabled: boolean;
  subject?: "response" | "message";
}) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  return (
    <MessageActionButton
      label={
        subject === "message"
          ? copied
            ? t("agents.messages.copiedMessage")
            : t("agents.messages.copyMessage")
          : copied
            ? t("agents.messages.copiedResponse")
            : t("agents.messages.copyResponse")
      }
      icon={copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
      disabled={disabled}
      onClick={() => {
        void clipboardWriteText(text)
          .then(() => {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1_200);
          })
          .catch(() => {
            toast.error({
              title: t("agents.messages.copyFailedTitle"),
              description: t("agents.messages.copyFailedDescription"),
            });
          });
      }}
    />
  );
}

function AgentErrorNotice({ error }: { error: AgentErrorPresentation }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <div className="overflow-hidden rounded-lg bg-destructive/10 text-sm">
      <div className="flex items-start gap-2.5 px-3 py-2.5" role="alert">
        <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" />
        <p className="min-w-0 flex-1 break-words">{error.summary}</p>
        {error.details && (
          <button
            type="button"
            onClick={() => setOpen((current) => !current)}
            aria-expanded={open}
            className="flex shrink-0 items-center gap-1 text-xs font-medium text-muted-foreground motion-colors hover:text-foreground"
          >
            {t("agents.messages.details")}
            <ChevronDown
              className={cn(
                "size-3 motion-transform",
                open && "rotate-180",
              )}
            />
          </button>
        )}
      </div>
      {open && error.details && (
        <pre className="max-h-64 overflow-auto border-t bg-background/40 px-3 py-2.5 font-mono text-xs leading-5 whitespace-pre-wrap wrap-anywhere text-muted-foreground">
          {error.details}
        </pre>
      )}
    </div>
  );
}

function AgentMessage({
  message,
  rewindOptions,
  actionsDisabled,
  onRewindMessage,
  findMove,
}: {
  message: unknown;
  rewindOptions: Array<{ mode: AgentRewindMode; label: string }>;
  actionsDisabled: boolean;
  onRewindMessage: (messageId: string, mode: AgentRewindMode) => Promise<void>;
  findMove: number | null;
}) {
  const record = recordOf(message);
  if (!record) return null;
  const role = roleOf(message);
  if (role === "user") {
    return (
      <UserMessage
        content={contentOf(message)}
        messageId={
          record.overtchatRewindable !== false && typeof record.id === "string"
            ? record.id
            : null
        }
        rewindOptions={rewindOptions}
        actionsDisabled={actionsDisabled}
        onRewindMessage={onRewindMessage}
        findMove={findMove}
      />
    );
  }
  if (role === "branchSummary") {
    return <BranchSummaryMessage message={record} />;
  }
  if (role === "custom") {
    if (record.display === false) return null;
    const text = textOfContent(record.content);
    return text ? (
      <div className="flex items-start gap-2 py-1 text-sm text-muted-foreground">
        <Info className="mt-0.5 size-4 shrink-0" />
        <div className="min-w-0 flex-1 text-foreground/90">
          <Markdown>{text}</Markdown>
        </div>
      </div>
    ) : null;
  }
  return null;
}

function UserMessage({
  content,
  messageId,
  rewindOptions,
  actionsDisabled,
  onRewindMessage,
  findMove,
}: {
  content: unknown;
  messageId: string | null;
  rewindOptions: Array<{ mode: AgentRewindMode; label: string }>;
  actionsDisabled: boolean;
  onRewindMessage: (messageId: string, mode: AgentRewindMode) => Promise<void>;
  findMove: number | null;
}) {
  const { t } = useTranslation();
  // History sent ahead of the prompt folds away; the bubble holds what was typed.
  const { history, message: text } = splitAgentPromptHistory(
    textOfContent(content),
  );
  const images = Array.isArray(content)
    ? content.flatMap((part) => {
        const record = recordOf(part);
        if (record?.type !== "image" || typeof record.mimeType !== "string") {
          return [];
        }
        const src =
          typeof record.url === "string"
            ? record.url
            : typeof record.data === "string"
              ? `data:${record.mimeType};base64,${record.data}`
              : null;
        if (!src) return [];
        return [
          {
            src,
            alt:
              typeof record.filename === "string"
                ? record.filename
                : t("agents.messages.attachedImage"),
          },
        ];
      })
    : [];
  const rewindable = !!messageId && !messageId.startsWith("submission:");
  return (
    <div className="group/user relative flex flex-col items-end gap-2">
      {images.map((image, index) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={index}
          src={serverUrl(image.src)}
          alt={image.alt}
          className="max-h-64 max-w-[80%] rounded-lg border object-contain"
        />
      ))}
      {history && (
        <AgentAttachedHistory text={history} className="max-w-[80%] min-w-0" />
      )}
      {(text || images.length > 0) && (
        <div className="relative min-w-0 max-w-[80%]">
          {text && <UserMessageText text={text} findMove={findMove} />}
          {(text || rewindable) && (
            <div className="absolute right-full bottom-0 mr-1 flex items-center gap-0.5 opacity-0 motion-opacity group-hover/user:opacity-100 group-focus-within/user:opacity-100 has-[[data-popup-open]]:opacity-100 [@media(hover:none)]:opacity-100">
              {rewindable && messageId && (
                <AgentRewindMenu
                  options={rewindOptions}
                  disabled={actionsDisabled}
                  onRewind={(mode) => onRewindMessage(messageId, mode)}
                />
              )}
              {text && (
                <AgentCopyButton text={text} disabled={false} subject="message" />
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** A prompt taller than this is folded to `USER_MESSAGE_FOLDED_HEIGHT`. */
const USER_MESSAGE_FOLD_THRESHOLD = 360;
const USER_MESSAGE_FOLDED_HEIGHT = 240;

/** A prompt's text. A long one is folded so the reply stays in reach. */
function UserMessageText({
  text,
  findMove,
}: {
  text: string;
  /** The find move that selected a match in this row, if it holds one. */
  findMove: number | null;
}) {
  const { t } = useTranslation();
  const body = useRef<HTMLDivElement>(null);
  const [tall, setTall] = useState(false);
  const [expanded, setExpanded] = useState(false);
  // Find's match may sit below the fold, so the prompt opens each time a
  // match in it is stepped to, as if the reader had opened it, and closes at
  // their word.
  const [found, setFound] = useState<number | null>(null);
  if (found !== findMove) {
    setFound(findMove);
    if (findMove !== null) setExpanded(true);
  }
  // Measured before paint, so a long prompt never shows at full height first.
  useLayoutEffect(() => {
    const element = body.current;
    if (!element) return;
    // scrollHeight is the full text height whether or not it is folded.
    const measure = () =>
      setTall(element.scrollHeight > USER_MESSAGE_FOLD_THRESHOLD);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const folded = tall && !expanded;
  return (
    <div
      className="rounded-2xl bg-secondary px-4 py-2.5 text-sm text-secondary-foreground"
      data-testid="agent-user-message"
    >
      <div
        ref={body}
        data-chat-find-text=""
        className={cn(
          "whitespace-pre-wrap wrap-anywhere",
          folded &&
            "overflow-hidden [mask-image:linear-gradient(to_bottom,black_calc(100%-3rem),transparent)]",
        )}
        style={folded ? { maxHeight: USER_MESSAGE_FOLDED_HEIGHT } : undefined}
      >
        {text}
      </div>
      {tall && (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={(event) => {
            const bubble = event.currentTarget.parentElement;
            setExpanded((current) => !current);
            // Folding a prompt read from its end must not leave it above the
            // viewport.
            if (expanded) {
              requestAnimationFrame(() =>
                bubble?.scrollIntoView({ block: "nearest" }),
              );
            }
          }}
          className="mt-1.5 cursor-pointer text-xs font-medium text-muted-foreground motion-colors hover:text-foreground"
        >
          {expanded
            ? t("common.actions.showLess")
            : t("common.actions.showMore")}
        </button>
      )}
    </div>
  );
}

function Markdown({
  children,
  streaming = false,
  math = false,
}: {
  children: string;
  streaming?: boolean;
  /** Read `$...$`, `\\(...\\)` and `\\[...\\]` as formulas. */
  math?: boolean;
}) {
  const markdownLabels = useMarkdownLabels();
  return (
    <Streamdown
      translations={markdownLabels}
      className={cn(AGENT_MARKDOWN_CLASSES, streaming && "motion-stream-blocks")}
      plugins={STREAMDOWN_PLUGINS}
      remarkPlugins={math ? AGENT_REPLY_REMARK_PLUGINS : AGENT_REMARK_PLUGINS}
      allowedTags={AGENT_MARKDOWN_ALLOWED_TAGS}
      components={AGENT_MARKDOWN_COMPONENTS}
      isAnimating={streaming}
    >
      {math && streaming ? streamingMathText(children) : children}
    </Streamdown>
  );
}

function BranchSummaryMessage({ message }: { message: UnknownRecord }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const summary = typeof message.summary === "string" ? message.summary : "";
  return (
    <div className="overflow-hidden rounded-lg border bg-muted/10 text-xs">
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 px-3 py-2 text-left motion-colors hover:bg-muted/30"
      >
        <GitBranch className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1">
          <span className="block font-medium">
            {t("agents.messages.branchSummarized")}
          </span>
        </span>
        <ChevronDown
          className={cn("size-3 motion-transform", open && "rotate-180")}
        />
      </button>
      {open && summary && (
        <div className="border-t p-3 text-sm">
          <Markdown>{summary}</Markdown>
        </div>
      )}
    </div>
  );
}
