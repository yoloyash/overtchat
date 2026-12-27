import type {
  AgentQueuedMessage,
  AgentRuntimeEnvelope,
  AgentRuntimeSnapshot,
  AgentSessionStats,
} from "./agents";
import { agentPromptImageSchema, agentUsageUpdateSchema } from "./agents";
import { agentProviderMetadata } from "./catalog";
import { applyAgentTurnDelta, isAgentTurnDelta } from "./message-delta";
import {
  AGENT_SESSION_STATE_EVENT,
  applyAgentSessionState,
  isAgentSessionStateEvent,
} from "./session-state";
import {
  AGENT_TURN_CHANGES_EVENT,
  agentTurnChangesOf,
  agentTurnChangesRow,
  agentTurnChangesSchema,
  isAgentTurnChangesRow,
} from "./turn-changes";

type AgentRuntimeEvent = Extract<
  AgentRuntimeEnvelope,
  { type: "runtime_event" }
>["data"];

function roleOf(message: unknown): string | null {
  return message && typeof message === "object"
    ? ((Reflect.get(message, "role") as string | undefined) ?? null)
    : null;
}

function toolCallIdOf(message: unknown): string | null {
  return message && typeof message === "object"
    ? ((Reflect.get(message, "toolCallId") as string | undefined) ?? null)
    : null;
}

function idOf(message: unknown): string | null {
  if (!message || typeof message !== "object") return null;
  const id = Reflect.get(message, "id");
  return typeof id === "string" && id ? id : null;
}

function timestampOf(message: unknown): number | null {
  if (!message || typeof message !== "object") return null;
  const timestamp = Reflect.get(message, "timestamp");
  return typeof timestamp === "number" ? timestamp : null;
}

function textOf(message: unknown): string {
  if (!message || typeof message !== "object") return "";
  const content = Reflect.get(message, "content");
  if (typeof content === "string") return content.trim();
  if (!Array.isArray(content)) return "";
  return content
    .flatMap((part) =>
      part &&
      typeof part === "object" &&
      Reflect.get(part, "type") === "text" &&
      typeof Reflect.get(part, "text") === "string"
        ? [Reflect.get(part, "text") as string]
        : [],
    )
    .join("\n")
    .trim();
}

function submissionIdOf(message: unknown): string | null {
  if (!message || typeof message !== "object") return null;
  const id = Reflect.get(message, "overtchatSubmissionId");
  return typeof id === "string" ? id : null;
}

function turnIdOf(message: unknown): string | null {
  if (!message || typeof message !== "object") return null;
  const id = Reflect.get(message, "overtchatTurnId");
  return typeof id === "string" && id ? id : null;
}

function providerTimestampOf(message: unknown): number | null {
  if (!message || typeof message !== "object") return null;
  const timestamp = Reflect.get(message, "overtchatProviderTimestamp");
  return typeof timestamp === "number" ? timestamp : null;
}

function withSubmittedUserPresentation(
  submitted: unknown,
  provider: unknown,
): unknown {
  if (
    !submitted ||
    typeof submitted !== "object" ||
    !provider ||
    typeof provider !== "object"
  ) {
    return provider;
  }
  const timestamp = timestampOf(submitted);
  const providerTimestamp = providerTimestampOf(provider) ?? timestampOf(provider);
  return {
    ...submitted,
    ...provider,
    content: Reflect.get(submitted, "content"),
    ...(timestamp !== null ? { timestamp } : {}),
    ...(providerTimestamp !== null
      ? { overtchatProviderTimestamp: providerTimestamp }
      : {}),
    overtchatSubmissionId: submissionIdOf(submitted),
  };
}

function submittedUserMessage(message: unknown): boolean {
  return roleOf(message) === "user" && submissionIdOf(message) !== null;
}

/** Keep OvertChat's accepted user-message presentation while adopting the
 * provider's native identity and history metadata. */
