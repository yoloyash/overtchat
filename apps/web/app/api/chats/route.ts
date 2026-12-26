import { auth } from "@/lib/auth/server";
import { chatIsUnread, listChats } from "@/lib/db/chats";
import type { ChatListItem } from "@/lib/queries/chats";

export async function GET(req: Request) {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) return new Response("Unauthorized", { status: 401 });

  const rows = await listChats(session.user.id);
  const items: ChatListItem[] = rows.map((c) => ({
    id: c.id,
    title: c.title,
    pinned: c.pinned,
    kind: c.kind,
    projectId: c.projectId,
    updatedAt: c.updatedAt.getTime(),
    ...(c.scheduledTaskName ? { scheduledTaskName: c.scheduledTaskName } : {}),
    ...(chatIsUnread(c) ? { unread: true } : {}),
  }));
  return Response.json({ chats: items });
}
