import { auth } from "@/lib/auth/server";
import { getChat } from "@/lib/db/chats";
import { failChatStream, getChatGeneration } from "@/lib/db/chatTurns";
import * as cancelRegistry from "@/lib/streams/cancel-registry";
import { replyStreamResponse } from "@/lib/streams/http";

export const maxDuration = 300;

/**
 * Reads a reply in progress.
 *
 * `?stream=<id>&after=<n>` reads one reply from event `n` on; a client that
 * lost its connection passes the number of the last event it received. Without
 * `stream`, the chat's running reply is read from its start, which is what
 * clients from before numbered events do.
 *
 * 204 means there are no events to read: the reply ended some minutes ago,
 * or never ran here.
 * The generation's status says which.
 */
export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session)
    return new Response("Unauthorized", { status: 401 });

  const { id } = await params;
  const chat = await getChat(id, session.user.id);
  if (!chat) return new Response("Not found", { status: 404 });

  const query = new URL(req.url).searchParams;
  const requested = query.get("stream");
  let after = 0;
  if (requested) {
    const generation = await getChatGeneration(requested, session.user.id);
    if (!generation || generation.chatId !== id) {
      return new Response("Not found", { status: 404 });
    }
    const parsed = Number(query.get("after") ?? "0");
    if (!Number.isSafeInteger(parsed) || parsed < 0) {
      return new Response("Invalid event number", { status: 400 });
    }
    after = parsed;
  }
  const streamId = requested ?? chat.activeStreamId;
  if (!streamId) return new Response(null, { status: 204 });

  const response = replyStreamResponse(streamId, after);
  if (response) return response;

  // The chat still names this reply as running, yet nothing in this process
  // is producing it: the process that was has gone. Record that, or the chat
  // would wait on it for ever.
  if (chat.activeStreamId === streamId && !cancelRegistry.has(streamId)) {
    failChatStream({
      chatId: id,
      streamId,
      error: "Generation stream was no longer available.",
    });
  }
  return new Response(null, { status: 204 });
}