export function reconcileSubmittedUserMessages(
  submitted: readonly unknown[],
  provider: readonly unknown[],
): unknown[] {
  const messages = [...provider];
  const claimedProviderIndexes = new Set<number>();

  for (const message of submitted) {
    if (!submittedUserMessage(message)) continue;
    const submissionId = submissionIdOf(message);
    const nativeId = idOf(message);
    const providerTimestamp = providerTimestampOf(message);
    let providerIndex = messages.findIndex(
      (candidate, index) =>
        !claimedProviderIndexes.has(index) &&
        roleOf(candidate) === "user" &&
        submissionIdOf(candidate) === submissionId,
    );
    if (providerIndex < 0 && nativeId) {
      providerIndex = messages.findIndex(
        (candidate, index) =>
          !claimedProviderIndexes.has(index) &&
          roleOf(candidate) === "user" &&
          idOf(candidate) === nativeId,
      );
    }
    if (providerIndex < 0 && providerTimestamp !== null) {
      providerIndex = messages.findIndex(
        (candidate, index) =>
          !claimedProviderIndexes.has(index) &&
          roleOf(candidate) === "user" &&
          timestampOf(candidate) === providerTimestamp,
      );
    }
    if (providerIndex < 0) continue;
    claimedProviderIndexes.add(providerIndex);
    messages[providerIndex] = withSubmittedUserPresentation(
      message,
      messages[providerIndex],
    );
  }
  return withTurnChangesRows(submitted, messages);
}

function sameMessage(left: unknown, right: unknown): boolean {
  if (roleOf(left) !== roleOf(right)) return false;
  const submissionId = submissionIdOf(left);
  if (submissionId !== null) return submissionId === submissionIdOf(right);
  const id = idOf(left);
  if (id !== null && idOf(right) !== null) return id === idOf(right);
  const toolCallId = toolCallIdOf(left);
  if (toolCallId !== null) return toolCallId === toolCallIdOf(right);
  const timestamp = timestampOf(left);
  return timestamp !== null && timestamp === timestampOf(right);
}

/** The snapshot a row ends at names it: one turn ends at one snapshot. */
function turnChangesHead(message: unknown): string | undefined {
  return agentTurnChangesOf(message)?.head;
}

/** The provider never sees what a turn changed. Each such row stays behind the
 * message it followed, and goes when a rewind or fork removes that message. */
function withTurnChangesRows(
  previous: readonly unknown[],
  messages: unknown[],
): unknown[] {
  const kept = new Map<number, unknown[]>();
  // A runtime's own snapshot already carries its rows.
  const present = new Set(messages.map(turnChangesHead));
  let anchor: unknown;
  for (const message of previous) {
    if (!isAgentTurnChangesRow(message)) {
      anchor = message;
      continue;
    }
    if (anchor === undefined || present.has(turnChangesHead(message))) continue;
    let index = messages.length - 1;
    while (index >= 0 && !sameMessage(anchor, messages[index])) index -= 1;
    if (index < 0) continue;
    kept.set(index, [...(kept.get(index) ?? []), message]);
  }
  return kept.size === 0
    ? messages
    : messages.flatMap((message, index) => [
        message,
        ...(kept.get(index) ?? []),
      ]);
}

function replaceTurnMessages(
  messages: unknown[],
  turnId: string,
  incoming: unknown[],
): unknown[] {
  // The provider projection owns order within a turn. Replace that block as one
  // unit so neither connector nor browser delivery timing can reorder its rows.
  const projected = incoming.map((message) => {
    const submissionId = submissionIdOf(message);
    if (!submissionId) return message;
    const submitted = messages.find(
      (candidate) => submissionIdOf(candidate) === submissionId,
    );
    return submitted
      ? withSubmittedUserPresentation(submitted, message)
      : message;
  });
  const incomingSubmissionIds = new Set(
    projected.flatMap((message) => {
      const id = submissionIdOf(message);
      return id ? [id] : [];
    }),
  );
  const matchedIndexes: number[] = [];
  const remaining = messages.filter((message, index) => {
    const submissionId = submissionIdOf(message);
    const matched =
      turnIdOf(message) === turnId ||
      (submissionId !== null && incomingSubmissionIds.has(submissionId));
    if (matched) matchedIndexes.push(index);
    return !matched;
  });
  const insertionIndex = Math.min(
    matchedIndexes.length > 0 ? Math.min(...matchedIndexes) : remaining.length,
    remaining.length,
  );
  return [
    ...remaining.slice(0, insertionIndex),
    ...projected,
    ...remaining.slice(insertionIndex),
  ];
}

