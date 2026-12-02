import { z } from "zod";
import { auth } from "@/lib/auth/server";
import { forkChat } from "@/lib/db/chatFork";

const bodySchema = z.object({ messageId: z.string().min(1).max(200) });

/** Starts a chat from this one, up to and including one of its replies. */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) return new Response("Unauthorized", { status: 401 });

  const { id } = await params;
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return new Response("Invalid request", { status: 400 });

  const result = forkChat({
    chatId: id,
    userId: session.user.id,
    messageId: parsed.data.messageId,
  });
  if (result === "not-found") return new Response("Not found", { status: 404 });
  if (result === "message-not-found") {
    // An edit or a regeneration removed the reply after the client showed it.
    return new Response("Message is no longer in this chat", { status: 409 });
  }
  if (result === "not-a-reply") {
    return new Response("A chat forks from a reply", { status: 400 });
  }
  return Response.json(result, { status: 201 });
}
