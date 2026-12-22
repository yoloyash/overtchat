"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
} from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { useFormatLocale } from "@/components/I18nProvider";
import {
  BookOpen,
  Brain,
  CalendarClock,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  Code2,
  FileSearch,
  FileText,
  Globe,
  Loader2,
  Wrench,
  Search,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { motionClasses } from "@/lib/motion";
import { cleanDomain, faviconUrl } from "@/lib/web-client";
import { CodeBlock } from "streamdown";
import {
  calendarActivityLabel,
  type CalendarToolPart,
  codeExecutionFiles,
  codeRunStatus,
  type CodeExecutionPart,
  type FetchedImage,
  type FetchUrlPart,
  gmailActivityLabel,
  type GmailToolPart,
  isCalendarToolPart,
  isCodeExecutionPart,
  isGmailToolPart,
  isReadStepPart,
  isScheduledTaskToolPart,
  isSearchFilesPart,
  isToolSettled,
  isViewSkillToolPart,
  formatMcpToolInput,
  mcpToolFailed,
  readMcpToolResult,
  readFileRangeLabel,
  readStepName,
  type ReadStepPart,
  scheduledTaskActivityLabel,
  type ScheduledTaskToolPart,
  type SearchFilesPart,
  viewSkillActivityLabel,
  type ViewSkillToolPart,
  webSearchProviderLabel,
  webSearchResults,
  type WebSearchPart,
  type WebSearchResult,
} from "@overtchat/shared";
import { parseMcpToolName } from "@overtchat/shared";
import { agentThoughtPreview } from "@overtchat/shared/agent-presentation";
import {
  DEFAULT_THINKING_STYLE,
  THINKING_VERBS,
  parseThinkingStyle,
  thinkingVerbAt,
} from "@overtchat/shared/thinking-style";
import type { DynamicToolUIPart } from "ai";
import { CodeRunFiles } from "./CodeExecutionFiles";
import { CalendarLogo } from "@/components/CalendarLogo";
import { GmailLogo } from "@/components/GmailLogo";
import { CalendarStep } from "./CalendarStep";
import { GmailStep } from "./GmailStep";
import { ScheduledTaskStep } from "./ScheduledTaskStep";
import { ThinkingContent } from "./ThinkingContent";
import { DecodedLabel, ThinkingBlob, ThinkingStar, ThinkingVerb } from "./ThinkingStatus";
import { serverUrl } from "@/lib/api-url";
import { useLocalStorage } from "@/lib/useLocalStorage";
import {
  DEFAULT_EXPAND_ACTIVITY,
  EXPAND_ACTIVITY_STORAGE_KEY,
} from "@/lib/chat/activity-expansion";
import { THINKING_STYLE_STORAGE_KEY } from "@/lib/chat/thinking-style";

type ReasoningPart = { type: "reasoning"; text: string; state?: string };
export type ActivityPart =
  | WebSearchPart
  | FetchUrlPart
  | ReadStepPart
  | SearchFilesPart
  | CodeExecutionPart
  | GmailToolPart
  | CalendarToolPart
  | ViewSkillToolPart
  | ScheduledTaskToolPart
  | DynamicToolUIPart
  | ReasoningPart;

function isWebSearch(p: ActivityPart): p is WebSearchPart {
  return p.type === "tool-web_search";
}
function isFetchUrl(p: ActivityPart): p is FetchUrlPart {
  return p.type === "tool-fetch_url";
}
function isReasoning(p: ActivityPart): p is ReasoningPart {
  return p.type === "reasoning";
}
function isMcpTool(p: ActivityPart): p is DynamicToolUIPart {
  return p.type === "dynamic-tool" && parseMcpToolName(p.toolName) !== null;
}
function isFileTool(p: ActivityPart): p is ReadStepPart | SearchFilesPart {
  return isReadStepPart(p) || isSearchFilesPart(p);
}
function isTool(
  p: ActivityPart,
): p is Exclude<ActivityPart, ReasoningPart> {
  return (
    isWebSearch(p) ||
    isFetchUrl(p) ||
    isFileTool(p) ||
    isCodeExecutionPart(p) ||
    isGmailToolPart(p) ||
    isCalendarToolPart(p) ||
    isViewSkillToolPart(p) ||
    isScheduledTaskToolPart(p) ||
    isMcpTool(p)
  );
}
/** A tool call that errored, or an MCP result its server marked as an error. */
function toolFailed(p: Exclude<ActivityPart, ReasoningPart>): boolean {
  return p.state === "output-error" || (isMcpTool(p) && mcpToolFailed(p));
}

/**
 * One run of model "work" — interleaved reasoning + web tool calls — rendered
 * as a chain-of-thought timeline: a single live status line up top, then a
 * left-rail timeline where each part is its own typed step node, in order.
 * When the run used tools, each reasoning step is a collapsed "Thought" row so
 * the tool steps can be scanned without reading the thinking. Adding a new
 * activity kind (e.g. code execution) is one new step icon + renderer;
 * nothing else moves.
 */
export function ChainOfThought({
  parts,
  active,
}: {
  parts: ActivityPart[];
  active: boolean;
}) {
  const { t } = useTranslation();
  const [expandByDefault] = useLocalStorage<boolean>(
    EXPAND_ACTIVITY_STORAGE_KEY,
    DEFAULT_EXPAND_ACTIVITY,
  );
  const [storedThinkingStyle] = useLocalStorage<string>(
    THINKING_STYLE_STORAGE_KEY,
    DEFAULT_THINKING_STYLE,
  );
  const thinkingStyle = parseThinkingStyle(storedThinkingStyle);
  // Where the wordplay verbs start, so turns do not all open alike.
  const [verbSeed] = useState(() => Math.floor(Math.random() * THINKING_VERBS.length));
  // A click wins; until then the device preference decides, live.
  const [toggled, setToggled] = useState<boolean | null>(null);
  const open = toggled ?? expandByDefault;
  const [duration, setDuration] = useState(0);
  const startedAtRef = useRef<number | null>(null);
  const settledRef = useRef(false);

  useEffect(() => {
    if (active) {
      if (startedAtRef.current == null) startedAtRef.current = Date.now();
      settledRef.current = false;
      const tick = () => {
        if (startedAtRef.current != null) {
          setDuration(Math.floor((Date.now() - startedAtRef.current) / 1000));
        }
      };
      tick();
      const id = window.setInterval(tick, 1000);
      return () => window.clearInterval(id);
    }
    if (startedAtRef.current != null && !settledRef.current) {
      settledRef.current = true;
      setDuration(
        Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000)),
      );
    }
  }, [active]);

  const lastTool = [...parts].reverse().find(isTool);
  // Reasoning stays inline when it is all the run did.
  const collapseThoughts = lastTool !== undefined;
  // Keyed by position in `parts`, so dropping an empty thought never shifts
  // another step's open state onto its neighbour.
  const steps = parts
    .map((part, index) => ({ part, index }))
    .filter(
      ({ part }) =>
        !isReasoning(part) ||
        part.text.trim() !== "" ||
        part.state === "streaming",
    );
  const lastToolFailed = lastTool !== undefined && toolFailed(lastTool);
  const last = parts[parts.length - 1];

  const StatusIcon: StepIcon = active
    ? Loader2
    : lastToolFailed
      ? CircleAlert
      : lastTool
        ? isFileTool(lastTool)
          ? FileText
          : isCodeExecutionPart(lastTool)
            ? Code2
            : isGmailToolPart(lastTool)
              ? GmailLogo
              : isCalendarToolPart(lastTool)
                ? CalendarLogo
                : isViewSkillToolPart(lastTool)
                  ? BookOpen
                  : isScheduledTaskToolPart(lastTool)
                    ? CalendarClock
                    : Globe
        : Brain;
  const label = active ? activeLabel(last, t) : settledLabel(parts, duration, t);
  const toolActive = last !== undefined && isTool(last);
  // Wordplay only renames thinking; a tool keeps its real description.
  const verbLive = active && thinkingStyle === "words" && !toolActive;
  // Each new stretch of thinking opens with the next verb.
  const verbStart = verbSeed + parts.filter(isReasoning).length;
  const settledVerb =
    !active && thinkingStyle === "words" && lastTool === undefined && duration > 0
      ? t("chat.activity.verbSettledForSeconds", {
          verb: t(`chat.activity.verbs.${thinkingVerbAt(duration * 1000, verbSeed)}.settled`),
          duration,
        })
      : null;
  const shimmer = active && (thinkingStyle === "plain" || thinkingStyle === "words");

  return (
    <div className="text-xs">
      {/* Live status line — the only thing visible when collapsed. */}
      <button
        type="button"
        onClick={() => setToggled(!open)}
        aria-expanded={open}
        className="group/cot flex w-full items-center gap-2 py-1 text-left text-muted-foreground motion-colors hover:text-foreground"
      >
        {active && thinkingStyle === "words" ? (
          <ThinkingStar active />
        ) : active && thinkingStyle === "blob" ? (
          <ThinkingBlob motion={toolActive ? "tool" : "think"} />
        ) : active && thinkingStyle === "decode" ? null : settledVerb ? (
          <ThinkingStar active={false} />
        ) : (
          <StatusIcon
            className={cn("size-4 shrink-0", active && motionClasses.spinner)}
          />
        )}
        {verbLive ? (
          <ThinkingVerb
            key={verbStart}
            seed={verbStart}
            className={cn("font-medium text-foreground", motionClasses.shimmer)}
          />
        ) : active && thinkingStyle === "decode" ? (
          <DecodedLabel text={label} className="text-foreground" />
        ) : (
          <span
            className={cn(
              "min-w-0 truncate font-medium text-foreground",
              shimmer && motionClasses.shimmer,
            )}
          >
            {settledVerb ?? label}
          </span>
        )}
        <ChevronDown
          className={cn(
            "size-3.5 shrink-0 text-muted-foreground/60 motion-transform",
            open && "rotate-180",
          )}
        />
      </button>

      {/* Timeline — typed step nodes on a left rail, in original order. */}
      <div
        inert={!open}
        className={cn(
          "grid",
          motionClasses.collapse,
          open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
        )}
      >
        <div className="overflow-hidden">
          <div className="pt-1">
            {steps.map(({ part, index }, i) => (
              <Step
                key={index}
                part={part}
                isLast={i === steps.length - 1}
                collapseThoughts={collapseThoughts}
                expandByDefault={expandByDefault}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/** A line icon, or a connector's own mark. */
type StepIcon = ComponentType<{ className?: string }>;

/** A single timeline node: left rail (icon + connector) + the step's content. */
function Step({
  part,
  isLast,
  collapseThoughts,
  expandByDefault,
}: {
  part: ActivityPart;
  isLast: boolean;
  collapseThoughts: boolean;
  expandByDefault: boolean;
}) {
  const icon: StepIcon =
    isTool(part) && toolFailed(part)
      ? CircleAlert
      : isWebSearch(part)
        ? Search
        : isFetchUrl(part)
          ? Globe
          : isReadStepPart(part)
            ? FileText
            : isSearchFilesPart(part)
              ? FileSearch
              : isCodeExecutionPart(part)
                ? Code2
                : isGmailToolPart(part)
                  ? GmailLogo
                  : isCalendarToolPart(part)
                    ? CalendarLogo
                    : isViewSkillToolPart(part)
                      ? BookOpen
                      : isScheduledTaskToolPart(part)
                        ? CalendarClock
                        : isMcpTool(part)
                        ? Wrench
                        : Brain;

  return (
    <div className="flex gap-2.5">
      <Rail icon={icon} isLast={isLast} />
      <div className="min-w-0 flex-1 pb-3">
        {isWebSearch(part) ? (
          <SearchStep part={part} />
        ) : isFetchUrl(part) ? (
          <FetchStep part={part} />
        ) : isReadStepPart(part) ? (
          <ReadFileStep part={part} />
        ) : isSearchFilesPart(part) ? (
          <SearchFilesStep part={part} />
        ) : isCodeExecutionPart(part) ? (
          <CodeStep part={part} />
        ) : isGmailToolPart(part) ? (
          <GmailStep part={part} />
        ) : isCalendarToolPart(part) ? (
          <CalendarStep part={part} />
        ) : isViewSkillToolPart(part) ? (
          <SkillStep part={part} />
        ) : isScheduledTaskToolPart(part) ? (
          <ScheduledTaskStep part={part} />
        ) : isMcpTool(part) ? (
          <McpStep part={part} expandByDefault={expandByDefault} />
        ) : isReasoning(part) ? (
          collapseThoughts ? (
            <ThoughtStep part={part} expandByDefault={expandByDefault} />
          ) : (
            <ThinkingContent content={part.text} />
          )
        ) : null}
      </div>
    </div>
  );
}

/** A reasoning step among tool steps: one line until opened. */
function ThoughtStep({
  part,
  expandByDefault,
}: {
  part: ReasoningPart;
  expandByDefault: boolean;
}) {
  const { t } = useTranslation();
  const [toggled, setToggled] = useState<boolean | null>(null);
  const open = toggled ?? expandByDefault;
  const live = part.state === "streaming";
  const preview = agentThoughtPreview(part.text);

  return (
    <div>
      <button
        type="button"
        onClick={() => setToggled(!open)}
        aria-expanded={open}
        className="group/thought flex w-full items-center gap-2 text-left text-muted-foreground motion-colors hover:text-foreground"
      >
        <span className="flex min-w-0 flex-1 items-baseline gap-2">
          <span
            className={cn(
              "shrink-0 font-medium text-foreground",
              live && motionClasses.shimmer,
            )}
          >
            {live ? t("chat.activity.thinking") : t("chat.activity.thought")}
          </span>{" "}
          {!open && preview && (
            <span className="min-w-0 truncate">{preview}</span>
          )}
        </span>
        <ChevronRight
          className={cn(
            "size-3 shrink-0 text-muted-foreground/60 motion-transform",
            open && "rotate-90",
          )}
        />
      </button>
      {open && (
        <div className="pt-1.5">
          <ThinkingContent content={part.text} />
        </div>
      )}
    </div>
  );
}

/** A model reading a skill's instructions before using it. */
function SkillStep({ part }: { part: ViewSkillToolPart }) {
  const { t } = useTranslation();
  const settled = isToolSettled(part);
  return (
    <div className="space-y-1.5">
      <span className="block font-medium text-foreground">
        {viewSkillActivityLabel(part, !settled, t)}
      </span>
      {part.state === "output-error" && (
        <p className="text-destructive">{part.errorText}</p>
      )}
      {part.state === "output-available" && typeof part.output === "string" &&
        part.output.startsWith("Error:") && (
          <p className="text-muted-foreground">{part.output.slice(7)}</p>
        )}
    </div>
  );
}

/** An MCP call: one line until opened, then what was sent and what came back. */
function McpStep({
  part,
  expandByDefault,
}: {
  part: DynamicToolUIPart;
  expandByDefault: boolean;
}) {
  const { t } = useTranslation();
  const [toggled, setToggled] = useState<boolean | null>(null);
  const open = toggled ?? expandByDefault;
  const parsed = parseMcpToolName(part.toolName);
  const title = part.title ?? parsed?.toolName ?? part.toolName;
  const server = parsed?.serverName ?? "MCP";
  const running = !["output-available", "output-error", "output-denied"].includes(
    part.state,
  );

  return (
    <div className="space-y-1.5">
      <button
        type="button"
        onClick={() => setToggled(!open)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 text-left text-muted-foreground motion-colors hover:text-foreground"
      >
        <span className="min-w-0 flex-1 truncate font-medium text-foreground">
          {server} · {title}
        </span>
        <span className="shrink-0">
          {running
            ? t("chat.activity.running")
            : mcpToolFailed(part)
              ? t("chat.activity.failed")
              : t("chat.activity.done")}
        </span>
        <ChevronRight
          className={cn(
            "size-3 shrink-0 text-muted-foreground/60 motion-transform",
            open && "rotate-90",
          )}
        />
      </button>
      {part.state === "output-error" && (
        <p className="text-destructive">{part.errorText}</p>
      )}
      {open && <McpDetails part={part} name={`${server} · ${title}`} />}
    </div>
  );
}

function McpDetails({ part, name }: { part: DynamicToolUIPart; name: string }) {
  const { t } = useTranslation();
  const input = useMemo(() => formatMcpToolInput(part.input), [part.input]);
  const output = part.state === "output-available" ? part.output : undefined;
  const result = useMemo(() => readMcpToolResult(output), [output]);
  return (
    <>
      {input && <ToolValue label={t("chat.activity.input")} text={input} />}
      {result.text && <ToolValue label={t("chat.activity.output")} text={result.text} />}
      {result.images.map((image, index) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={index}
          src={`data:${image.mimeType};base64,${image.data}`}
          alt={name}
          className="max-h-64 max-w-full rounded-lg border object-contain"
        />
      ))}
    </>
  );
}

/** Characters of a payload shown before the reader asks for all of it. */
const TOOL_VALUE_PREVIEW = 20_000;

/** The start of a long payload, never ending on half a character. */
function previewOf(text: string): string {
  const last = text.charCodeAt(TOOL_VALUE_PREVIEW - 1);
  const end = last >= 0xd800 && last <= 0xdbff ? TOOL_VALUE_PREVIEW - 1 : TOOL_VALUE_PREVIEW;
  return `${text.slice(0, end)}…`;
}

function ToolValue({ label, text }: { label: string; text: string }) {
  const { t } = useTranslation();
  const locale = useFormatLocale();
  const [all, setAll] = useState(false);
  const cut = !all && text.length > TOOL_VALUE_PREVIEW;
  return (
    <div className="rounded-lg border bg-background/40 px-2.5 py-2">
      <p className="mb-1 text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
        {label}
      </p>
      <pre
        tabIndex={0}
        aria-label={label}
        className="max-h-72 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] leading-4 text-foreground"
      >
        {cut ? previewOf(text) : text}
      </pre>
      {cut && (
        <button
          type="button"
          onClick={() => setAll(true)}
          className="mt-1.5 cursor-pointer text-xs font-medium text-muted-foreground motion-colors hover:text-foreground"
        >
          {t("chat.activity.showAllCharacters", {
            formattedCount: text.length.toLocaleString(locale),
          })}
        </button>
      )}
    </div>
  );
}

/** Left gutter: the step's icon with a connecting line down to the next node. */
function Rail({ icon: Icon, isLast }: { icon: StepIcon; isLast: boolean }) {
  return (
    <div className="flex flex-col items-center">
      <div className="flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <Icon className="size-3" />
      </div>
      {!isLast && <div className="mt-1 w-px flex-1 bg-border" />}
    </div>
  );
}

function SearchStep({ part }: { part: WebSearchPart }) {
  const { t } = useTranslation();
  const query = part.input?.query?.trim();
  const results = webSearchResults(part.output);
  const provider = webSearchProviderLabel(part.output, t);
  const hasAnswer =
    part.output !== undefined &&
    !Array.isArray(part.output) &&
    Boolean(part.output.answer);

  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 truncate font-medium text-foreground">
          {query || t("common.states.searching")}
        </span>
        {part.state === "output-available" && (
          <span className="shrink-0 text-muted-foreground">
            {results.length > 0
              ? t("chat.activity.results", { count: results.length })
              : hasAnswer
                ? t("chat.activity.answer")
                : t("chat.activity.noResults")}
            {provider ? ` · ${provider}` : ""}
          </span>
        )}
      </div>

      {part.state === "output-error" ? (
        <p className="text-destructive">{part.errorText}</p>
      ) : results.length === 0 ? null : (
        <ul className="max-h-48 divide-y divide-border overflow-y-auto rounded-lg border bg-background/40">
          {results.map((r, i) => (
            <ResultRow key={i} result={r} />
          ))}
        </ul>
      )}
    </div>
  );
}

function ResultRow({ result }: { result: WebSearchResult }) {
  const domain = cleanDomain(result.link);
  return (
    <li>
      <a
        href={result.link}
        target="_blank"
        rel="noreferrer"
        className="flex items-center gap-2.5 px-2.5 py-2 motion-colors hover:bg-accent/60"
      >
        <Favicon domain={domain} className="size-4 shrink-0 rounded-sm" />
        <span className="min-w-0 flex-1 truncate text-foreground">
          {result.title}
        </span>
        <span className="shrink-0 text-muted-foreground">{domain}</span>
      </a>
    </li>
  );
}

function FetchStep({ part }: { part: FetchUrlPart }) {
  const { t } = useTranslation();
  const locale = useFormatLocale();
  const url = part.input?.url;
  const domain = url ? cleanDomain(url) : "";
  const running = !isToolSettled(part);
  const page = part.output;

  if (part.state === "output-error") {
    return (
      <div className="space-y-1.5">
        <div className="font-medium text-foreground">
          {domain
            ? t("chat.activity.readDomain", { domain })
            : t("chat.activity.readPage")}
        </div>
        <p className="text-destructive">{part.errorText}</p>
      </div>
    );
  }

  if (isFetchedImage(page)) {
    return (
      <a
        href={page.url}
        target="_blank"
        rel="noreferrer"
        className="flex items-center gap-2.5 rounded-lg border bg-background/40 p-2 motion-colors hover:bg-accent/60"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={serverUrl(page.uploadUrl)}
          alt=""
          loading="lazy"
          className="size-12 shrink-0 rounded-md bg-muted object-cover"
        />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium text-foreground">
            {page.filename}
          </span>
          <span className="block truncate text-muted-foreground">
            {cleanDomain(page.url)}
          </span>
        </span>
        <span className="shrink-0 text-muted-foreground">
          {t("chat.activity.image")}
        </span>
      </a>
    );
  }

  return (
    <a
      href={page?.url ?? url ?? "#"}
      target="_blank"
      rel="noreferrer"
      className="flex items-center gap-2.5 rounded-lg border bg-background/40 px-2.5 py-2 motion-colors hover:bg-accent/60"
    >
      {running ? (
        <Loader2 className={cn("size-4 shrink-0 text-muted-foreground", motionClasses.spinner)} />
      ) : (
        <Favicon domain={domain} className="size-4 shrink-0 rounded-sm" />
      )}
      <span className="min-w-0 flex-1 truncate text-foreground">
        {page?.title ?? (running ? t("chat.activity.readingEllipsis") : domain)}
      </span>
      {page && (
        <span className="shrink-0 text-muted-foreground">
          {t("chat.activity.wordCount", {
            count: page.wordCount.toLocaleString(locale),
          })}
        </span>
      )}
    </a>
  );
}

function ReadFileStep({ part }: { part: ReadStepPart }) {
  const { t } = useTranslation();
  const output = part.output;
  const name = readStepName(part) ?? t("chat.activity.fileFallback");
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 truncate font-medium text-foreground">
          {name}
        </span>
        <span className="shrink-0 text-muted-foreground">
          {part.state === "output-error"
            ? t("chat.activity.failed")
            : output
              ? readFileRangeLabel(output, t)
              : t("chat.activity.readingEllipsis")}
        </span>
      </div>
      {part.state === "output-error" && (
        <p className="text-destructive">{part.errorText}</p>
      )}
    </div>
  );
}

function SearchFilesStep({ part }: { part: SearchFilesPart }) {
  const { t } = useTranslation();
  const locale = useFormatLocale();
  const query = part.input?.query?.trim();
  const output = part.output;
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 truncate font-medium text-foreground">
          {query || t("chat.activity.searchingFilesEllipsis")}
        </span>
        {output && (
          <span className="shrink-0 text-muted-foreground">
            {output.totalMatches === 0
              ? t("chat.activity.noMatches")
              : t("chat.activity.matches", {
                  count: output.totalMatches,
                  formattedCount: output.totalMatches.toLocaleString(locale),
                })}
          </span>
        )}
      </div>
      {part.state === "output-error" ? (
        <p className="text-destructive">{part.errorText}</p>
      ) : output && output.matches.length > 0 ? (
        <ul className="max-h-48 divide-y divide-border overflow-y-auto rounded-lg border bg-background/40">
          {output.matches.map((match, i) => (
            <li key={i} className="space-y-0.5 px-2.5 py-2">
              <span className="block truncate font-medium text-foreground">
                {match.file}
              </span>
              <span className="line-clamp-2 text-muted-foreground">
                {match.snippet}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

// CodeBlock draws its own frame; inside a step, the step's card replaces it.
const STEP_CODE_BLOCK = [
  "[&_[data-streamdown=code-block-header]]:hidden",
  "[&_[data-streamdown=code-block]]:my-0 [&_[data-streamdown=code-block]]:gap-0 [&_[data-streamdown=code-block]]:border-0 [&_[data-streamdown=code-block]]:bg-transparent [&_[data-streamdown=code-block]]:p-0",
  "[&_[data-streamdown=code-block-body]]:border-0 [&_[data-streamdown=code-block-body]]:bg-transparent [&_[data-streamdown=code-block-body]]:p-0 [&_[data-streamdown=code-block-body]]:text-[11px]",
].join(" ");

function CodeStep({ part }: { part: CodeExecutionPart }) {
  const { t } = useTranslation();
  const output = part.output;
  const code = part.input?.code ?? "";
  const files = codeExecutionFiles(part);
  return (
    <div className="space-y-1.5" data-code-run="">
      <div className="flex items-baseline justify-between gap-3">
        {/* eslint-disable-next-line i18next/no-literal-string -- Programming language name */}
        <span className="font-medium text-foreground">Python</span>
        <span className="shrink-0 text-muted-foreground">{codeRunStatus(part, t)}</span>
      </div>
      {code && (
        <div className={cn("max-h-64 overflow-auto rounded-lg border bg-background/40 px-2.5 py-2", STEP_CODE_BLOCK)}>
          <CodeBlock code={code} language="python" isIncomplete={part.state === "input-streaming"} />
        </div>
      )}
      {part.state === "output-error" && (
        <p className="text-destructive">{part.errorText}</p>
      )}
      {output?.stdout && (
        <RunOutput
          label={
            output.stdoutTruncated
              ? t("chat.activity.outputTruncated")
              : t("chat.activity.output")
          }
          text={output.stdout}
        />
      )}
      {output?.stderr && (
        <RunOutput
          label={
            output.stderrTruncated
              ? t("chat.activity.errorsTruncated")
              : t("chat.activity.errors")
          }
          text={output.stderr}
        />
      )}
      {files.length > 0 && <CodeRunFiles files={files} />}
    </div>
  );
}

function RunOutput({
  label,
  text,
}: {
  label: string;
  text: string;
}) {
  return (
    <div className="rounded-lg border bg-background/40 px-2.5 py-2">
      <p className="mb-1 text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
        {label}
      </p>
      <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] leading-4 text-foreground">
        {text}
      </pre>
    </div>
  );
}

function isFetchedImage(value: unknown): value is FetchedImage {
  return (
    Boolean(value && typeof value === "object") &&
    (value as Partial<FetchedImage>).kind === "image"
  );
}

/**
 * A domain favicon with a fallback chain: Google's favicon service →
 * DuckDuckGo → a globe glyph. Both services 404 on unknown domains, so the
 * client-side fallback is required, not optional.
 */
function Favicon({
  domain,
  className,
}: {
  domain: string;
  className?: string;
}) {
  const [idx, setIdx] = useState(0);
  const sources = useMemo(
    () => [
      faviconUrl(domain, 64),
      `https://icons.duckduckgo.com/ip3/${domain}.ico`,
    ],
    [domain],
  );

  if (idx >= sources.length) {
    return (
      <Globe
        className={cn("bg-background p-0.5 text-muted-foreground", className)}
      />
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={sources[idx]}
      alt=""
      loading="lazy"
      onError={() => setIdx((i) => i + 1)}
      className={cn("bg-background object-contain", className)}
    />
  );
}

function activeLabel(last: ActivityPart | undefined, t: TFunction): string {
  if (!last) return t("common.states.working");
  if (last.type === "tool-web_search") {
    const query = last.input?.query?.trim();
    return query
      ? t("chat.activity.searchingQuery", { query })
      : t("chat.activity.searchingWeb");
  }
  if (last.type === "tool-fetch_url") {
    const url = last.input?.url;
    return url
      ? t("chat.activity.readingDomain", { domain: cleanDomain(url) })
      : t("chat.activity.readingPage");
  }
  if (isReadStepPart(last)) {
    const file = readStepName(last);
    return file
      ? t("chat.activity.readingNamedFile", { file })
      : t("chat.activity.readingFile");
  }
  if (isSearchFilesPart(last)) {
    const query = last.input?.query?.trim();
    return query
      ? t("chat.activity.searchingFilesQuery", { query })
      : t("chat.activity.searchingFilesEllipsis");
  }
  if (isCodeExecutionPart(last)) return t("chat.activity.runningCode");
  if (isGmailToolPart(last)) return gmailActivityLabel(last, true, t);
  if (isCalendarToolPart(last)) return calendarActivityLabel(last, true, t);
  if (isViewSkillToolPart(last)) return viewSkillActivityLabel(last, true, t);
  if (isScheduledTaskToolPart(last)) {
    return scheduledTaskActivityLabel(last, true, t);
  }
  if (isMcpTool(last)) {
    const parsed = parseMcpToolName(last.toolName);
    return parsed
      ? t("chat.activity.runningMcpServerTool", {
          server: parsed.serverName,
          tool: parsed.toolName,
        })
      : t("chat.activity.runningMcpTool");
  }
  return t("chat.activity.thinking");
}

function settledLabel(
  parts: ActivityPart[],
  duration: number,
  t: TFunction,
): string {
  const lastTool = [...parts].reverse().find(isTool);
  if (lastTool?.type === "tool-web_search") {
    if (lastTool.state === "output-error") return t("chat.activity.webSearchFailed");
    if (lastTool.state === "output-available") return t("chat.activity.searchedWeb");
    return t("chat.activity.webSearchIncomplete");
  }
  if (lastTool?.type === "tool-fetch_url") {
    if (lastTool.state === "output-error") return t("chat.activity.pageFetchFailed");
    if (lastTool.state === "output-available") {
      return isFetchedImage(lastTool.output)
        ? t("chat.activity.viewedImage")
        : t("chat.activity.readPage");
    }
    return t("chat.activity.pageFetchIncomplete");
  }
  if (lastTool && isReadStepPart(lastTool)) {
    if (lastTool.state === "output-error") return t("chat.activity.fileReadFailed");
    if (lastTool.state === "output-available") {
      const file = readStepName(lastTool);
      return file
        ? t("chat.activity.readNamedFile", { file })
        : t("chat.activity.readFile");
    }
    return t("chat.activity.fileReadIncomplete");
  }
  if (lastTool && isSearchFilesPart(lastTool)) {
    if (lastTool.state === "output-error") return t("chat.activity.fileSearchFailed");
    if (lastTool.state === "output-available") return t("chat.activity.searchedFiles");
    return t("chat.activity.fileSearchIncomplete");
  }
  if (lastTool && isCodeExecutionPart(lastTool)) {
    if (lastTool.state === "output-error") return t("chat.activity.codeRunFailed");
    if (lastTool.state !== "output-available") return t("chat.activity.codeRunIncomplete");
    const ok = lastTool.output?.exitCode === 0;
    // Run files show inside the steps, so the summary says they are there.
    const files = parts.filter(isCodeExecutionPart).flatMap(codeExecutionFiles).length;
    if (files > 0) {
      return ok
        ? t("chat.activity.ranCodeWithFiles", { count: files })
        : t("chat.activity.codeEndedWithErrorWithFiles", { count: files });
    }
    return ok ? t("chat.activity.ranCode") : t("chat.activity.codeEndedWithError");
  }
  if (lastTool && isGmailToolPart(lastTool)) {
    return gmailActivityLabel(lastTool, false, t);
  }
  if (lastTool && isCalendarToolPart(lastTool)) {
    return calendarActivityLabel(lastTool, false, t);
  }
  if (lastTool && isViewSkillToolPart(lastTool)) {
    return viewSkillActivityLabel(lastTool, false, t);
  }
  if (lastTool && isScheduledTaskToolPart(lastTool)) {
    return scheduledTaskActivityLabel(lastTool, false, t);
  }
  if (lastTool && isMcpTool(lastTool)) {
    const parsed = parseMcpToolName(lastTool.toolName);
    const label = parsed ? `${parsed.serverName} · ${parsed.toolName}` : null;
    if (mcpToolFailed(lastTool)) {
      return label
        ? t("chat.activity.mcpNamedFailed", { label })
        : t("chat.activity.mcpToolFailed");
    }
    if (lastTool.state === "output-available") {
      return label
        ? t("chat.activity.mcpNamedUsed", { label })
        : t("chat.activity.mcpToolUsed");
    }
    return label
      ? t("chat.activity.mcpNamedIncomplete", { label })
      : t("chat.activity.mcpToolIncomplete");
  }
  return duration > 0
    ? t("chat.activity.thoughtForSeconds", { duration })
    : t("chat.activity.thoughts");
}