function upsertMessage(messages: unknown[], message: unknown): unknown[] {
  const role = roleOf(message);
  if (!role) return messages;
  const next = [...messages];
  if (role === "user") {
    const submissionId = submissionIdOf(message);
    if (submissionId) {
      const submissionIndex = next.findIndex(
        (candidate) => submissionIdOf(candidate) === submissionId,
      );
      if (submissionIndex >= 0) {
        next[submissionIndex] = withSubmittedUserPresentation(
          next[submissionIndex],
          message,
        );
        return next;
      }
      next.push(message);
      return next;
    }
  }
  const id = idOf(message);
  if (id) {
    const index = next.findIndex(
      (candidate) => roleOf(candidate) === role && idOf(candidate) === id,
    );
    if (index >= 0) {
      next[index] = message;
      return next;
    }
  }
  // A tool result belongs to its call. Several results can complete in the
  // same millisecond, so the timestamp heuristic below must not see them.
  if (role === "toolResult") {
    const toolCallId = toolCallIdOf(message);
    if (toolCallId) {
      const index = next.findIndex(
        (candidate) =>
          roleOf(candidate) === "toolResult" &&
          toolCallIdOf(candidate) === toolCallId,
      );
      if (index >= 0) {
        next[index] = message;
        return next;
      }
      next.push(message);
      return next;
    }
  }
  const timestamp = timestampOf(message);
  if (timestamp !== null) {
    const index = next.findIndex(
      (candidate) =>
        roleOf(candidate) === role &&
        timestampOf(candidate) === timestamp &&
        // An explicit, different ID denotes a different message, even when
        // two messages start in the same millisecond. Timestamp matching is
        // retained for native history and older events without IDs.
        !(id && idOf(candidate)),
    );
    if (index >= 0) {
      next[index] = message;
      return next;
    }
  }
  next.push(message);
  return next;
}

function partialToolResult(event: Record<string, unknown>): unknown | null {
  if (
    typeof event.toolCallId !== "string" ||
    typeof event.toolName !== "string"
  ) {
    return null;
  }
  const result =
    event.type === "tool_execution_update"
      ? event.partialResult
      : event.type === "tool_execution_end"
        ? event.result
        : null;
  if (!result || typeof result !== "object") return null;
  return {
    role: "toolResult",
    toolCallId: event.toolCallId,
    toolName: event.toolName,
    content: Reflect.get(result, "content") ?? [],
    isError: event.type === "tool_execution_end" && event.isError === true,
    timestamp: runtimeEventTimestamp(event),
    overtchatPartial: event.type === "tool_execution_update",
  };
}

function runtimeEventTimestamp(event: Record<string, unknown>): number {
  return typeof event.overtchatRecordedAt === "number" &&
    Number.isFinite(event.overtchatRecordedAt)
    ? event.overtchatRecordedAt
    : Date.now();
}

export function applyAgentRuntimeMessageEvent(
  messages: unknown[],
  event: AgentRuntimeEvent,
): unknown[] {
  if (event.type === "overtchat_turn_delta" && isAgentTurnDelta(event)) {
    const turn = applyAgentTurnDelta(messages, event);
    return turn ? replaceTurnMessages(messages, event.turnId, turn) : messages;
  }
  if (
    event.type === "overtchat_turn_update" &&
    typeof event.turnId === "string" &&
    event.turnId &&
    Array.isArray(event.messages)
  ) {
    return replaceTurnMessages(messages, event.turnId, event.messages);
  }
  if (
    event.type === "overtchat_submission" &&
    event.message !== undefined
  ) {
    return upsertMessage(messages, event.message);
  }
  if (
    event.type === "overtchat_submission_rejected" &&
    typeof event.id === "string"
  ) {
    return messages.filter(
      (message) => submissionIdOf(message) !== event.id,
    );
  }
  if (
    ["message_start", "message_update", "message_end"].includes(event.type) &&
    event.message !== undefined
  ) {
    return upsertMessage(messages, event.message);
  }
  if (
    event.type === "tool_execution_update" ||
    event.type === "tool_execution_end"
  ) {
    const message = partialToolResult(event);
    return message ? upsertMessage(messages, message) : messages;
  }
  if (event.type === AGENT_TURN_CHANGES_EVENT) {
    const changes = agentTurnChangesSchema.safeParse(event.changes);
    if (!changes.success) return messages;
    // A replayed report is recorded once.
    const head = changes.data.head;
    return messages.some((message) => turnChangesHead(message) === head)
      ? messages
      : [
          ...messages,
          agentTurnChangesRow(changes.data, runtimeEventTimestamp(event)),
        ];
  }
  if (event.type === "command_output" && typeof event.text === "string") {
    return [
      ...messages,
      {
        role: "custom",
        content: event.text,
        display: true,
        timestamp: runtimeEventTimestamp(event),
      },
    ];
  }
  return messages;
}

