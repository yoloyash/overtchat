import type { UIMessage } from "ai";

export const ASK_QUESTION_TOOL_NAME = "ask_question";
export const QUESTION_FIELD_TYPES = ["select", "multiselect", "boolean", "text", "number", "file", "date", "dateRange"] as const;
export const MAX_QUESTION_FILES = 3;
export const MAX_QUESTION_TEXT = 2_000;

export type QuestionField = {
  type: typeof QUESTION_FIELD_TYPES[number];
  label: string;
  description?: string;
  optional?: boolean;
  options?: { label: string; description?: string }[];
  allowOther?: boolean;
  minimum?: number;
  maximum?: number;
  maxFiles?: number;
};

export type ChatQuestion = {
  title: string;
  shortTitle?: string;
  description?: string;
  fields: QuestionField[];
};

export type QuestionInput = { questions: ChatQuestion[] };
export type QuestionFile = { url: string; filename: string; mediaType: string };
export type QuestionValue =
  | string
  | number
  | boolean
  | { choices: number[]; other?: string }
  | { start: string; end: string }
  | { uploads: string[] }
  | null;
export type QuestionDraftValue = QuestionValue | { numberText: string };
export type QuestionResponse =
  | { status: "answered"; answers: QuestionValue[][] }
  | { status: "skipped" };
export type QuestionOutput =
  | (Extract<QuestionResponse, { status: "answered" }> & { files: QuestionFile[] })
  | { status: "skipped" | "expired" };

export type QuestionToolPart = {
  type: "tool-ask_question";
  toolCallId: string;
  state: "input-streaming" | "input-available" | "output-available" | "output-error";
  input?: QuestionInput;
  output?: QuestionOutput;
};

export function isQuestionToolPart(part: { type: string }): part is QuestionToolPart {
  return part.type === "tool-ask_question";
}

export function questionStreamId(message: UIMessage): string | undefined {
  const metadata = message.metadata as { questionStreamId?: unknown } | undefined;
  return typeof metadata?.questionStreamId === "string" ? metadata.questionStreamId : undefined;
}

export function questionImagesAllowed(message: UIMessage): boolean {
  return (message.metadata as { questionImagesAllowed?: unknown } | undefined)?.questionImagesAllowed === true;
}

export function questionAnswerErrorKey(error: unknown) {
  const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
  switch (code) {
    case "question_closed": return "chat.questions.closed";
    case "invalid_question_answer": return "chat.questions.invalid";
    case "unauthorized": return "common.errors.signInRequired";
    default: return "chat.questions.failed";
  }
}

export function questionFileLimit(field: QuestionField): number {
  return field.maxFiles ?? 1;
}

export function isQuestionDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function questionDraftValue(draft: QuestionDraftValue): QuestionValue {
  if (typeof draft === "string" && !draft.trim()) return null;
  if (draft && typeof draft === "object") {
    if ("numberText" in draft) {
      const text = draft.numberText.trim().replace(",", ".");
      if (text === "") return null;
      return /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?$/i.test(text) ? Number(text) : NaN;
    }
    if ("start" in draft && !draft.start && !draft.end) return null;
    if ("choices" in draft && !draft.choices.length && draft.other === undefined) return null;
    if ("uploads" in draft && !draft.uploads.length) return null;
  }
  return draft;
}

export function toggleQuestionChoice(
  field: QuestionField, value: QuestionDraftValue, index: number | "other",
): QuestionValue {
  const current = value && typeof value === "object" && "choices" in value ? value : { choices: [] };
  if (field.type === "select") return index === "other" ? { choices: [], other: "" } : { choices: [index] };
  if (index === "other") return current.other === undefined
    ? { choices: current.choices, other: "" }
    : { choices: current.choices };
  const choices = current.choices.includes(index)
    ? current.choices.filter((choice) => choice !== index)
    : [...current.choices, index];
  return { ...current, choices };
}

export function updateQuestionFiles(
  field: QuestionField, current: readonly string[], added: readonly QuestionFile[],
): string[] {
  const urls = added.map(({ url }) => url);
  return [...new Set(questionFileLimit(field) === 1 ? urls : [...current, ...urls])];
}

