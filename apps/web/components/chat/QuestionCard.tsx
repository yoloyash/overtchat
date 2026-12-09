"use client";

import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import type { UIMessage } from "ai";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  MessageCircle,
  Paperclip,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  MAX_QUESTION_TEXT,
  addQuestionFiles,
  answeredQuestion,
  questionAnswerError,
  questionAnswerRows,
  questionAttachments,
  questionChoices,
  questionDraftValue,
  questionFileLimit,
  questionFilesFit,
  questionUploads,
  sameQuestionFiles,
  toggleQuestionChoice,
  validQuestionValue,
  type PanelFile,
  type QuestionField,
  type QuestionFile,
  type QuestionInput,
  type QuestionResponse,
  type QuestionToolPart,
  type QuestionValue,
} from "@overtchat/shared";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ErrorNotice } from "@/components/ui/error-notice";
import { apiUrl } from "@/lib/api-url";
import { isSupportedAttachment } from "@/lib/chat/attachments";
import {
  clearQuestionDraft,
  questionDraftKey,
  readQuestionDraft,
  saveQuestionDraft,
} from "@/lib/chat/question-drafts";
import { useFilePanel } from "./FilePanelContext";
import { uploadChatAttachment } from "./useChatAttachments";

type ChatQuestions = { chatId: string; files: readonly QuestionFile[] };

export const ChatQuestionsContext = createContext<ChatQuestions | null>(null);

/**
 * The value for `ChatQuestionsContext`. It changes only when the chat or its
 * uploads do, so a streamed chunk does not re-render every question card.
 */
export function useChatQuestions(
  chatId: string,
  messages: readonly UIMessage[],
): ChatQuestions {
  const files = questionAttachments(messages);
  const [value, setValue] = useState<ChatQuestions>({ chatId, files });
  if (value.chatId !== chatId || !sameQuestionFiles(value.files, files)) {
    const next = { chatId, files };
    setValue(next);
    return next;
  }
  return value;
}

export function QuestionCard({
  part,
  streamId,
  imagesAllowed,
}: {
  part: QuestionToolPart;
  /** The waiting reply, only while this client can still answer. */
  streamId?: string;
  imagesAllowed: boolean;
}) {
  const { t } = useTranslation();
  const chat = useContext(ChatQuestionsContext);
  const filePanel = useFilePanel();
  const { input, output } = part;
  const draftKey =
    chat && streamId
      ? questionDraftKey(chat.chatId, streamId, part.toolCallId)
      : undefined;
  useEffect(() => {
    // A closed question no longer needs its draft. A scrolled-away open card
    // unmounts without running this, so its draft survives the virtualizer.
    if (draftKey && part.state !== "input-available")
      clearQuestionDraft(draftKey);
  }, [draftKey, part.state]);
  if (part.state === "input-streaming") return null;
  const answered = answeredQuestion(part);
  if (answered && input) {
    const rows = questionAnswerRows(input, answered, {
      yes: t("chat.questions.yes"),
      no: t("chat.questions.no"),
    });
    return (
      <section
        className="overflow-hidden rounded-xl border bg-card"
        aria-label={t("chat.questions.answered")}
      >
        <div className="flex items-center gap-2 border-b bg-muted/40 px-4 py-2 text-sm font-medium">
          <Check className="size-4" aria-hidden="true" />
          {t("chat.questions.answered")}
        </div>
        <dl className="divide-y px-4">
          {rows.map((row) => (
            <div
              key={row.key}
              className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-3 py-2 text-sm"
            >
              <dt className="break-words text-muted-foreground">{row.label}</dt>
              <dd className="break-words font-medium">
                {row.files.length ? (
                  <span className="flex flex-wrap gap-x-2 gap-y-1">
                    {row.files.map((file) => (
                      <AnswerFileLink
                        key={file.url}
                        file={file}
                        onOpen={filePanel ? () => filePanel.open(panelFile(file)) : undefined}
                      />
                    ))}
                  </span>
                ) : (
                  row.value
                )}
              </dd>
            </div>
          ))}
        </dl>
      </section>
    );
  }
  if (part.state === "input-available" && input && chat && streamId) {
    return (
      <QuestionEditor
        key={`${streamId}:${part.toolCallId}`}
        input={input}
        chat={chat}
        streamId={streamId}
        toolCallId={part.toolCallId}
        imagesAllowed={imagesAllowed}
      />
    );
  }
  const status =
    output?.status === "skipped"
      ? "chat.questions.skipped"
      : output?.status === "expired"
        ? "chat.questions.expired"
        : "chat.questions.closed";
  return (
    <p className="rounded-lg border px-4 py-2 text-sm text-muted-foreground">
      {t(status)}
    </p>
  );
}

