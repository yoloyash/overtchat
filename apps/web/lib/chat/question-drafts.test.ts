import { describe, expect, it } from "vitest";
import {
  clearQuestionDraft,
  questionDraftKey,
  readQuestionDraft,
  saveQuestionDraft,
} from "./question-drafts";

describe("question drafts", () => {
  it("survives a component unmount under the same question", () => {
    const key = questionDraftKey("chat", "stream", "call");
    const draft = {
      step: 1,
      answers: [["Date"], [null]],
      uploads: [
        {
          url: "/api/uploads/brief",
          filename: "brief.txt",
          mediaType: "text/plain",
        },
      ],
    };

    saveQuestionDraft(key, draft);
    expect(readQuestionDraft(key)).toEqual(draft);

    clearQuestionDraft(key);
    expect(readQuestionDraft(key)).toBeUndefined();
  });

  it("keeps only the most recent drafts", () => {
    for (let index = 0; index < 55; index++) {
      saveQuestionDraft(questionDraftKey("chat", "stream", `call-${index}`), {
        step: 0,
        answers: [[String(index)]],
        uploads: [],
      });
    }

    expect(
      readQuestionDraft(questionDraftKey("chat", "stream", "call-0")),
    ).toBeUndefined();
    expect(
      readQuestionDraft(questionDraftKey("chat", "stream", "call-54")),
    ).toBeDefined();
  });
});
