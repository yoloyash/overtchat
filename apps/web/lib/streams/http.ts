import "server-only";
import { UI_MESSAGE_STREAM_HEADERS } from "ai";
import { readReply } from "@/lib/streams/reply-events";

/**
 * Whether the client that sends a message wants a receipt naming the reply
 * instead of the reply as the response body. It asks by accepting JSON, which
 * a server from before receipts ignores, so one client works with both.
 */
export function wantsReplyReceipt(req: Request): boolean {
  const accept = req.headers.get("accept") ?? "";
  return accept.split(",")[0]?.split(";")[0]?.trim().toLowerCase() ===
    "application/json";
}

/**
 * The events of a reply in progress after number `after`, as an event stream.
 * Null when this process holds no events for the reply: it ended, or it ran
 * in a process that is gone.
 */
export function replyStreamResponse(
  streamId: string,
  after = 0,
): Response | null {
  const stream = readReply(streamId, after);
  if (!stream) return null;

  const headers = new Headers(UI_MESSAGE_STREAM_HEADERS);
  headers.set("Content-Encoding", "none");
  headers.set("X-OvertChat-Stream-Id", streamId);
  return new Response(stream.pipeThrough(new TextEncoderStream()), { headers });
}
