import type { UIMessage } from "ai";
import type { ModelCapabilities, ModelReasoningLevel } from "./models";

export const CHAT_KINDS = ["text", "voice"] as const;
export type ChatKind = (typeof CHAT_KINDS)[number];

/** How long the server lets a chat title take before giving up. */
export const CHAT_TITLE_TIMEOUT_MS = 45_000;
export const CHAT_TITLE_POLL_MS = 2_000;
/** The title timeout plus room for the clocks of server and client to differ. */
const CHAT_TITLE_PENDING_MS = CHAT_TITLE_TIMEOUT_MS + 15_000;

/**
 * A title is generated beside the first reply and can land after it. A chat
 * list holding a recently updated chat without a title is asked for again
 * until the title arrives or can no longer be on its way.
 */
export function chatTitleRefetchInterval(
  chats: readonly { title: string | null; updatedAt: number }[] | undefined,
  now = Date.now(),
): number | false {
  return chats?.some(
    (chat) =>
      chat.title === null && now - chat.updatedAt < CHAT_TITLE_PENDING_MS,
  )
    ? CHAT_TITLE_POLL_MS
    : false;
}

export type ChatRequestAction =
  | { type: "submit" }
  | { type: "compact" }
  | { type: "continue"; targetAssistantMessageId: string }
  | { type: "edit"; targetUserMessageId: string }
  | { type: "regenerate"; targetAssistantMessageId: string }
  | { type: "retry"; userMessageId: string };

export type ChatReasoningLevel =
  | "default"
  | ModelReasoningLevel;

export function modelSupportsChatReasoningLevel(
  capabilities: ModelCapabilities | null | undefined,
  level: ChatReasoningLevel | undefined,
): level is ChatReasoningLevel {
  if (level === "default") return true;
  const controls = capabilities?.reasoningControls;
  if (!controls || !level) return false;
  if (level === "off" || level === "on") return controls.toggle;
  return controls.efforts?.includes(level) === true;
}

export interface ChatRequestBody {
  messages: UIMessage[];
  modelConfigId: string;
  chatId: string;
  /** Stable for one user intent and reused only when its HTTP start is retried. */
  clientRequestId: string;
  action: ChatRequestAction;
  reasoningLevel?: ChatReasoningLevel;
  webSearchEnabled?: boolean;
  forceSearch?: boolean;
  /** The client can render OpenUI and submit its interactions. */
  openuiSupported?: boolean;
  /** The client can show `ask_question` cards and post their answers. */
  questionsSupported?: boolean;
  openuiEnabled?: boolean;
  openuiAction?: import("./openui").OpenUIAction;
  forceOpenUI?: boolean;
  /** The client can render model-created documents. */
  documentsSupported?: boolean;
  /** The client can render code runs and the files they return. */
  codeExecutionSupported?: boolean;
  /** The client shows an email a model wrote as a card the user sends from. */
  gmailComposeSupported?: boolean;
  /** The client has the Scheduled page, where a task set up in chat is managed. */
  scheduledTasksSupported?: boolean;
  /** Explicitly request an image on this turn; otherwise image tools remain automatic. */
  imageGeneration?: import("./images").ImageGenerationOptions;
  timeZone?: string;
  projectId?: string | null;
  temporary?: boolean;
}

export const CHAT_GENERATION_STATUSES = [
  "running",
  "complete",
  "error",
  "aborted",
] as const;

export type ChatGenerationStatus =
  (typeof CHAT_GENERATION_STATUSES)[number];

export interface ChatGenerationState {
  active: boolean;
  streamId: string | null;
  status: ChatGenerationStatus | "idle";
  startedAt: number | null;
  completedAt: number | null;
  responseMessage?: UIMessage;
  /** What went wrong, when `status` is "error". */
  error?: string;
}
