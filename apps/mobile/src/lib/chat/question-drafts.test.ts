import { expect, it } from "vitest";
import {
  clearQuestionDraft,
  questionDraftKey,
  readQuestionDraft,
  saveQuestionDraft,
} from "./question-drafts";

it("keeps a question draft across row recycling", () => {
  const key = questionDraftKey("chat", "stream", "call");
  const draft = {
    step: 1,
    answers: [["Date"], [null]],
    uploads: [],
  };

  saveQuestionDraft(key, draft);
  expect(readQuestionDraft(key)).toEqual(draft);

  clearQuestionDraft(key);
  expect(readQuestionDraft(key)).toBeUndefined();
});
