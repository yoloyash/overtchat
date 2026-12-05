import "server-only";
import { tool } from "ai";
import { z } from "zod";
import {
  ASK_QUESTION_TOOL_NAME,
  MAX_QUESTION_FILES,
  MAX_QUESTION_TEXT,
  QUESTION_FIELD_TYPES,
  validQuestionValue,
  type QuestionFile,
  type QuestionInput,
  type QuestionOutput,
  type QuestionResponse,
} from "@overtchat/shared";
import { getUpload, readFetchedImage } from "@/lib/db/uploads";
import { uploadIdFromUrl } from "./chat-files";

const QUESTION_TIMEOUT_MS = 15 * 60_000;
const MAX_QUESTIONS = 6;
const MAX_FIELDS = 5;
const MAX_CHOICES = 8;
const title = z.string().trim().min(1).max(240);
const description = z.string().trim().min(1).max(500).optional();

const questionInputSchema = z.object({
  questions: z.array(z.object({
    title,
    shortTitle: z.string().trim().min(1).max(60).optional().describe("Short heading for the preview and the answer summary"),
    description,
    fields: z.array(z.object({
      type: z.enum(QUESTION_FIELD_TYPES),
      label: title,
      description,
      optional: z.boolean().optional(),
      options: z.array(z.object({ label: title, description })).min(2).max(MAX_CHOICES).optional().describe("Options for select or multiselect, best or recommended first"),
      allowOther: z.boolean().optional().describe("Offer a custom free-text answer in addition to the listed options"),
      minimum: z.number().optional(),
      maximum: z.number().optional(),
      maxFiles: z.number().int().min(1).max(MAX_QUESTION_FILES).optional().describe("Maximum attachments for a file field; default one"),
    })).min(1).max(MAX_FIELDS).describe("Use one field per question, or group closely related fields here"),
  })).min(1).max(MAX_QUESTIONS),
});

const valueSchema = z.union([
  z.string().max(MAX_QUESTION_TEXT),
  z.number(),
  z.boolean(),
  z.object({ choices: z.array(z.number().int()).max(MAX_CHOICES), other: z.string().max(MAX_QUESTION_TEXT).optional() }).strict(),
  z.object({ start: z.string().length(10), end: z.string().length(10) }).strict(),
  z.object({ uploads: z.array(z.string().max(220)).max(MAX_QUESTION_FILES) }).strict(),
  z.null(),
]);

export const questionAnswerSchema = z.object({
  streamId: z.uuid(),
  toolCallId: z.string().min(1).max(512),
  response: z.discriminatedUnion("status", [
    z.object({ status: z.literal("answered"), answers: z.array(z.array(valueSchema).max(MAX_FIELDS)).max(MAX_QUESTIONS) }),
    z.object({ status: z.literal("skipped") }),
  ]),
});

export const QUESTION_SYSTEM_PROMPT =
  "Use ask_question when a missing detail materially changes the answer or when you need an attachment from the user. " +
  "Prefer to proceed on reasonable assumptions for minor details. Ask related questions together, offer genuinely different choices, and include a custom answer where useful. " +
  "The user sees the questions in a card: do not repeat them in chat text. Wait for the tool result, then continue. " +
  "A skipped or expired question is not an answer; do not assume one or repeat the same request immediately.";

type QuestionScope = { userId: string; chatId: string; streamId: string; supportsImageInput: boolean };
type PendingQuestion = {
  scope: QuestionScope;
  input: QuestionInput;
  finish: (output: QuestionOutput) => void;
};

// Like reply events and cancellation, the waiter belongs to the live Node
// process. Rejoining a reply replays its tool input, not a second invocation.
const globals = globalThis as typeof globalThis & {
  overtchatPendingQuestions?: Map<string, PendingQuestion>;
};
const pendingQuestions = globals.overtchatPendingQuestions ??= new Map<string, PendingQuestion>();
const questionKey = (streamId: string, toolCallId: string) => `${streamId}:${toolCallId}`;

function waitForQuestion(
  scope: QuestionScope,
  toolCallId: string,
  input: QuestionInput,
  signal: AbortSignal,
): Promise<QuestionOutput> {
  signal.throwIfAborted();
  const key = questionKey(scope.streamId, toolCallId);
  if (pendingQuestions.has(key)) throw new Error("This question is already open.");
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      pendingQuestions.delete(key);
      signal.removeEventListener("abort", abort);
      clearTimeout(timeout);
    };
    const finish = (output: QuestionOutput) => {
      cleanup();
      resolve(output);
    };
    const abort = () => {
      cleanup();
      reject(signal.reason);
    };
    const timeout = setTimeout(() => finish({ status: "expired" }), QUESTION_TIMEOUT_MS);
    pendingQuestions.set(key, { scope, input, finish });
    signal.addEventListener("abort", abort, { once: true });
  });
}

