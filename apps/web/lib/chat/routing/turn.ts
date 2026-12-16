import "server-only";
import type { UIMessage } from "ai";
import {
  readRoutingDecision,
  readTierHint,
  type RoutingDecision,
} from "@overtchat/shared";
import type { ChatRequestAction } from "@overtchat/shared";
import { getChatMessage } from "@/lib/db/chatTurns";
import { lastAssistantMetadata } from "@/lib/db/chats";
import { getModelConfig, modelConfigForUser } from "@/lib/db/modelConfigs";
import { getServerCapability } from "@/lib/db/serverCapabilities";
import { previousTierOf, routeTurn, type RouteTurnResult } from "./route";

export interface TurnRoutingInput {
  userId: string;
  chatId: string;
  messages: UIMessage[];
  action: ChatRequestAction;
  signal?: AbortSignal;
}

function textOf(message: UIMessage | undefined): string {
  if (!message) return "";
  return message.parts
    .filter((part): part is { type: "text"; text: string } => part.type === "text")
    .map((part) => part.text)
    .join("\n")
    .trim();
}

function attachmentCounts(message: UIMessage | undefined): {
  images: number;
  files: number;
} {
  if (!message) return { images: 0, files: 0 };
  let images = 0;
  let files = 0;
  for (const part of message.parts) {
    if (part.type !== "file") continue;
    if (part.mediaType.startsWith("image/")) images += 1;
    else files += 1;
  }
  return { images, files };
}

function lastUserAndPrevious(messages: UIMessage[]): {
  last: UIMessage | undefined;
  previous: UIMessage | undefined;
} {
  const users = messages.filter((message) => message.role === "user");
  return {
    last: users[users.length - 1],
    previous: users[users.length - 2],
  };
}

/**
 * The decision already made for a reply that is being redone. Regenerating a
 * reply, retrying it, or continuing the chat reuses it; anything else asks the
 * router again. A stored decision whose model no longer exists is dropped, so
 * the turn is routed fresh rather than failing.
 */
async function storedDecision({
  chatId,
  action,
}: {
  chatId: string;
  action: ChatRequestAction;
}): Promise<RoutingDecision | null> {
  let metadata: Record<string, unknown> | null = null;
  if (action.type === "regenerate") {
    const message = await getChatMessage(chatId, action.targetAssistantMessageId);
    metadata = (message?.metadata as Record<string, unknown> | undefined) ?? null;
  } else if (action.type === "retry" || action.type === "continue") {
    metadata = lastAssistantMetadata(chatId);
  }
  const decision = readRoutingDecision(metadata?.routing);
  if (!decision) return null;
  const row = await getModelConfig(decision.modelConfigId);
  if (!row || !row.enabled || row.modelType !== "chat") return null;
  return decision;
}

/**
 * Resolves this turn's model when the chat is set to Auto.
 *
 * Returns null when routing cannot run — off, unconfigured, or no tier that
 * fits the request — and the caller then runs the turn on the model the
 * request named, exactly as a manual chat would.
 */
export async function resolveTurnRouting({
  userId,
  chatId,
  messages,
  action,
  signal,
}: TurnRoutingInput): Promise<RouteTurnResult | null> {
  if (action.type !== "submit" && action.type !== "edit") {
    const reused = await storedDecision({ chatId, action });
    if (reused) {
      const row = await getModelConfig(reused.modelConfigId);
      if (row) {
        return {
          decision: reused,
          modelConfig: modelConfigForUser(row, userId),
          usage: null,
        };
      }
    }
    if (action.type !== "regenerate" && action.type !== "retry" && action.type !== "continue") {
      return null;
    }
  }

  const { last, previous } = lastUserAndPrevious(messages);
  const text = textOf(last);
  if (!text) return null;
  const attachments = attachmentCounts(last);
  const hint = action.type === "submit" || action.type === "edit" ? readTierHint(text) : null;
  const searchAvailable = getServerCapability("search").provider !== "disabled";

  return routeTurn({
    userId,
    chatId,
    text,
    previousText: textOf(previous) || null,
    images: attachments.images,
    files: attachments.files,
    toolsAvailable: searchAvailable,
    historyMessages: messages.length,
    continuation: messages.length > 1,
    previousTier: previousTierOf(messages),
    ...(hint ? { hint: hint.tier } : {}),
    signal,
  });
}
