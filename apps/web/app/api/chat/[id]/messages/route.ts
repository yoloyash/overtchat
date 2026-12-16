import { withOpenUIFallback } from "@overtchat/shared";
import { auth } from "@/lib/auth/server";
import {
  chatIsUnread,
  getChat,
  getMessagesPage,
  getMessagesWithTimes,
  markChatSeen,
} from "@/lib/db/chats";
import { withGmailEmailState } from "@/lib/integrations/gmail-emails";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) return new Response("Unauthorized", { status: 401 });

  const { id } = await params;
  const chat = await getChat(id, session.user.id);
  if (!chat) return new Response("Not found", { status: 404 });
  // Left out for a chat a person started, so older clients see no change.
  const origin = {
    ...(chat.scheduledTaskName
      ? { scheduledTaskName: chat.scheduledTaskName }
      : {}),
    // Left out until the user chooses MCP servers for the chat.
    ...(chat.mcpServerIds ? { mcpServerIds: chat.mcpServerIds } : {}),
  };

  const url = new URL(req.url);
  const supportsOpenUI = url.searchParams.get("openui") === "1";
  // An app from before chats kept an unread mark never reports a look, so
  // reading the chat is taken as one. Apps that report their own say so.
  const readingIsLooking = url.searchParams.get("tracksSeen") !== "1";
  const noteLook = () => {
    if (readingIsLooking && chatIsUnread(chat)) markChatSeen(id, session.user.id);
  };
  const cursor = url.searchParams.get("cursor") ?? undefined;
  const requestedLimit = url.searchParams.get("limit");
  if (cursor !== undefined || requestedLimit !== null) {
    const limit = requestedLimit === null ? undefined : Number(requestedLimit);
    if (
      limit !== undefined &&
      (!Number.isSafeInteger(limit) || limit < 1 || limit > 100)
    ) {
      return new Response("Invalid limit", { status: 400 });
    }
    const cursorRowId = cursor === undefined ? undefined : Number(cursor);
    if (
      cursorRowId !== undefined &&
      (!Number.isSafeInteger(cursorRowId) || cursorRowId <= 0)
    ) {
      return new Response("Invalid cursor", { status: 400 });
    }
    const page = await getMessagesPage(id, { cursor, limit });
    page.messages = withGmailEmailState(session.user.id, page.messages);
    noteLook();
    return Response.json({ ...page, messages: supportsOpenUI ? page.messages : withOpenUIFallback(page.messages), projectId: chat.projectId, kind: chat.kind, modelConfigId: chat.modelConfigId, modelSelectionMode: chat.modelSelectionMode, ...origin });
  }

  // Compatibility path for existing mobile clients. New clients should use
  // cursor pagination so opening a chat never transfers unbounded history.
  // Message times are an added field that older clients ignore.
  const history = await getMessagesWithTimes(id);
  const messages = withGmailEmailState(session.user.id, history.messages);
  noteLook();
  return Response.json({ messages: supportsOpenUI ? messages : withOpenUIFallback(messages), messageTimes: history.messageTimes, projectId: chat.projectId, kind: chat.kind, modelConfigId: chat.modelConfigId, modelSelectionMode: chat.modelSelectionMode, ...origin });
}
