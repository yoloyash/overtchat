"use client";

import { createContext, useContext, useEffect, useId, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, ArrowUp, Check, MessageCircle, Paperclip, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  MAX_QUESTION_FILES,
  MAX_QUESTION_TEXT,
  questionAnswerErrorKey,
  questionAnswerRows,
  questionDraftValue,
  questionFileLimit,
  updateQuestionFiles,
  toggleQuestionChoice,
  validQuestionValue,
  type QuestionDraftValue,
  type QuestionField,
  type QuestionFile,
  type QuestionInput,
  type QuestionResponse,
  type QuestionToolPart,
} from "@overtchat/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ErrorNotice } from "@/components/ui/error-notice";
import { apiUrl } from "@/lib/api-url";
import { isSupportedAttachment } from "@/lib/chat/attachments";
import { uploadChatAttachment } from "./useChatAttachments";

export const ChatQuestionsContext = createContext<{ chatId: string; files: readonly QuestionFile[] } | null>(null);

export function QuestionCard({ part, streamId, imagesAllowed }: {
  part: QuestionToolPart;
  streamId?: string;
  imagesAllowed: boolean;
}) {
  const { t, i18n } = useTranslation();
  const chat = useContext(ChatQuestionsContext);
  const output = part.output;
  const ready = part.state === "input-available" && chat && streamId && part.input;
  if (part.state === "input-streaming") return null;
  if (output?.status === "answered" && part.input) {
    const rows = questionAnswerRows(part.input, output, {
      yes: t("chat.questions.yes"), no: t("chat.questions.no"), locale: i18n.resolvedLanguage,
    });
    return (
      <section className="overflow-hidden rounded-xl border bg-card" aria-label={t("chat.questions.answered")}>
        <div className="flex items-center gap-2 border-b bg-muted/40 px-4 py-2 text-sm font-medium">
          <Check className="size-4" aria-hidden="true" /> {t("chat.questions.answered")}
        </div>
        <dl className="divide-y px-4">
          {rows.map((row) => (
            <div key={row.key} className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-3 py-2 text-sm">
              <dt className="break-words text-muted-foreground">{row.label}</dt>
              <dd className="break-words font-medium">{row.value}</dd>
            </div>
          ))}
        </dl>
      </section>
    );
  }
  if (ready) return <QuestionEditor
    key={`${streamId}:${part.toolCallId}`} input={ready} chat={chat} streamId={streamId}
    toolCallId={part.toolCallId} imagesAllowed={imagesAllowed}
  />;
  return (
    <p className="rounded-lg border px-4 py-2 text-sm text-muted-foreground">
      {t(output?.status === "skipped" ? "chat.questions.skipped"
        : output?.status === "expired" ? "chat.questions.expired" : "chat.questions.closed")}
    </p>
  );
}

