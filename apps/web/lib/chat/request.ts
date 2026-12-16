import { safeValidateUIMessages, type UIMessage } from "ai";
import {
  REASONING_EFFORTS,
  MODEL_SELECTION_MODES,
  isModelSelectionMode,
  readOpenUIAction,
  type ModelSelectionMode,
  type OpenUIAction,
  IMAGE_SIZES, IMAGE_QUALITIES, type ImageGenerationOptions,
  type ChatReasoningLevel,
  type ChatRequestAction,
} from "@overtchat/shared";
import { createHash } from "node:crypto";
import { z } from "zod";

/** More servers than anyone runs; it only bounds what a request may store. */
const MAX_CHAT_MCP_SERVERS = 100;

const ChatRequestActionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("submit") }),
  z.object({ type: z.literal("compact") }),
  z.object({
    type: z.literal("continue"),
    targetAssistantMessageId: z.string().trim().min(1),
  }),
  z.object({
    type: z.literal("edit"),
    targetUserMessageId: z.string().trim().min(1),
  }),
  z.object({
    type: z.literal("regenerate"),
    targetAssistantMessageId: z.string().trim().min(1),
  }),
  z.object({
    type: z.literal("retry"),
    userMessageId: z.string().trim().min(1),
  }),
]);

const ChatRequestEnvelopeSchema = z.object({
  messages: z.unknown(),
  modelConfigId: z.string().trim().min(1, "Missing modelConfigId"),
  chatId: z.string().trim().min(1, "Missing chatId"),
  // Optional for wire compatibility with released clients. Current clients
  // mint one UUID per user intent so a repeated POST can attach to the same
  // generation instead of starting a second model call.
  clientRequestId: z.string().trim().min(1).max(200).optional(),
  webSearchEnabled: z.boolean().optional().default(true),
  forceSearch: z.boolean().optional(),
  openuiSupported: z.boolean().optional().default(false),
  openuiEnabled: z.boolean().optional().default(false),
  openuiAction: z.unknown().optional(),
  forceOpenUI: z.boolean().optional(),
  // Set once the user turns Gmail on in this chat. Clients without the
  // command leave it out, and the conversation itself is read instead.
  gmailEnabled: z.boolean().optional(),
  // The same, for Google Calendar.
  calendarEnabled: z.boolean().optional(),
  // The MCP servers the user has on in this chat. A client without the
  // picker leaves it out, and the chat keeps what it had.
  mcpServerIds: z
    .array(z.string().trim().min(1).max(200))
    .max(MAX_CHAT_MCP_SERVERS)
    .optional(),
  // How the user chose to pick this chat's model: `manual` runs the model the
  // client names, `auto` lets the server route each turn. Absent keeps what
  // the chat had, and a value this server does not know is ignored rather
  // than rejected, so a newer client still works here.
  modelSelectionMode: z.enum(MODEL_SELECTION_MODES).nullish(),
  documentsSupported: z.boolean().optional().default(false),
  codeExecutionSupported: z.boolean().optional().default(false),
  // The client shows an email a model wrote as a card the user sends from.
  // One that does not is given a draft saved in Gmail instead.
  gmailComposeSupported: z.boolean().optional().default(false),
  // The client has the Scheduled page. One that does not is not offered the
  // skill that sets tasks up, since it could not show or change them.
  scheduledTasksSupported: z.boolean().optional().default(false),
  imageGeneration: z.object({
    size: z.enum(IMAGE_SIZES).default("auto"),
    quality: z.enum(IMAGE_QUALITIES).default("auto"),
  }).optional(),
  // Accepted during the mobile rollout. `true` maps cleanly to the new
  // one-message action; `false` now means the normal automatic policy.
  searchEnabled: z.boolean().optional(),
  timeZone: z.string().trim().min(1).max(100).optional(),
  projectId: z.string().nullable().optional(),
  action: ChatRequestActionSchema.optional(),
  reasoningLevel: z
    .enum(["default", "off", "on", ...REASONING_EFFORTS])
    .optional()
    .default("default"),
  // Kept as a wire-compatibility input for already-open web clients and
  // released mobile clients. New clients send `action` explicitly.
  trigger: z
    .enum(["submit-message", "regenerate-message"])
    .optional()
    .default("submit-message"),
  messageId: z.string().optional(),
  temporary: z.boolean().optional().default(false),
  responseStyle: z.enum(["text", "voice"]).optional().default("text"),
});

