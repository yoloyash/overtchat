import assert from "node:assert/strict";
import { test } from "node:test";
import {
  answeredQuestion,
  questionAnswerRows,
  questionFilesFit,
} from "../src/chat-questions.ts";

const words = { yes: "Yes", no: "No" };

function input(fields, title = "Question") {
  return { questions: [{ title, fields }] };
}

test("keeps new answers and their linked files readable", () => {
  const files = [
    {
      url: "/api/uploads/brief",
      filename: "brief.txt",
      mediaType: "text/plain",
    },
  ];
  const rows = questionAnswerRows(
    input([
      { type: "file", label: "Document" },
      { type: "boolean", label: "Continue" },
    ]),
    {
      status: "answered",
      answers: [[{ uploads: ["/api/uploads/brief"] }, false]],
      files,
    },
    words,
  );

  assert.equal(rows[0].value, "brief.txt");
  assert.deepEqual(rows[0].files, files);
  assert.equal(rows[1].value, "No");
});

test("treats malformed saved parts as closed instead of throwing", () => {
  const part = {
    type: "tool-ask_question",
    toolCallId: "ask",
    state: "output-available",
    input: input([{ type: "text", label: "Detail" }]),
    output: { status: "answered" },
  };

  assert.equal(answeredQuestion(part), null);
  assert.deepEqual(
    questionAnswerRows(part.input, { status: "answered", answers: [], files: [] }, words),
    [],
  );
});

test("normalizes an answered output without a files array", () => {
  const part = {
    type: "tool-ask_question",
    toolCallId: "ask",
    state: "output-available",
    input: input([{ type: "text", label: "Detail" }]),
    output: { status: "answered", answers: [["Done"]] },
  };

  assert.deepEqual(answeredQuestion(part)?.files, []);
});

test("checks file capacity before uploading", () => {
  const multi = input([{ type: "file", label: "Documents", maxFiles: 3 }]);
  const one = input([{ type: "file", label: "Document" }]);
  const twoFields = input([
    { type: "file", label: "First", maxFiles: 3 },
    { type: "file", label: "Second", maxFiles: 3 },
  ]);

  assert.equal(questionFilesFit(multi, [[{ uploads: ["/api/uploads/a"] }]], 0, 0, 2), null);
  assert.equal(questionFilesFit(multi, [[{ uploads: ["/api/uploads/a"] }]], 0, 0, 3), 3);
  assert.equal(questionFilesFit(one, [[{ uploads: ["/api/uploads/a"] }]], 0, 0, 1), null);
  assert.equal(questionFilesFit(one, [[{ uploads: ["/api/uploads/a"] }]], 0, 0, 2), 1);
  assert.equal(
    questionFilesFit(
      twoFields,
      [[{ uploads: ["/api/uploads/a"] }, { uploads: ["/api/uploads/b"] }]],
      0,
      1,
      2,
    ),
    3,
  );
});