function QuestionEditor({ input, chat, streamId, toolCallId, imagesAllowed }: {
  input: QuestionInput;
  chat: { chatId: string; files: readonly QuestionFile[] };
  streamId: string;
  toolCallId: string;
  imagesAllowed: boolean;
}) {
  const { t } = useTranslation();
  const titleId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const [step, setStep] = useState(0);
  const moved = useRef(false);
  const [draft, setDraft] = useState<QuestionDraftValue[][]>(() => input.questions.map(({ fields }) => fields.map(() => null)));
  const [uploads, setUploads] = useState<QuestionFile[]>([]);
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);
  const [closed, setClosed] = useState(false);
  const [error, setError] = useState<string>();
  const question = input.questions[step];
  const previous = input.questions[step - 1];
  const next = input.questions[step + 1];
  const answers = draft.map((row) => row.map(questionDraftValue));
  const stepComplete = question.fields.every((field, position) => validQuestionValue(field, answers[step][position]));
  const busy = sending || uploading || closed;

  useEffect(() => {
    if (moved.current) heading.current?.focus();
  }, [step]);

  function move(index: number) {
    moved.current = true;
    setError(undefined);
    setStep(index);
  }

  function change(position: number, value: QuestionDraftValue) {
    setDraft((current) => current.map((row, index) =>
      index === step ? row.map((item, field) => field === position ? value : item) : row,
    ));
  }

  function addFiles(position: number, added: QuestionFile[]) {
    const field = question.fields[position];
    const current = answers[step][position];
    const urls = updateQuestionFiles(field, current && typeof current === "object" && "uploads" in current ? current.uploads : [], added);
    const allUrls = new Set(answers.flatMap((row, rowIndex) => row.flatMap((value, fieldIndex) => {
      if (rowIndex === step && fieldIndex === position) return urls;
      return value && typeof value === "object" && "uploads" in value ? value.uploads : [];
    })));
    if (urls.length > questionFileLimit(field) || allUrls.size > MAX_QUESTION_FILES) {
      setError(t("chat.questions.fileLimit", { max: Math.min(questionFileLimit(field), MAX_QUESTION_FILES) }));
      return;
    }
    setError(undefined);
    setUploads((files) => [...files, ...added]);
    change(position, { uploads: urls });
  }

  async function upload(position: number, files: File[]) {
    if (!files.length || busy) return;
    if (files.length > questionFileLimit(question.fields[position])) {
      setError(t("chat.questions.fileLimit", { max: questionFileLimit(question.fields[position]) }));
      return;
    }
    if (files.some((file) => !isSupportedAttachment(file) || (!imagesAllowed && file.type.startsWith("image/")))) {
      setError(t("chat.questions.fileType"));
      return;
    }
    setUploading(true);
    setError(undefined);
    try {
      addFiles(position, await Promise.all(files.map(async (file) => {
        const result = await uploadChatAttachment(file);
        return { url: result.url, filename: result.filename ?? file.name, mediaType: result.mediaType };
      })));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : t("chat.questions.uploadFailed"));
    } finally {
      setUploading(false);
    }
  }

  async function send(response: QuestionResponse) {
    if (busy) return;
    setSending(true);
    setError(undefined);
    try {
      const result = await fetch(apiUrl(`/api/chat/${encodeURIComponent(chat.chatId)}/questions`), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ streamId, toolCallId, response }),
      });
      if (result.ok) setClosed(true);
      else {
        const key = questionAnswerErrorKey(await result.json().catch(() => null));
        if (key === "chat.questions.closed") setClosed(true);
        setError(t(key));
      }
    } catch {
      setError(t("chat.questions.failed"));
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="overflow-hidden rounded-xl border bg-card shadow-sm" aria-labelledby={titleId} aria-busy={sending || uploading}>
      <div className="flex items-center gap-2 border-b px-4 py-2 text-xs">
        <MessageCircle className="size-4 text-muted-foreground" aria-hidden="true" />
        <span className="font-medium">{t("chat.questions.title")}</span>
        {input.questions.length > 1 && <span className="ml-auto text-muted-foreground">
          {t("chat.questions.progress", { current: step + 1, total: input.questions.length })}
        </span>}
      </div>
      <form onSubmit={(event) => {
        event.preventDefault();
        if (busy || !stepComplete) return;
        if (next) move(step + 1);
        else void send({ status: "answered", answers });
      }}>
        <div className="space-y-3 px-4 pt-3 pb-4">
          <div>
            <h3 ref={heading} id={titleId} tabIndex={-1} className="text-base leading-snug font-semibold break-words outline-none">{question.title}</h3>
            {question.description && <p className="mt-1 text-sm break-words text-muted-foreground">{question.description}</p>}
          </div>
          <fieldset disabled={busy} className="space-y-3">
            {question.fields.map((field, position) => (
              <QuestionControl key={`${step}-${position}`} field={field} value={draft[step][position]}
                showLabel={question.fields.length > 1 || field.type !== "select" && field.type !== "multiselect" && field.type !== "boolean"}
                onChange={(value) => change(position, value)} uploads={uploads}
                existingFiles={chat.files.filter((file) => imagesAllowed || !file.mediaType.startsWith("image/"))}
                onUpload={(files) => void upload(position, files)}
                onAddFile={(file) => addFiles(position, [file])}
              />
            ))}
          </fieldset>
          {error && <ErrorNotice message={error} />}
          {(sending || closed && !error || uploading) && <p role="status" className="text-xs text-muted-foreground">
            {t(uploading ? "chat.questions.uploading" : "chat.questions.sending")}
          </p>}
        </div>
        {(previous || next) && <div className="mx-4 grid grid-cols-2 gap-3 border-t py-2">
          {previous && <div className={next ? "" : "col-span-2"}>
            <span className="text-xs text-muted-foreground">{t("chat.questions.previousQuestion")}</span>
            <p className="text-xs break-words">{previous.title}</p>
          </div>}
          {next && <div className={previous ? "text-right" : "col-span-2"}>
            <span className="text-xs text-muted-foreground">{t("chat.questions.nextQuestion")}</span>
            <p className="text-xs break-words">{next.title}</p>
          </div>}
        </div>}
        <div className="flex flex-wrap items-center gap-1 px-4 pb-3">
          {previous && <Button type="button" variant="ghost" disabled={busy} onClick={() => move(step - 1)}>
            <ArrowLeft aria-hidden="true" /> {t("chat.questions.back")}
          </Button>}
          <Button type="button" variant="ghost" className="ml-auto text-muted-foreground" disabled={busy}
            onClick={() => void send({ status: "skipped" })}>{t("chat.questions.skip")}</Button>
          <Button type="submit" disabled={busy || !stepComplete}>
            {t(next ? "chat.questions.next" : previous ? "chat.questions.sendAll" : "chat.questions.send")}
            {next ? <ArrowRight aria-hidden="true" /> : <ArrowUp aria-hidden="true" />}
          </Button>
        </div>
      </form>
    </section>
  );
}

