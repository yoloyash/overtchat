import { describe, expect, it, vi } from "vitest";
import type { QuestionInput } from "@overtchat/shared";

const mocks = vi.hoisted(() => ({ getUpload: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db/uploads", () => ({ getUpload: mocks.getUpload, readFetchedImage: vi.fn() }));

import { answerQuestion, createQuestionTools, questionInputSchema } from "./question-tools";

function openQuestion(input: QuestionInput) {
  const scope = { streamId: crypto.randomUUID(), userId: "owner", chatId: "chat", supportsImageInput: false };
  const controller = new AbortController();
  const onFiles = vi.fn();
  const question = createQuestionTools({ scope, onFiles }).ask_question;
  const toolCallId = "ask-1";
  return {
    scope, controller, toolCallId, onFiles,
    result: question.execute!(input, { toolCallId, messages: [], context: {}, abortSignal: controller.signal }),
  };
}

describe("chat questions", () => {
  it("rejects choice fields without distinct options before asking", () => {
    const ask = (field: Record<string, unknown>) =>
      questionInputSchema.safeParse({ questions: [{ title: "Pick", fields: [{ label: "Pick", ...field }] }] }).success;
    expect(ask({ type: "select" })).toBe(false);
    expect(ask({ type: "multiselect", options: [{ label: "A" }, { label: "A" }] })).toBe(false);
    expect(ask({ type: "number" })).toBe(false);
    expect(ask({ type: "select", options: [{ label: "A" }, { label: "B" }] })).toBe(true);
    expect(ask({ type: "text" })).toBe(true);
  });

  it("only accepts the active chat owner's valid answer once", async () => {
    const { scope, toolCallId, result } = openQuestion({
      questions: [{
        title: "Which format?",
        fields: [{ label: "Format", type: "select", options: [{ label: "PDF" }, { label: "Slides" }] }],
      }],
    });
    const answer = { status: "answered" as const, answers: [[{ choices: [1] }]] };
    expect(await answerQuestion({ ...scope, userId: "other" }, toolCallId, answer)).toBe("closed");
    expect(await answerQuestion({ ...scope, chatId: "other" }, toolCallId, answer)).toBe("closed");
    expect(await answerQuestion(scope, toolCallId, {
      status: "answered", answers: [[{ choices: [2] }]],
    })).toBe("invalid");
    expect(await answerQuestion(scope, toolCallId, {
      status: "answered", answers: [[{ choices: [0, 1] }]],
    })).toBe("invalid");
    expect(await answerQuestion(scope, toolCallId, {
      status: "answered", answers: [[{ choices: [], other: "Word" }]],
    })).toBe("invalid");
    expect(await answerQuestion(scope, toolCallId, answer)).toBe("accepted");
    expect(await result).toEqual({ ...answer, files: [] });
    expect(await answerQuestion(scope, toolCallId, { status: "skipped" })).toBe("closed");
  });

  it("discards a late file answer when the reply stops during upload lookup", async () => {
    const { scope, controller, toolCallId, onFiles, result } = openQuestion({
      questions: [{ title: "Which file?", fields: [{ label: "Document", type: "file" }] }],
    });
    const upload = Promise.withResolvers<{ filename: string; mediaType: string; category: string; extractedText: string }>();
    mocks.getUpload.mockReturnValueOnce(upload.promise);
    const answer = answerQuestion(scope, toolCallId, {
      status: "answered", answers: [[{ uploads: ["/api/uploads/notes"] }]],
    });
    expect(mocks.getUpload).toHaveBeenLastCalledWith("notes", "owner");
    const stopped = expect(result).rejects.toMatchObject({ name: "AbortError" });
    controller.abort();
    upload.resolve({ filename: "notes.txt", mediaType: "text/plain", category: "text", extractedText: "Notes" });
    await stopped;
    expect(await answer).toBe("closed");
    expect(onFiles).not.toHaveBeenCalled();
  });

  it("expires an unanswered question and unblocks generation", async () => {
    vi.useFakeTimers();
    try {
      const { scope, toolCallId, result } = openQuestion({
        questions: [{ title: "Continue?", fields: [{ label: "Continue", type: "boolean" }] }],
      });
      await vi.advanceTimersByTimeAsync(15 * 60_000);
      expect(await result).toEqual({ status: "expired" });
      expect(await answerQuestion(scope, toolCallId, { status: "skipped" })).toBe("closed");
    } finally {
      vi.useRealTimers();
    }
  });
});
