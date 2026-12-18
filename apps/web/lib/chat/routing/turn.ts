import "server-only";
import type { UIMessage } from "ai";
import type {
  ChatRequestAction,
  ImageGenerationOptions,
  RouterMessageInput,
} from "@overtchat/shared";
import { getServerCapability } from "@/lib/db/serverCapabilities";
import { getImageCapability } from "@/lib/images/tools";
import { routeTurn, type RouteTurnResult } from "./route";
import type { ConditionScorer } from "./types";

export interface TurnRoutingInput {
  userId: string;
  chatId: string;
  messages: UIMessage[];
  action: ChatRequestAction;
  signal?: AbortSignal;
  /** The chat model tools actually offered for this turn. */
  webSearchEnabled?: boolean;
  forceSearch?: boolean;
  imageGeneration?: ImageGenerationOptions;
  gmailEnabled?: boolean;
  calendarEnabled?: boolean;
  forceOpenUI?: boolean;
  openuiEnabled?: boolean;
  /** Injected in tests so scoring runs without a provider. */
  scorer?: ConditionScorer;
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

function branchOf(messages: UIMessage[]): RouterMessageInput[] {
  const branch: RouterMessageInput[] = [];
  for (const message of messages) {
    if (message.role !== "user" && message.role !== "assistant") continue;
    const content = textOf(message);
    if (!content) continue;
    branch.push({ role: message.role, content });
  }
  return branch;
}

function userMessages(messages: UIMessage[]): UIMessage[] {
  return messages.filter((message) => message.role === "user");
}

/**
 * Resolves this turn's model when the chat is set to Auto.
 *
 * Every turn resolves fresh — submitting, editing, regenerating, retrying, and
 * continuing all ask the resolver again. A previous turn's decision is never
 * reused, so a follow-up that escalates can switch models.
 *
 * Returns null when routing cannot run — off, unconfigured, or no usable
 * model — and the caller then runs the turn on the model the request named,
 * exactly as a manual chat would.
 */
export async function resolveTurnRouting({
  userId,
  chatId,
  messages,
  action,
  signal,
  webSearchEnabled,
  forceSearch,
  imageGeneration,
  gmailEnabled,
  calendarEnabled,
  forceOpenUI,
  openuiEnabled,
  scorer,
}: TurnRoutingInput): Promise<RouteTurnResult | null> {
  // Compaction is housekeeping, not a routed chat turn.
  if (action.type === "compact") return null;

  const users = userMessages(messages);
  const last = users[users.length - 1];
  const previous = users[users.length - 2];
  const text = textOf(last);
  if (!text) return null;

  const attachments = attachmentCounts(last);
  const searchAvailable = getServerCapability("search").provider !== "disabled";
  const imageAvailable = getImageCapability().available;
  const toolsAvailable =
    (searchAvailable &&
      ((webSearchEnabled ?? true) || Boolean(forceSearch))) ||
    (imageAvailable && Boolean(imageGeneration)) ||
    Boolean(gmailEnabled || calendarEnabled || forceOpenUI || openuiEnabled);

  return routeTurn({
    userId,
    chatId,
    text,
    previousText: textOf(previous) || null,
    images: attachments.images,
    files: attachments.files,
    toolsAvailable,
    historyMessages: messages.length,
    continuation: messages.length > 1,
    branch: branchOf(messages),
    latestUserMessage: { role: "user", content: text },
    ...(scorer ? { scorer } : {}),
    signal,
  });
}