/** A provider import replaces the entire transcript. Only presentation attached
 * to an identified user submission transfers to the corresponding native row.
 * Runtime snapshots already contain the display timeline and need no merging. */
export function reconcileAgentRuntimeSnapshot(
  durable: AgentRuntimeSnapshot,
  fresh: AgentRuntimeSnapshot,
): AgentRuntimeSnapshot {
  return {
    ...fresh,
    messages: reconcileSubmittedUserMessages(durable.messages, fresh.messages),
  };
}

export function applyAgentRuntimeUsageEvent(
  stats: AgentSessionStats,
  event: AgentRuntimeEvent,
): AgentSessionStats {
  if (event.type !== "usage_update") return stats;
  const parsed = agentUsageUpdateSchema.safeParse(event.usage);
  if (!parsed.success) return stats;
  const { contextUsage, ...usage } = parsed.data;
  const next = { ...stats, ...usage };
  if (contextUsage === null) delete next.contextUsage;
  else if (contextUsage !== undefined) next.contextUsage = contextUsage;
  return next;
}

export function applyAgentRuntimeStateEvent(
  state: Record<string, unknown>,
  event: AgentRuntimeEvent,
): Record<string, unknown> {
  if (event.type === "compaction_start") {
    return { ...state, isCompacting: true };
  }
  if (event.type === "compaction_end") {
    return { ...state, isCompacting: false };
  }
  return state;
}

