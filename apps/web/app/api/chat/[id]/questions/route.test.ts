import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  answerQuestion: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/server", () => ({
  auth: { api: { getSession: mocks.getSession } },
}));
vi.mock("@/lib/db/uploads", () => ({
  getUpload: vi.fn(),
  readFetchedImage: vi.fn(),
}));
vi.mock("@/lib/chat/question-tools", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/chat/question-tools")>()),
  answerQuestion: mocks.answerQuestion,
}));

import { POST } from "./route";

const streamId = "6f1c8f9e-2a4b-4c3d-9e8f-0a1b2c3d4e5f";
const answer = {
  streamId,
  toolCallId: "ask-1",
  response: { status: "answered", answers: [[true]] },
};

function context(id = "chat") {
  return { params: Promise.resolve({ id }) };
}

function request(body: BodyInit, contentType = "application/json") {
  return new Request("http://server.test/api/chat/chat/questions", {
    method: "POST",
    headers: { "Content-Type": contentType },
    body,
  });
}

describe("chat question answer API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getSession.mockResolvedValue({ user: { id: "owner" } });
    mocks.answerQuestion.mockResolvedValue("accepted");
  });

  it("requires authentication", async () => {
    mocks.getSession.mockResolvedValue(null);

    const response = await POST(request(JSON.stringify(answer)), context());

    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ code: "unauthorized" });
    expect(mocks.answerQuestion).not.toHaveBeenCalled();
  });

  it("accepts only JSON", async () => {
    const response = await POST(
      request(JSON.stringify(answer), "text/plain"),
      context(),
    );

    expect(response.status).toBe(415);
    expect(mocks.answerQuestion).not.toHaveBeenCalled();
  });

  it("rejects an oversized body without parsing it", async () => {
    const response = await POST(
      request(`{"padding":"${"x".repeat(400_001)}"}`),
      context(),
    );

    expect(response.status).toBe(413);
    expect(mocks.answerQuestion).not.toHaveBeenCalled();
  });

  it("rejects malformed answers", async () => {
    for (const body of [
      "not json",
      JSON.stringify({ ...answer, streamId: "not-a-uuid" }),
      JSON.stringify({ ...answer, response: { status: "maybe" } }),
      JSON.stringify({
        ...answer,
        response: { status: "answered", answers: [[{ start: "2026-01-01" }]] },
      }),
    ]) {
      const response = await POST(request(body), context());
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        code: "invalid_question_answer",
      });
    }
    expect(mocks.answerQuestion).not.toHaveBeenCalled();
  });

  it("passes the signed-in user's answer to the waiting reply", async () => {
    const response = await POST(request(JSON.stringify(answer)), context("c1"));

    expect(response.status).toBe(204);
    expect(mocks.answerQuestion).toHaveBeenCalledWith(
      { userId: "owner", chatId: "c1", streamId },
      "ask-1",
      answer.response,
    );
  });

  it("reports a closed question and an answer the question rejects", async () => {
    mocks.answerQuestion.mockResolvedValueOnce("closed");
    const closed = await POST(request(JSON.stringify(answer)), context());
    expect(closed.status).toBe(409);
    expect(await closed.json()).toMatchObject({ code: "question_closed" });

    mocks.answerQuestion.mockResolvedValueOnce("invalid");
    const invalid = await POST(request(JSON.stringify(answer)), context());
    expect(invalid.status).toBe(422);
    expect(await invalid.json()).toMatchObject({
      code: "invalid_question_answer",
    });
  });
});
