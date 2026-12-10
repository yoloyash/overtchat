import "server-only";
import { and, eq, sql } from "drizzle-orm";
import type { UIMessage } from "ai";
import { copyMessagesForFork, forkTitle } from "@/lib/chat/fork";
import { db } from "@/lib/db/client";
import { chats, messages } from "@/lib/db/schema";
import { extractSearchText } from "@/lib/search/extract";

export type ForkChatResult =
  | { id: string }
  | "not-found"
  | "message-not-found"
  | "not-a-reply";

/**
 * Starts a chat from another one: the conversation up to and including one
 * reply, with the source's project, model and kind. The source is left as it
 * is. The copies keep their sent times and reference the same uploads, which
 * stay for as long as any message does. Usage stays with the chat that spent
 * it, and a share or a pin is not carried over.
 */
export function forkChat({
  chatId,
  userId,
  messageId,
}: {
  chatId: string;
  userId: string;
  messageId: string;
}): ForkChatResult {
  return db.transaction((tx) => {
    const source = tx
      .select()
      .from(chats)
      .where(and(eq(chats.id, chatId), eq(chats.userId, userId)))
      .get();
    if (!source) return "not-found";

    const target = tx.get<{ rowId: number; role: string }>(sql`
      SELECT rowid AS rowId, ${messages.role} AS role
      FROM ${messages}
      WHERE ${messages.chatId} = ${chatId}
        AND ${messages.id} = ${messageId}
    `);
    if (!target) return "message-not-found";
    if (target.role !== "assistant") return "not-a-reply";

    const rows = tx
      .select()
      .from(messages)
      .where(
        and(
          eq(messages.chatId, chatId),
          sql`${messages}.rowid <= ${target.rowId}`,
        ),
      )
      .orderBy(sql`${messages}.rowid`)
      .all();
    const copies = copyMessagesForFork(
      rows.map(
        (row): UIMessage => ({
          id: row.id,
          role: row.role,
          parts: row.parts as UIMessage["parts"],
          ...(row.metadata ? { metadata: row.metadata } : {}),
        }),
      ),
      () => crypto.randomUUID(),
    );

    const id = crypto.randomUUID();
    tx.insert(chats)
      .values({
        id,
        userId,
        projectId: source.projectId,
        title: forkTitle(source.title),
        modelConfigId: source.modelConfigId,
        mcpServerIds: source.mcpServerIds,
        kind: source.kind,
      })
      .run();

    copies.forEach((copy, index) => {
      const parts = rows[index].parts;
      tx.insert(messages)
        .values({
          id: copy.id,
          chatId: id,
          role: rows[index].role,
          parts,
          metadata: copy.metadata as Record<string, unknown> | undefined,
          createdAt: rows[index].createdAt,
        })
        .run();
      const content = extractSearchText(parts);
      if (content) {
        tx.run(sql`
          INSERT INTO messages_fts (content, message_id, chat_id, user_id)
          VALUES (${content}, ${copy.id}, ${id}, ${userId})
        `);
      }
    });

    return { id };
  });
}