export function validQuestionValue(field: QuestionField, value: QuestionValue): boolean {
  if (value === null) return field.optional === true;
  switch (field.type) {
    case "text":
      return typeof value === "string" && value.trim().length > 0 && value.length <= MAX_QUESTION_TEXT;
    case "boolean":
      return typeof value === "boolean";
    case "number":
      return typeof value === "number" && Number.isFinite(value) &&
        value >= (field.minimum ?? -Infinity) && value <= (field.maximum ?? Infinity);
    case "date":
      return isQuestionDate(value);
    case "dateRange":
      return typeof value === "object" && "start" in value && "end" in value &&
        isQuestionDate(value.start) && isQuestionDate(value.end) && value.start <= value.end;
    case "file":
      return typeof value === "object" && "uploads" in value && Array.isArray(value.uploads) &&
        value.uploads.length > 0 && value.uploads.length <= questionFileLimit(field) &&
        new Set(value.uploads).size === value.uploads.length &&
        value.uploads.every((url) => /^\/api\/uploads\/[a-zA-Z0-9_-]{1,200}$/.test(url));
    case "select":
    case "multiselect": {
      if (typeof value !== "object" || !("choices" in value) || !Array.isArray(value.choices)) return false;
      const { choices, other } = value;
      if (other !== undefined &&
        (!field.allowOther || typeof other !== "string" || !other.trim() || other.length > MAX_QUESTION_TEXT)) return false;
      const count = choices.length + (other === undefined ? 0 : 1);
      return count > 0 && (field.type !== "select" || count === 1) &&
        new Set(choices).size === choices.length &&
        choices.every((choice) => Number.isInteger(choice) && choice >= 0 && choice < (field.options?.length ?? 0));
    }
  }
}

export function questionValueText(
  field: QuestionField,
  value: Exclude<QuestionValue, null>,
  files: readonly QuestionFile[],
  words: { yes: string; no: string; locale?: string },
): string {
  if (typeof value === "boolean") return value ? words.yes : words.no;
  if (typeof value === "object" && "choices" in value) {
    return [...value.choices.map((index) => field.options?.[index]?.label), value.other].filter(Boolean).join(", ");
  }
  if (typeof value === "object" && "uploads" in value) {
    return value.uploads.map((url) => files.find((file) => file.url === url)?.filename).filter(Boolean).join(", ");
  }
  if (field.type === "date" || field.type === "dateRange") {
    const format = new Intl.DateTimeFormat(words.locale, { dateStyle: "medium", timeZone: "UTC" });
    const label = (date: string) => isQuestionDate(date) ? format.format(new Date(date)) : date;
    if (typeof value === "object") return `${label(value.start)} – ${label(value.end)}`;
    if (typeof value === "string") return label(value);
  }
  return String(value);
}

export function questionAnswerRows(
  input: QuestionInput,
  output: Extract<QuestionOutput, { status: "answered" }>,
  words: Parameters<typeof questionValueText>[3],
) {
  return input.questions.flatMap((question, index) => question.fields.flatMap((field, position) => {
    const value = output.answers[index]?.[position];
    if (value === undefined || value === null) return [];
    return [{
      key: `${index}-${position}`,
      label: question.fields.length === 1 ? (question.shortTitle ?? field.label) : field.label,
      value: questionValueText(field, value, output.files, words),
    }];
  }));
}

export function questionAttachments(messages: readonly UIMessage[]): QuestionFile[] {
  const files = new Map<string, QuestionFile>();
  for (const { parts } of messages) {
    for (const part of parts) {
      if (part.type === "file" && part.url.startsWith("/api/uploads/")) {
        files.set(part.url, { url: part.url, filename: part.filename ?? "file", mediaType: part.mediaType });
      } else if (isQuestionToolPart(part) && part.output?.status === "answered") {
        for (const file of part.output.files) files.set(file.url, file);
      }
    }
  }
  return [...files.values()];
}