function QuestionControl({ field, value, showLabel, uploads, existingFiles, onChange, onUpload, onAddFile }: {
  field: QuestionField;
  value: QuestionDraftValue;
  showLabel: boolean;
  uploads: readonly QuestionFile[];
  existingFiles: readonly QuestionFile[];
  onChange: (value: QuestionDraftValue) => void;
  onUpload: (files: File[]) => void;
  onAddFile: (file: QuestionFile) => void;
}) {
  const { t } = useTranslation();
  const name = useId();
  const label = `${field.label}${field.optional ? ` (${t("chat.questions.optional")})` : ""}`;
  const description = field.description && <p className="text-xs text-muted-foreground">{field.description}</p>;
  if (field.type === "select" || field.type === "multiselect" || field.type === "boolean") {
    const selection = value && typeof value === "object" && "choices" in value ? value : null;
    const options = field.type === "boolean"
      ? [{ label: t("chat.questions.yes"), description: undefined }, { label: t("chat.questions.no"), description: undefined }]
      : field.options ?? [];
    const checked = (index: number) => field.type === "boolean" ? value === (index === 0) : selection?.choices.includes(index) ?? false;
    const rowClass = "flex min-h-10 cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 hover:bg-muted/40 has-checked:border-ring/70 has-checked:bg-accent/60";
    return (
      <fieldset className="space-y-1.5">
        <legend className={showLabel || field.optional ? "mb-1 text-sm font-medium" : "sr-only"}>{label}</legend>
        {description}
        {options.map((option, index) => (
          <label key={index} className={rowClass}>
            <input name={name} type={field.type === "multiselect" ? "checkbox" : "radio"}
              className="size-4 shrink-0 accent-primary" checked={checked(index)}
              onChange={() => onChange(field.type === "boolean" ? index === 0 : toggleQuestionChoice(field, value, index))} />
            <span className="min-w-0">
              <span className="block text-sm font-medium break-words">{option.label}</span>
              {option.description && <span className="block text-xs break-words text-muted-foreground">{option.description}</span>}
            </span>
          </label>
        ))}
        {field.allowOther && field.type !== "boolean" && <label className={rowClass}>
          <input name={name} type={field.type === "multiselect" ? "checkbox" : "radio"} className="size-4 shrink-0 accent-primary"
            checked={selection?.other !== undefined} onChange={() => onChange(toggleQuestionChoice(field, value, "other"))} />
          {t("chat.questions.ownAnswer")}
        </label>}
        {selection?.other !== undefined && <Textarea aria-label={t("chat.questions.ownAnswer")} maxLength={MAX_QUESTION_TEXT}
          value={selection.other} onChange={(event) => onChange({ ...selection, other: event.target.value })} />}
        {field.optional && value !== null && <Button size="sm" type="button" variant="ghost"
          onClick={() => onChange(null)}>{t("chat.questions.skip")}</Button>}
      </fieldset>
    );
  }
  if (field.type === "file") {
    const selected = value && typeof value === "object" && "uploads" in value ? value.uploads : [];
    const multiple = questionFileLimit(field) > 1;
    const available = existingFiles.filter((file) => !selected.includes(file.url));
    return (
      <fieldset className="space-y-2" onDragOver={(event) => event.preventDefault()} onDrop={(event) => {
        event.preventDefault();
        if (!event.currentTarget.matches(":disabled")) onUpload(Array.from(event.dataTransfer.files));
      }}>
        <legend className="mb-1 text-sm font-medium">{label}</legend>
        {description}
        <label className={`flex w-fit cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium focus-within:ring-2 focus-within:ring-ring ${multiple ? "w-full border-dashed py-3" : ""}`}>
          <Paperclip className="size-4" aria-hidden="true" />
          {t(multiple ? "chat.questions.selectFiles" : selected.length ? "chat.questions.replaceFile" : "chat.questions.selectFile")}
          <input type="file" className="sr-only" multiple={multiple} onChange={(event) => {
            onUpload(Array.from(event.currentTarget.files ?? []));
            event.currentTarget.value = "";
          }} />
        </label>
        {!!available.length && <details>
          <summary className="cursor-pointer text-xs text-muted-foreground">{t("chat.questions.fromChat")}</summary>
          <div className="mt-1 flex flex-wrap gap-1">
            {available.map((file) => <Button key={file.url} size="sm" type="button" variant="outline"
              onClick={() => onAddFile(file)} className="max-w-full">
              <span className="truncate">{file.filename}</span>
            </Button>)}
          </div>
        </details>}
        {selected.map((url) => {
          const filename = [...uploads, ...existingFiles].find((item) => item.url === url)?.filename ?? "";
          return <div key={url} className="flex items-center gap-2 rounded-lg border px-2 py-1 text-xs">
            <span className="min-w-0 flex-1 break-words">{filename}</span>
            <Button type="button" size="icon-sm" variant="ghost" aria-label={t("chat.questions.removeFile", { filename })}
              onClick={() => onChange({ uploads: selected.filter((item) => item !== url) })}><X aria-hidden="true" /></Button>
          </div>;
        })}
      </fieldset>
    );
  }
  if (field.type === "dateRange") {
    const range = value && typeof value === "object" && "start" in value ? value : { start: "", end: "" };
    const reversed = Boolean(range.start && range.end && range.end < range.start);
    return (
      <fieldset className="space-y-1.5">
        <legend className="text-sm font-medium">{label}</legend>
        {description}
        <div className="grid grid-cols-2 gap-2">
          <label className="min-w-0 text-xs">{t("chat.questions.startDate")}
            <Input className="mt-1 px-1.5" type="date" value={range.start}
              onChange={(event) => onChange({ ...range, start: event.target.value })} />
          </label>
          <label className="min-w-0 text-xs">{t("chat.questions.endDate")}
            <Input className="mt-1 px-1.5" type="date" value={range.end} aria-invalid={reversed}
              onChange={(event) => onChange({ ...range, end: event.target.value })} />
          </label>
        </div>
        {reversed && <p role="status" className="text-xs text-destructive">{t("chat.questions.reversedDates")}</p>}
      </fieldset>
    );
  }
  return (
    <div className="space-y-1">
      <label htmlFor={name} className="text-sm font-medium">{label}</label>
      {description}
      {field.type === "text"
        ? <Textarea id={name} maxLength={MAX_QUESTION_TEXT} value={typeof value === "string" ? value : ""}
            onChange={(event) => onChange(event.target.value)} />
        : field.type === "date"
          ? <Input id={name} type="date" value={typeof value === "string" ? value : ""}
              onChange={(event) => onChange(event.target.value)} />
          : <Input id={name} inputMode="decimal" value={value && typeof value === "object" && "numberText" in value ? value.numberText : ""}
              onChange={(event) => onChange({ numberText: event.target.value })} />}
    </div>
  );
}
