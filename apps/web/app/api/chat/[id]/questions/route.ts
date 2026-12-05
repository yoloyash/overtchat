import { auth } from "@/lib/auth/server";
import { answerQuestion, questionAnswerSchema } from "@/lib/chat/question-tools";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) return problem(401, "unauthorized", "Sign in to answer this question");
  if (req.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase() !== "application/json")
    return problem(415, "invalid_question_answer", "Expected a JSON answer");

  // Reject oversized answer bodies even if the request uses chunked encoding.
  const reader = req.body?.getReader();
  if (!reader) return problem(400, "invalid_question_answer", "Missing answer");
  const decoder = new TextDecoder();
  let bytes = 0;
  let body = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > 400_000) {
      void reader.cancel();
      return problem(413, "invalid_question_answer", "Answer is too large");
    }
    body += decoder.decode(value, { stream: true });
  }
  body += decoder.decode();
  const parsed = questionAnswerSchema.safeParse(parseJson(body));
  if (!parsed.success) return problem(400, "invalid_question_answer", "Invalid answer");

  const { id } = await params;
  const { streamId, toolCallId, response } = parsed.data;
  const result = await answerQuestion({ userId: session.user.id, chatId: id, streamId }, toolCallId, response);
  if (result === "closed") return problem(409, "question_closed", "Question is no longer open");
  if (result === "invalid") return problem(422, "invalid_question_answer", "Invalid answer or unavailable attachment");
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
