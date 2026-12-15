import { auth } from "@/lib/auth/server";
import {
  answerQuestion,
  MAX_QUESTION_ANSWER_BYTES,
  questionAnswerSchema,
} from "@/lib/chat/question-tools";
import { readLimitedText } from "@/lib/read-limited-body";

/** Answers or skips a question that a running reply in this chat is waiting on. */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session)
    return problem(401, "unauthorized", "Sign in to answer this question");
  const contentType = req.headers.get("content-type")?.split(";", 1)[0];
  if (contentType?.trim().toLowerCase() !== "application/json")
    return problem(415, "invalid_question_answer", "Expected a JSON answer");
  if (!req.body) return problem(400, "invalid_question_answer", "Missing answer");

  const body = await readLimitedText(req, MAX_QUESTION_ANSWER_BYTES);
  if (body === null)
    return problem(413, "invalid_question_answer", "Answer is too large");
  const parsed = questionAnswerSchema.safeParse(parseJson(body));
  if (!parsed.success)
    return problem(400, "invalid_question_answer", "Invalid answer");

  const { id } = await params;
  const { streamId, toolCallId, response } = parsed.data;
  const result = await answerQuestion(
    { userId: session.user.id, chatId: id, streamId },
    toolCallId,
    response,
  );
  if (result === "closed")
    return problem(409, "question_closed", "Question is no longer open");
  if (result === "invalid")
    return problem(
      422,
      "invalid_question_answer",
      "Invalid answer or unavailable attachment",
    );
  return new Response(null, { status: 204 });
}

function problem(status: number, code: string, error: string) {
  return Response.json({ code, error }, { status });
}

function parseJson(body: string): unknown {
  try {
    return JSON.parse(body);
  } catch {
    return undefined;
  }
}
