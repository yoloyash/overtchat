import type { QuestionFile, QuestionValue } from "@overtchat/shared";

/** A question the user has started but not sent, kept across row recycling. */
export type QuestionDraft = {
  step: number;
  answers: QuestionValue[][];
  uploads: QuestionFile[];
};

const MAX_DRAFTS = 50;
const drafts = new Map<string, QuestionDraft>();

export function questionDraftKey(
  chatId: string,
  streamId: string,
  toolCallId: string,
): string {
  return `${chatId}:${streamId}:${toolCallId}`;
}

export function readQuestionDraft(key: string): QuestionDraft | undefined {
  return drafts.get(key);
}

export function saveQuestionDraft(key: string, draft: QuestionDraft): void {
  drafts.delete(key);
  drafts.set(key, draft);
  while (drafts.size > MAX_DRAFTS) {
    const oldest = drafts.keys().next().value;
    if (oldest === undefined) break;
    drafts.delete(oldest);
  }
}

export function clearQuestionDraft(key: string): void {
  drafts.delete(key);
}