export interface ParsedChatRequest {
  messages: UIMessage[];
  modelConfigId: string;
  chatId: string;
  clientRequestId: string;
  webSearchEnabled: boolean;
  forceSearch: boolean;
  openuiSupported?: boolean;
  openuiEnabled?: boolean;
  openuiAction?: OpenUIAction;
  forceOpenUI?: boolean;
  gmailEnabled?: boolean;
  calendarEnabled?: boolean;
  /** Absent when the client made no choice for the chat. */
  mcpServerIds?: string[];
  /** Absent when the client made no choice; null clears the chat's mode. */
  modelSelectionMode?: ModelSelectionMode | null;
  documentsSupported?: boolean;
  codeExecutionSupported?: boolean;
  gmailComposeSupported?: boolean;
  scheduledTasksSupported?: boolean;
  imageGeneration?: ImageGenerationOptions;
  timeZone?: string;
  projectId?: string | null;
  action: ChatRequestAction;
  reasoningLevel: ChatReasoningLevel;
  temporary: boolean;
  responseStyle?: "text" | "voice";
}

export class ChatRequestError extends Error {
  readonly status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "ChatRequestError";
    this.status = status;
  }
}

export function chatRequestFingerprint({
  messages,
  modelConfigId,
  chatId,
  webSearchEnabled,
  forceSearch,
  openuiSupported = false,
  openuiEnabled = false,
  openuiAction,
  forceOpenUI = false,
  gmailEnabled = false,
  calendarEnabled = false,
  mcpServerIds,
  modelSelectionMode,
  documentsSupported = false,
  codeExecutionSupported = false,
  gmailComposeSupported = false,
  scheduledTasksSupported = false,
  imageGeneration,
  timeZone,
  projectId,
  action,
  reasoningLevel,
  temporary,
  responseStyle = "text",
}: ParsedChatRequest): string {
  return createHash("sha256")
    .update(
      JSON.stringify({
        messages,
        modelConfigId,
        chatId,
        webSearchEnabled,
        forceSearch,
        openuiSupported,
        openuiEnabled,
        openuiAction,
        forceOpenUI,
        gmailEnabled,
        calendarEnabled,
        documentsSupported,
        codeExecutionSupported,
        gmailComposeSupported,
        // Left out when off, so requests from before it existed hash the same.
        ...(scheduledTasksSupported ? { scheduledTasksSupported } : {}),
        ...(mcpServerIds ? { mcpServerIds } : {}),
        ...(modelSelectionMode ? { modelSelectionMode } : {}),
        imageGeneration,
        timeZone: timeZone ?? null,
        projectId: projectId ?? null,
        action,
        reasoningLevel,
        temporary,
        responseStyle,
      }),
    )
    .digest("hex");
}