export async function answerQuestion(
  scope: Pick<QuestionScope, "userId" | "chatId" | "streamId">,
  toolCallId: string,
  response: QuestionResponse,
): Promise<"accepted" | "closed" | "invalid"> {
  const key = questionKey(scope.streamId, toolCallId);
  const pending = pendingQuestions.get(key);
  if (!pending || pending.scope.userId !== scope.userId || pending.scope.chatId !== scope.chatId)
    return "closed";
  if (response.status === "skipped") {
    pending.finish(response);
    return "accepted";
  }

  const { questions } = pending.input;
  const { answers } = response;
  if (answers.length !== questions.length || !questions.every(({ fields }, index) =>
    fields.length === answers[index].length &&
    fields.every((field, position) => validQuestionValue(field, answers[index][position])),
  )) return "invalid";

  const urls = [...new Set(answers.flat().flatMap((value) =>
    value && typeof value === "object" && "uploads" in value ? value.uploads : [],
  ))];
  if (urls.length > MAX_QUESTION_FILES) return "invalid";
  const uploads = await Promise.all(urls.map((url) => getUpload(uploadIdFromUrl(url)!, scope.userId)));
  const files: QuestionFile[] = [];
  for (const [index, upload] of uploads.entries()) {
    if (!upload || (upload.category === "image" ? !pending.scope.supportsImageInput : !upload.extractedText))
      return "invalid";
    files.push({ url: urls[index], filename: upload.filename, mediaType: upload.mediaType });
  }
  // Upload validation crosses an await: a Stop, timeout, or another client may
  // have already settled this question while we looked up its attachments.
  if (pendingQuestions.get(key) !== pending) return "closed";
  pending.finish({ status: "answered", answers, files });
  return "accepted";
}

export function createQuestionTools({
  scope, onFiles,
}: {
  scope: QuestionScope;
  onFiles: (files: QuestionFile[]) => void;
}) {
  return {
    [ASK_QUESTION_TOOL_NAME]: tool<QuestionInput, QuestionOutput, Record<string, never>>({
      description:
        "Ask the user one or more focused clarifying questions. The reply waits while the user answers. " +
        "Supports single or multiple choice (optionally with their own answer), yes/no, text, number, attachments, date, and an inclusive date range. " +
        "File fields accept readable documents" + (scope.supportsImageInput ? " and images." : "."),
      inputSchema: questionInputSchema,
      async execute(input, { toolCallId, abortSignal }) {
        if (input.questions.some(({ fields }) => fields.some((field) =>
          ((field.type === "select" || field.type === "multiselect") &&
            (!field.options || new Set(field.options.map((option) => option.label)).size !== field.options.length)) ||
          (field.type === "number" && (field.minimum ?? -Infinity) > (field.maximum ?? Infinity)),
        ))) throw new Error("Use distinct choices and valid field bounds.");
        if (!abortSignal) throw new Error("This question requires an active chat.");
        const output = await waitForQuestion(scope, toolCallId, input, abortSignal);
        if (output.status === "answered") {
          onFiles(output.files);
        }
        return output;
      },
      async toModelOutput({ output, input }) {
        if (output?.status !== "answered") {
          return { type: "text", value: `Question ${output?.status ?? "unavailable"}.` };
        }
        const content: Array<
          | { type: "text"; text: string }
          | { type: "file"; mediaType: string; filename: string; data: { type: "data"; data: Uint8Array } }
        > = [{
          type: "text",
          text: JSON.stringify({
            status: output.status,
            answers: output.answers.map((answers, index) => answers.map((value, position) => {
              const field = input?.questions[index]?.fields[position];
              return {
                field: field?.label,
                value: value && typeof value === "object" && "choices" in value
                  ? [...value.choices.map((choice) => field?.options?.[choice]?.label ?? choice), ...(value.other ? [value.other] : [])]
                  : value && typeof value === "object" && "uploads" in value
                    ? output.files.filter(({ url }) => value.uploads.includes(url)).map(({ url, filename, mediaType }) =>
                      ({ filename, mediaType, file: uploadIdFromUrl(url) }),
                    )
                    : value,
              };
            })),
            ...(output.files.some(({ mediaType }) => !mediaType.startsWith("image/"))
              ? { documents: "Use read_file with the file ID to read the selected documents." }
              : {}),
          }),
        }];
        if (scope.supportsImageInput) {
          for (const file of output.files.filter(({ mediaType }) => mediaType.startsWith("image/"))) {
            const image = await readFetchedImage(file.url, scope.userId);
            if (image) content.push({
              type: "file", filename: image.filename, mediaType: image.mediaType,
              data: { type: "data", data: image.data },
            });
          }
        }
        return { type: "content", value: content };
      },
    }),
  };
}
