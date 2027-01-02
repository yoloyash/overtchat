import { auth } from "@/lib/auth/server";
import { markChatSeen } from "@/lib/db/chats";
import { markScheduledRunsSeen } from "@/lib/db/scheduledTasks";

/** The owner has the chat in front of them: its replies are no longer new. */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) return new Response("Unauthorized", { status: 401 });

  const { id } = await params;
  if (!markChatSeen(id, session.user.id)) {
    return new Response("Not found", { status: 404 });
  }
  markScheduledRunsSeen(session.user.id, id);
  return new Response(null, { status: 204 });
}