export function applyAgentRuntimeEnvelope(
  current: AgentRuntimeSnapshot | undefined,
  envelope: AgentRuntimeEnvelope,
): AgentRuntimeSnapshot | undefined {
  if (envelope.type === "snapshot") return envelope.data;
  if (!current) return current;
  const event = envelope.data;
  if (event.type === "overtchat_turn_delta") {
    if (!isAgentTurnDelta(event)) return undefined;
    const turn = applyAgentTurnDelta(current.messages, event);
    return turn ? { ...current, messages: replaceTurnMessages(current.messages, event.turnId, turn) } : undefined;
  }
  if (event.type === "usage_update") {
    const stats = applyAgentRuntimeUsageEvent(current.stats, event);
    return stats === current.stats ? current : { ...current, stats };
  }
  if (event.type === AGENT_SESSION_STATE_EVENT) {
    return isAgentSessionStateEvent(event)
      ? applyAgentSessionState(current, event)
      : current;
  }

  if (event.type === "agent_start" || event.type === "turn_start") {
    return {
      ...current,
      status: "running",
      activeTurn: {
        startedAt: current.activeTurn?.startedAt ?? runtimeEventTimestamp(event),
      },
      state: { ...current.state, isStreaming: true },
      error: undefined,
    };
  }
  if (
    event.type === "overtchat_status" &&
    (event.status === "idle" || event.status === "running")
  ) {
    return {
      ...current,
      status: event.status,
      activeTurn:
        event.status === "running"
          ? {
              startedAt:
                current.activeTurn?.startedAt ??
                (typeof event.startedAt === "number"
                  ? event.startedAt
                  : runtimeEventTimestamp(event)),
            }
          : null,
      state: {
        ...current.state,
        isStreaming: event.status === "running",
        ...(event.status === "idle" ? { isCompacting: false } : {}),
      },
      error: undefined,
    };
  }
  if (
    event.type === "rpc_error" &&
    typeof event.error === "string"
  ) {
    return { ...current, error: event.error };
  }
  if (event.type === "overtchat_queue_update") {
    const queuedMessages = parseQueuedMessages(event.queuedMessages);
    if (!queuedMessages) return current;
    return {
      ...current,
      queuedMessages,
    };
  }
  if (
    event.type === "overtchat_submission" ||
    event.type === "overtchat_submission_rejected"
  ) {
    return {
      ...current,
      messages: applyAgentRuntimeMessageEvent(current.messages, event),
    };
  }
  if (event.type === "process_exit") {
    return {
      ...current,
      status: "exited",
      activeTurn: null,
      state: {
        ...current.state,
        isStreaming: false,
        isCompacting: false,
      },
      error:
        typeof event.error === "string"
          ? event.error
          : `The ${agentProviderMetadata(current.provider).label} process exited.`,
    };
  }
  if (
    event.type === "overtchat_turn_update" ||
    (["message_start", "message_update", "message_end"].includes(
      event.type,
    ) &&
      event.message !== undefined)
  ) {
    return {
      ...current,
      messages: applyAgentRuntimeMessageEvent(current.messages, event),
    };
  }
  if (
    event.type === "tool_execution_update" ||
    event.type === "tool_execution_end"
  ) {
    const messages = applyAgentRuntimeMessageEvent(current.messages, event);
    return messages === current.messages ? current : { ...current, messages };
  }
  if (event.type === AGENT_TURN_CHANGES_EVENT) {
    const messages = applyAgentRuntimeMessageEvent(current.messages, event);
    return messages === current.messages ? current : { ...current, messages };
  }
  if (event.type === "command_output" && typeof event.text === "string") {
    return {
      ...current,
      messages: applyAgentRuntimeMessageEvent(current.messages, event),
    };
  }
  if (event.type === "compaction_start" || event.type === "compaction_end") {
    return {
      ...current,
      state: applyAgentRuntimeStateEvent(current.state, event),
    };
  }
  if (
    event.type === "config_update" &&
    event.model &&
    typeof event.model === "object"
  ) {
    return {
      ...current,
      state: {
        ...current.state,
        model: event.model,
        ...(typeof event.thinkingLevel === "string"
          ? { thinkingLevel: event.thinkingLevel }
          : {}),
        ...(typeof event.collaborationMode === "string"
          ? { collaborationMode: event.collaborationMode }
          : {}),
        ...(Array.isArray(event.collaborationModes)
          ? { collaborationModes: event.collaborationModes }
          : {}),
        ...(typeof event.fastModeEnabled === "boolean"
          ? { fastModeEnabled: event.fastModeEnabled }
          : {}),
        ...(typeof event.fastModeAvailable === "boolean"
          ? { fastModeAvailable: event.fastModeAvailable }
          : {}),
        ...(typeof event.modeId === "string"
          ? { modeId: event.modeId }
          : {}),
        ...(Array.isArray(event.modes)
          ? { modes: event.modes }
          : {}),
        ...(typeof event.goalsSupported === "boolean"
          ? { goalsSupported: event.goalsSupported }
          : {}),
        ...("goal" in event ? { goal: event.goal } : {}),
      },
    };
  }
  if (
    event.type === "interaction_request" &&
    typeof event.id === "string" &&
    typeof event.method === "string" &&
    ["select", "confirm", "input", "editor", "form", "external"].includes(
      event.method,
    )
  ) {
    return {
      ...current,
      pendingInteraction:
        event as AgentRuntimeSnapshot["pendingInteraction"],
    };
  }
  if (
    event.type === "interaction_resolved" &&
    typeof event.id === "string" &&
    current.pendingInteraction?.id === event.id
  ) {
    return { ...current, pendingInteraction: undefined };
  }
  return current;
}

function parseQueuedMessages(value: unknown): AgentQueuedMessage[] | null {
  if (!Array.isArray(value)) return null;
  const messages: AgentQueuedMessage[] = [];
  for (const item of value) {
    if (
      !item ||
      typeof item !== "object" ||
      typeof Reflect.get(item, "id") !== "string" ||
      typeof Reflect.get(item, "message") !== "string" ||
      !["pending", "sending", "uncertain"].includes(
        String(Reflect.get(item, "status")),
      )
    ) {
      return null;
    }
    const rawImages = Reflect.get(item, "images");
    if (rawImages !== undefined && !Array.isArray(rawImages)) return null;
    const images = (rawImages ?? []).flatMap((image: unknown) => {
      const parsed = agentPromptImageSchema.safeParse(image);
      return parsed.success ? [parsed.data] : [];
    });
    if (images.length !== (rawImages ?? []).length) return null;
    messages.push({
      id: Reflect.get(item, "id") as string,
      message: Reflect.get(item, "message") as string,
      ...(images.length > 0 ? { images } : {}),
      status: Reflect.get(item, "status") as AgentQueuedMessage["status"],
    });
  }
  return messages;
}