function panelFile(file: QuestionFile): PanelFile {
  return {
    id: file.url.split("/").at(-1) ?? file.url,
    url: file.url,
    name: file.filename,
    mediaType: file.mediaType,
  };
}

function AnswerFileLink({
  file,
  onOpen,
}: {
  file: QuestionFile;
  onOpen?: () => void;
}) {
  return (
    <a
      href={file.url}
      target="_blank"
      rel="noreferrer"
      className="underline underline-offset-2"
      onClick={(event) => {
        if (!onOpen) return;
        event.preventDefault();
        onOpen();
      }}
    >
      {file.filename}
    </a>
  );
}

function QuestionEditor({
  input,
  chat,
  streamId,
  toolCallId,
  imagesAllowed,
}: {
  input: QuestionInput;
  chat: ChatQuestions;
  streamId: string;
  toolCallId: string;
  imagesAllowed: boolean;
}) {
  const { t } = useTranslation();
  const titleId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);
  const draftKey = questionDraftKey(chat.chatId, streamId, toolCallId);
  const [step, setStep] = useState(
    () => readQuestionDraft(draftKey)?.step ?? 0,
  );
  const [draft, setDraft] = useState<QuestionValue[][]>(
    () =>
      readQuestionDraft(draftKey)?.answers ??
      input.questions.map(({ fields }) => fields.map(() => null)),
  );
  const [uploads, setUploads] = useState<QuestionFile[]>(
    () => readQuestionDraft(draftKey)?.uploads ?? [],
  );
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);
  const [closed, setClosed] = useState(false);
  const [error, setError] = useState<string>();
  const question = input.questions[step];
  const previous = input.questions[step - 1];
  const next = input.questions[step + 1];
  const answers = draft.map((row) => row.map(questionDraftValue));
  const stepComplete = question.fields.every((field, position) =>
    validQuestionValue(field, answers[step][position]),
  );
  const busy = sending || uploading || closed;
  const existingFiles = chat.files.filter(
    (file) => imagesAllowed || !file.mediaType.startsWith("image/"),
  );

  useEffect(() => {
    if (moved.current) heading.current?.focus();
  }, [step]);

  useEffect(() => {
    saveQuestionDraft(draftKey, { step, answers: draft, uploads });
  }, [draftKey, step, draft, uploads]);

  function move(index: number) {
    moved.current = true;
    setError(undefined);
    setStep(index);
  }

  function change(position: number, value: QuestionValue) {
    setDraft((current) =>
      current.map((row, index) =>
        index === step
          ? row.map((item, field) => (field === position ? value : item))
          : row,
      ),
    );
  }

  function addFiles(position: number, added: QuestionFile[]) {
    const result = addQuestionFiles(input, answers, step, position, added);
    if ("limit" in result) {
      setError(t("chat.questions.fileLimit", { count: result.limit }));
      return;
    }
    setError(undefined);
    setUploads((files) => [...files, ...added]);
    change(position, { uploads: result.uploads });
  }

  async function upload(position: number, files: File[]) {
    if (!files.length || busy) return;
    const limit = questionFilesFit(
      input,
      answers,
      step,
      position,
      files.length,
    );
    if (limit !== null) {
      setError(t("chat.questions.fileLimit", { count: limit }));
      return;
    }
    const unsupported = files.some(
      (file) =>
        !isSupportedAttachment(file) ||
        (!imagesAllowed && file.type.startsWith("image/")),
    );
    if (unsupported) {
      setError(t("chat.questions.fileType"));
      return;
    }
    setUploading(true);
    setError(undefined);
    try {
      const uploaded = await Promise.all(
        files.map(async (file) => {
          const result = await uploadChatAttachment(file);
          return {
            url: result.url,
            filename: result.filename ?? file.name,
            mediaType: result.mediaType,
          };
        }),
      );
      addFiles(position, uploaded);
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : t("chat.questions.uploadFailed"),
      );
    } finally {
      setUploading(false);
    }
  }

  async function send(response: QuestionResponse) {
    if (busy) return;
    setSending(true);
    setError(undefined);
    try {
      const path = `/api/chat/${encodeURIComponent(chat.chatId)}/questions`;
      const result = await fetch(apiUrl(path), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ streamId, toolCallId, response }),
      });
      if (result.ok) {
        clearQuestionDraft(draftKey);
        setClosed(true);
      } else {
        const failure = questionAnswerError(
          result.status,
          await result.json().catch(() => null),
        );
        if (failure.code === "question_closed") {
          clearQuestionDraft(draftKey);
          setClosed(true);
        }
        setError(failure.message);
      }
    } catch {
      setError(t("chat.questions.failed"));
    } finally {
      setSending(false);
    }
  }

  const submitLabel = next
    ? "chat.questions.next"
    : previous
      ? "chat.questions.sendAll"
      : "chat.questions.send";

  return (
    <section
      className="overflow-hidden rounded-xl border bg-card shadow-sm"
      aria-labelledby={titleId}
      aria-busy={sending || uploading}
    >
      <div className="flex items-center gap-2 border-b px-4 py-2 text-xs">
        <MessageCircle
          className="size-4 text-muted-foreground"
          aria-hidden="true"
        />
        <span className="font-medium">{t("chat.questions.title")}</span>
        {input.questions.length > 1 && (
          <span className="ml-auto text-muted-foreground">
            {t("chat.questions.progress", {
              current: step + 1,
              total: input.questions.length,
            })}
          </span>
        )}
      </div>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (busy || !stepComplete) return;
          if (next) move(step + 1);
          else void send({ status: "answered", answers });
        }}
      >
        <div className="space-y-3 px-4 pt-3 pb-4">
          <div>
            <h3
              ref={heading}
              id={titleId}
              tabIndex={-1}
              className="text-base leading-snug font-semibold break-words outline-none"
            >
              {question.title}
            </h3>
            {question.description && (
              <p className="mt-1 text-sm break-words text-muted-foreground">
                {question.description}
              </p>
            )}
          </div>
          <fieldset disabled={busy} className="space-y-3">
            {question.fields.map((field, position) => (
              <QuestionControl
                key={`${step}-${position}`}
                field={field}
                value={draft[step][position]}
                showLabel={question.fields.length > 1 || !isChoiceField(field)}
                uploads={uploads}
                existingFiles={existingFiles}
                onChange={(value) => change(position, value)}
                onUpload={(files) => void upload(position, files)}
                onAddFile={(file) => addFiles(position, [file])}
              />
            ))}
          </fieldset>
          {error && <ErrorNotice message={error} />}
          {(uploading || sending || (closed && !error)) && (
            <p role="status" className="text-xs text-muted-foreground">
              {t(uploading ? "chat.questions.uploading" : "chat.questions.sending")}
            </p>
          )}
        </div>
        {(previous || next) && (
          <div className="mx-4 grid grid-cols-2 gap-3 border-t py-2">
            {previous && (
              <div className={next ? "" : "col-span-2"}>
                <span className="text-xs text-muted-foreground">
                  {t("chat.questions.previousQuestion")}
                </span>
                <p className="text-xs break-words">{previous.title}</p>
              </div>
            )}
            {next && (
              <div className={previous ? "text-right" : "col-span-2"}>
                <span className="text-xs text-muted-foreground">
                  {t("chat.questions.nextQuestion")}
                </span>
                <p className="text-xs break-words">{next.title}</p>
              </div>
            )}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-1 px-4 pb-3">
          {previous && (
            <Button
              type="button"
              variant="ghost"
              disabled={busy}
              onClick={() => move(step - 1)}
            >
              <ArrowLeft aria-hidden="true" /> {t("chat.questions.back")}
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            className="ml-auto text-muted-foreground"
            disabled={busy}
            onClick={() => void send({ status: "skipped" })}
          >
            {t("chat.questions.skip")}
          </Button>
          <Button type="submit" disabled={busy || !stepComplete}>
            {t(submitLabel)}
            {next ? <ArrowRight aria-hidden="true" /> : <ArrowUp aria-hidden="true" />}
          </Button>
        </div>
      </form>
    </section>
  );
}

function isChoiceField(field: QuestionField): boolean {
  return (
    field.type === "select" ||
    field.type === "multiselect" ||
    field.type === "boolean"
  );
}

const choiceRowClass =
  "flex min-h-10 cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 hover:bg-muted/40 has-checked:border-ring/70 has-checked:bg-accent/60";

function QuestionControl({
  field,
  value,
  showLabel,
  uploads,
  existingFiles,
  onChange,
  onUpload,
  onAddFile,
}: {
  field: QuestionField;
  value: QuestionValue;
  showLabel: boolean;
  uploads: readonly QuestionFile[];
  existingFiles: readonly QuestionFile[];
  onChange: (value: QuestionValue) => void;
  onUpload: (files: File[]) => void;
  onAddFile: (file: QuestionFile) => void;
}) {
  const { t } = useTranslation();
  const name = useId();
  const label = field.optional
    ? `${field.label} (${t("chat.questions.optional")})`
    : field.label;
  const description = field.description && (
    <p className="text-xs text-muted-foreground">{field.description}</p>
  );

  if (isChoiceField(field)) {
    const selection = questionChoices(value);
    const inputType = field.type === "multiselect" ? "checkbox" : "radio";
    const options =
      field.type === "boolean"
        ? [{ label: t("chat.questions.yes") }, { label: t("chat.questions.no") }]
        : (field.options ?? []);
    const checked = (index: number) =>
      field.type === "boolean"
        ? value === (index === 0)
        : (selection?.choices.includes(index) ?? false);
    return (
      <fieldset className="space-y-1.5">
        <legend
          className={showLabel || field.optional ? "mb-1 text-sm font-medium" : "sr-only"}
        >
          {label}
        </legend>
        {description}
        {options.map((option, index) => (
          <label key={index} className={choiceRowClass}>
            <input
              name={name}
              type={inputType}
              className="size-4 shrink-0 accent-primary"
              checked={checked(index)}
              onChange={() =>
                onChange(
                  field.type === "boolean"
                    ? index === 0
                    : toggleQuestionChoice(field, value, index),
                )
              }
            />
            <span className="min-w-0">
              <span className="block text-sm font-medium break-words">
                {option.label}
              </span>
              {"description" in option && option.description && (
                <span className="block text-xs break-words text-muted-foreground">
                  {option.description}
                </span>
              )}
            </span>
          </label>
        ))}
        {field.allowOther && field.type !== "boolean" && (
          <label className={choiceRowClass}>
            <input
              name={name}
              type={inputType}
              className="size-4 shrink-0 accent-primary"
              checked={selection?.other !== undefined}
              onChange={() => onChange(toggleQuestionChoice(field, value, "other"))}
            />
            {t("chat.questions.ownAnswer")}
          </label>
        )}
        {selection?.other !== undefined && (
          <Textarea
            aria-label={t("chat.questions.ownAnswer")}
            maxLength={MAX_QUESTION_TEXT}
            value={selection.other}
            onChange={(event) =>
              onChange({ ...selection, other: event.target.value })
            }
          />
        )}
        {field.optional && value !== null && (
          <Button
            size="sm"
            type="button"
            variant="ghost"
            onClick={() => onChange(null)}
          >
            {t("chat.questions.skip")}
          </Button>
        )}
      </fieldset>
    );
  }

  if (field.type === "file") {
    const selected = questionUploads(value);
    const multiple = questionFileLimit(field) > 1;
    const available = existingFiles.filter(
      (file) => !selected.includes(file.url),
    );
    const pickLabel = multiple
      ? "chat.questions.selectFiles"
      : selected.length
        ? "chat.questions.replaceFile"
        : "chat.questions.selectFile";
    return (
      <fieldset
        className="space-y-2"
        onDragOver={(event) => {
          event.preventDefault();
          event.dataTransfer.dropEffect = "copy";
        }}
        onDrop={(event) => {
          event.preventDefault();
          // ChatArea wraps the whole chat surface in its own file drop zone,
          // which would otherwise also add the same drop to the composer.
          event.stopPropagation();
          onUpload(Array.from(event.dataTransfer.files));
        }}
      >
        <legend className="mb-1 text-sm font-medium">{label}</legend>
        {description}
        <label
          className={`flex w-fit cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium focus-within:ring-2 focus-within:ring-ring ${multiple ? "w-full border-dashed py-3" : ""}`}
        >
          <Paperclip className="size-4" aria-hidden="true" />
          {t(pickLabel)}
          <input
            type="file"
            className="sr-only"
            multiple={multiple}
            onChange={(event) => {
              onUpload(Array.from(event.currentTarget.files ?? []));
              event.currentTarget.value = "";
            }}
          />
        </label>
        {available.length > 0 && (
          <details>
            <summary className="cursor-pointer text-xs text-muted-foreground">
              {t("chat.questions.fromChat")}
            </summary>
            <div className="mt-1 flex flex-wrap gap-1">
              {available.map((file) => (
                <Button
                  key={file.url}
                  size="sm"
                  type="button"
                  variant="outline"
                  className="max-w-full"
                  onClick={() => onAddFile(file)}
                >
                  <span className="truncate">{file.filename}</span>
                </Button>
              ))}
            </div>
          </details>
        )}
        {selected.map((url) => {
          const filename =
            [...uploads, ...existingFiles].find((item) => item.url === url)
              ?.filename ?? "";
          return (
            <div
              key={url}
              className="flex items-center gap-2 rounded-lg border px-2 py-1 text-xs"
            >
              <span className="min-w-0 flex-1 break-words">{filename}</span>
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                aria-label={t("chat.questions.removeFile", { filename })}
                onClick={() =>
                  onChange({ uploads: selected.filter((item) => item !== url) })
                }
              >
                <X aria-hidden="true" />
              </Button>
            </div>
          );
        })}
      </fieldset>
    );
  }

  return (
    <div className="space-y-1">
      <label htmlFor={name} className="text-sm font-medium">
        {label}
      </label>
      {description}
      <Textarea
        id={name}
        maxLength={MAX_QUESTION_TEXT}
        value={typeof value === "string" ? value : ""}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}
