import type { UIMessage } from "ai";

export const ASK_QUESTION_TOOL_NAME = "ask_question";
export const QUESTION_FIELD_TYPES = [
  "select",
  "multiselect",
  "boolean",
  "text",
  "file",
] as const;
export const MAX_QUESTION_FILES = 3;
export const MAX_QUESTION_TEXT = 2_000;

export type QuestionField = {
  type: (typeof QUESTION_FIELD_TYPES)[number];
  label: string;
  description?: string;
  optional?: boolean;
  options?: { label: string; description?: string }[];
  allowOther?: boolean;
  maxFiles?: number;
};

export type QuestionAnswerRow = {
  key: string;
  label: string;
  value: string;
  files: QuestionFile[];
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
  | boolean
  | { choices: number[]; other?: string }
  | { uploads: string[] }
  | null;
export type QuestionResponse =
  | { status: "answered"; answers: QuestionValue[][] }
  | { status: "skipped" };
export type QuestionAnswered = Extract<
  QuestionResponse,
  { status: "answered" }
> & { files: QuestionFile[] };
export type QuestionOutput =
  | QuestionAnswered
  | { status: "skipped" | "expired" };

export type QuestionToolPart = {
  type: `tool-${typeof ASK_QUESTION_TOOL_NAME}`;
  toolCallId: string;
  state:
    | "input-streaming"
    | "input-available"
    | "output-available"
    | "output-error";
  input?: QuestionInput;
  output?: QuestionOutput;
};

export function isQuestionToolPart(part: {
  type: string;
}): part is QuestionToolPart {
  return part.type === `tool-${ASK_QUESTION_TOOL_NAME}`;
}

/** The answered output of a question part, or null while it is open or closed. */
export function answeredQuestion(part: {
  type: string;
}): QuestionAnswered | null {
  if (!isQuestionToolPart(part)) return null;
  const output = part.output;
  if (output?.status !== "answered" || !Array.isArray(output.answers))
    return null;
  // A hand-edited or imported message can carry no files array. Text answers
  // still read fine, and a file answer simply has no filename to show.
  return Array.isArray(output.files) ? output : { ...output, files: [] };
}

export function questionStreamId(message: UIMessage): string | undefined {
  const metadata = message.metadata as
    | { questionStreamId?: unknown }
    | undefined;
  return typeof metadata?.questionStreamId === "string"
    ? metadata.questionStreamId
    : undefined;
}

export function questionImagesAllowed(message: UIMessage): boolean {
  const metadata = message.metadata as
    | { questionImagesAllowed?: unknown }
    | undefined;
  return metadata?.questionImagesAllowed === true;
}

export function questionFileLimit(field: QuestionField): number {
  return field.maxFiles ?? 1;
}

/** The upload URLs a value holds; empty for every other kind of value. */
export function questionUploads(value: QuestionValue): string[] {
  return value &&
    typeof value === "object" &&
    "uploads" in value &&
    Array.isArray(value.uploads)
    ? value.uploads
    : [];
}

/** The choice selection a value holds, or null for every other kind of value. */
export function questionChoices(
  value: QuestionValue,
): { choices: number[]; other?: string } | null {
  return value &&
    typeof value === "object" &&
    "choices" in value &&
    Array.isArray(value.choices)
    ? value
    : null;
}

/** Treats an empty draft as no answer, so optional fields can stay blank. */
export function questionDraftValue(draft: QuestionValue): QuestionValue {
  if (typeof draft === "string") return draft.trim() ? draft : null;
  const selection = questionChoices(draft);
  if (selection && !selection.choices.length && selection.other === undefined)
    return null;
  if (draft && typeof draft === "object" && "uploads" in draft)
    return draft.uploads.length ? draft : null;
  return draft;
}

export function toggleQuestionChoice(
  field: QuestionField,
  value: QuestionValue,
  index: number | "other",
): QuestionValue {
  if (field.type === "select")
    return index === "other" ? { choices: [], other: "" } : { choices: [index] };
  const current = questionChoices(value) ?? { choices: [] };
  if (index === "other")
    return current.other === undefined
      ? { choices: current.choices, other: "" }
      : { choices: current.choices };
  const choices = current.choices.includes(index)
    ? current.choices.filter((choice) => choice !== index)
    : [...current.choices, index];
  return { ...current, choices };
}

/**
 * Adds files to one field of the answers. A single-file field replaces its
 * file. Returns the field's new uploads, or the limit that would be exceeded,
 * per field or across all questions.
 */
export function addQuestionFiles(
  input: QuestionInput,
  answers: readonly (readonly QuestionValue[])[],
  step: number,
  position: number,
  added: readonly QuestionFile[],
): { uploads: string[] } | { limit: number } {
  const field = input.questions[step].fields[position];
  const limit = questionFileLimit(field);
  const urls = added.map(({ url }) => url);
  const uploads = [
    ...new Set(
      limit === 1
        ? urls
        : [...questionUploads(answers[step][position]), ...urls],
    ),
  ];
  if (uploads.length > limit) return { limit };
  const total = new Set(
    answers.flatMap((row, rowIndex) =>
      row.flatMap((value, fieldIndex) =>
        rowIndex === step && fieldIndex === position
          ? uploads
          : questionUploads(value),
      ),
    ),
  );
  if (total.size > MAX_QUESTION_FILES) return { limit: MAX_QUESTION_FILES };
  return { uploads };
}

/**
 * Checks whether `count` more files fit in a field before any of them is
 * uploaded. Returns the limit that would be exceeded, or null when they fit.
 */
export function questionFilesFit(
  input: QuestionInput,
  answers: readonly (readonly QuestionValue[])[],
  step: number,
  position: number,
  count: number,
): number | null {
  if (count <= 0) return null;
  // No limit exceeds the field limit plus the total limit, so a larger
  // selection only needs enough placeholders to cross both.
  const checked = Math.min(
    count,
    questionFileLimit(input.questions[step].fields[position]) +
      MAX_QUESTION_FILES,
  );
  const placeholders: QuestionFile[] = Array.from(
    { length: checked },
    (_, index) => ({
      url: `/api/uploads/check-${index}`,
      filename: "",
      mediaType: "",
    }),
  );
  const result = addQuestionFiles(input, answers, step, position, placeholders);
  return "limit" in result ? result.limit : null;
}

const UPLOAD_URL = /^\/api\/uploads\/[a-zA-Z0-9_-]{1,200}$/;

export function validQuestionValue(
  field: QuestionField,
  value: QuestionValue,
): boolean {
  if (value === null) return field.optional === true;
  switch (field.type) {
    case "text":
      return (
        typeof value === "string" &&
        value.trim().length > 0 &&
        value.length <= MAX_QUESTION_TEXT
      );
    case "boolean":
      return typeof value === "boolean";
    case "file": {
      if (typeof value !== "object" || !("uploads" in value)) return false;
      const { uploads } = value;
      return (
        Array.isArray(uploads) &&
        uploads.length > 0 &&
        uploads.length <= questionFileLimit(field) &&
        new Set(uploads).size === uploads.length &&
        uploads.every((url) => UPLOAD_URL.test(url))
      );
    }
    case "select":
    case "multiselect": {
      const selection = questionChoices(value);
      if (!selection || !Array.isArray(selection.choices)) return false;
      const { choices, other } = selection;
      if (
        other !== undefined &&
        (!field.allowOther ||
          typeof other !== "string" ||
          !other.trim() ||
          other.length > MAX_QUESTION_TEXT)
      )
        return false;
      const count = choices.length + (other === undefined ? 0 : 1);
      const optionCount = field.options?.length ?? 0;
      return (
        count > 0 &&
        (field.type !== "select" || count === 1) &&
        new Set(choices).size === choices.length &&
        choices.every(
          (choice) =>
            Number.isInteger(choice) && choice >= 0 && choice < optionCount,
        )
      );
    }
  }
}

/** A saved answer as readable text. Tolerant of hand-edited or imported data. */
export function questionValueText(
  field: QuestionField,
  value: Exclude<QuestionValue, null>,
  files: readonly QuestionFile[],
  words: { yes: string; no: string },
): string {
  if (typeof value === "boolean") return value ? words.yes : words.no;
  if (typeof value === "string") return value;
  if ("choices" in value) {
    const choices = Array.isArray(value.choices) ? value.choices : [];
    return [
      ...choices.map((index) =>
        typeof index === "number" ? field.options?.[index]?.label : undefined,
      ),
      value.other,
    ]
      .filter(Boolean)
      .join(", ");
  }
  const uploads = Array.isArray(value.uploads) ? value.uploads : [];
  return uploads
    .map((url) => files.find((file) => file.url === url)?.filename)
    .filter(Boolean)
    .join(", ");
}

/**
 * One label, readable value and linked files per answered field, for the
 * answer summary. Tolerant of hand-edited or imported data: a malformed
 * question, field or answer is left out instead of throwing.
 */
export function questionAnswerRows(
  input: QuestionInput,
  output: QuestionAnswered,
  words: { yes: string; no: string },
): QuestionAnswerRow[] {
  const questions = Array.isArray(input?.questions) ? input.questions : [];
  const answers = Array.isArray(output.answers) ? output.answers : [];
  const files = Array.isArray(output.files) ? output.files : [];
  return questions.flatMap((question, index) => {
    if (!question || typeof question !== "object") return [];
    const fields = Array.isArray(question.fields) ? question.fields : [];
    return fields.flatMap((field, position) => {
      if (!field || typeof field !== "object") return [];
      const row = answers[index];
      const value = Array.isArray(row) ? row[position] : undefined;
      if (value === undefined || value === null) return [];
      const linked = questionUploads(value)
        .map((url) => files.find((file) => file.url === url))
        .filter((file): file is QuestionFile => Boolean(file));
      const fieldLabel = typeof field.label === "string" ? field.label : "";
      const shortTitle =
        typeof question.shortTitle === "string"
          ? question.shortTitle
          : undefined;
      return [
        {
          key: `${index}-${position}`,
          label: fields.length === 1 ? (shortTitle ?? fieldLabel) : fieldLabel,
          value: questionValueText(field, value, files, words),
          files: linked,
        },
      ];
    });
  });
}

/** Uploads already in the chat, which a file question can offer again. */
export function questionAttachments(
  messages: readonly UIMessage[],
): QuestionFile[] {
  const files = new Map<string, QuestionFile>();
  for (const { parts } of messages) {
    for (const part of parts) {
      if (part.type === "file" && part.url.startsWith("/api/uploads/")) {
        files.set(part.url, {
          url: part.url,
          filename: part.filename ?? "file",
          mediaType: part.mediaType,
        });
      }
      for (const file of answeredQuestion(part)?.files ?? [])
        files.set(file.url, file);
    }
  }
  return [...files.values()];
}

export function sameQuestionFiles(
  a: readonly QuestionFile[],
  b: readonly QuestionFile[],
): boolean {
  return (
    a.length === b.length &&
    a.every(
      (file, index) =>
        file.url === b[index].url && file.filename === b[index].filename,
    )
  );
}