export async function parseChatRequest(
  req: Request,
): Promise<ParsedChatRequest> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    throw new ChatRequestError("Invalid JSON body");
  }

  const envelope = ChatRequestEnvelopeSchema.safeParse(body);
  if (!envelope.success) {
    throw new ChatRequestError(
      envelope.error.issues[0]?.message ?? "Invalid chat request",
    );
  }

  const validated = await safeValidateUIMessages({
    messages: envelope.data.messages,
  });
  if (!validated.success) {
    throw new ChatRequestError("Invalid chat messages");
  }
  if (validated.data.length === 0) {
    throw new ChatRequestError("No messages");
  }

  const last = validated.data[validated.data.length - 1];
  if (
    last.role !== "user" &&
    envelope.data.action?.type !== "compact" &&
    envelope.data.action?.type !== "continue"
  ) {
    throw new ChatRequestError("The final message must be a user message");
  }

  const action =
    envelope.data.action ??
    legacyChatRequestAction({
      trigger: envelope.data.trigger,
      messageId: envelope.data.messageId,
      userMessageId: last.id,
    });
  if (
    action.type === "continue" &&
    (last.role !== "assistant" || action.targetAssistantMessageId !== last.id)
  ) {
    throw new ChatRequestError("Chat action does not match the assistant message");
  }
  if (
    (action.type === "edit" && action.targetUserMessageId !== last.id) ||
    (action.type === "retry" && action.userMessageId !== last.id)
  ) {
    throw new ChatRequestError("Chat action does not match the user message");
  }

  const openuiAction = readOpenUIAction(envelope.data.openuiAction);
  if (envelope.data.openuiAction !== undefined && (!openuiAction || action.type !== "submit" || !envelope.data.openuiSupported)) {
    throw new ChatRequestError("Invalid interactive UI action");
  }
  const { searchEnabled } = envelope.data;
  const modelSelectionMode = readSelectionMode(envelope.data.modelSelectionMode);
  const forceSearch = envelope.data.forceSearch ?? searchEnabled ?? false;
  return {
    messages: validated.data,
    modelConfigId: envelope.data.modelConfigId,
    chatId: envelope.data.chatId,
    clientRequestId: envelope.data.clientRequestId ?? crypto.randomUUID(),
    webSearchEnabled: envelope.data.webSearchEnabled,
    forceSearch: envelope.data.webSearchEnabled && forceSearch,
    openuiSupported: envelope.data.openuiSupported,
    openuiEnabled: envelope.data.openuiSupported && envelope.data.openuiEnabled,
    openuiAction,
    forceOpenUI: envelope.data.openuiSupported && Boolean(envelope.data.forceOpenUI),
    gmailEnabled: Boolean(envelope.data.gmailEnabled),
    calendarEnabled: Boolean(envelope.data.calendarEnabled),
    ...(envelope.data.mcpServerIds
      ? { mcpServerIds: [...new Set(envelope.data.mcpServerIds)] }
      : {}),
    ...(modelSelectionMode !== undefined ? { modelSelectionMode } : {}),
    documentsSupported: envelope.data.documentsSupported,
    codeExecutionSupported: envelope.data.codeExecutionSupported,
    gmailComposeSupported: envelope.data.gmailComposeSupported,
    scheduledTasksSupported: envelope.data.scheduledTasksSupported,
    imageGeneration: envelope.data.imageGeneration,
    timeZone: envelope.data.timeZone,
    projectId: envelope.data.projectId,
    action,
    reasoningLevel: envelope.data.reasoningLevel,
    temporary: envelope.data.temporary,
    responseStyle: envelope.data.responseStyle,
  };
}

/**
 * Reads the selection mode a request asks the chat to carry. `null` clears it
 * back to manual, a known mode sets it, and anything else is treated as if the
 * client had said nothing, never as an error.
 */
function readSelectionMode(
  requested: string | null | undefined,
): ModelSelectionMode | null | undefined {
  if (requested === null) return null;
  if (requested === undefined) return undefined;
  return isModelSelectionMode(requested) ? requested : undefined;
}

function legacyChatRequestAction({
  trigger,
  messageId,
  userMessageId,
}: {
  trigger: "submit-message" | "regenerate-message";
  messageId?: string;
  userMessageId: string;
}): ChatRequestAction {
  if (trigger === "regenerate-message") {
    return messageId
      ? { type: "regenerate", targetAssistantMessageId: messageId }
      : { type: "retry", userMessageId };
  }
  return messageId
    ? { type: "edit", targetUserMessageId: messageId }
    : { type: "submit" };
}
