import { readOpenUIAction } from "@overtchat/shared";
import type { UIMessage } from "ai";
import { copyContextCheckpoint } from "./context-checkpoint";

const FORK_TITLE_SUFFIX = " (fork)";
const CHAT_TITLE_MAX_LENGTH = 200;

/**
 * A fork is named after its chat. One without a title stays without, so its
 * next turn names it like any new chat.
 */
export function forkTitle(title: string | null): string | null {
  const base = title?.trim();
  if (!base) return null;
  return (
    base.slice(0, CHAT_TITLE_MAX_LENGTH - FORK_TITLE_SUFFIX.length).trimEnd() +
    FORK_TITLE_SUFFIX
  );
}

/**
 * Copies a conversation's messages for another chat. Message IDs are unique
 * across chats, so every copy takes a new one, and what a message says about
 * another by ID follows it: the interface action a user message answered, and
 * the context checkpoint a reply owns.
 */
export function copyMessagesForFork(
  messages: UIMessage[],
  newId: () => string,
): UIMessage[] {
  const ids = new Map(messages.map((message) => [message.id, newId()]));
  const copies: UIMessage[] = messages.map((message) => ({
    ...message,
    id: ids.get(message.id)!,
  }));
  return copies.map((copy, index) => {
    const source = messages[index].metadata as
      Record<string, unknown> | undefined;
    if (!source) return copy;
    const metadata = { ...source };

    const action = readOpenUIAction(metadata.openuiAction);
    const actionMessageId = action && ids.get(action.messageId);
    if (action && actionMessageId) {
      metadata.openuiAction = { ...action, messageId: actionMessageId };
    } else {
      delete metadata.openuiAction;
    }

    const checkpoint = copyContextCheckpoint(messages, copies, index);
    if (checkpoint) metadata.contextCheckpoint = checkpoint;
    else delete metadata.contextCheckpoint;

    return { ...copy, metadata };
  });
}
