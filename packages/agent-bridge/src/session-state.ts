import type { AgentRuntimeSnapshot } from "./agents";

/**
 * How a session's state changed while its transcript rows stayed as they
 * were. It carries only what differs from the state a subscriber already
 * holds, so a new command list or a finished turn does not resend the rows.
 */
export const AGENT_SESSION_STATE_EVENT = "overtchat_session_state";

const SESSION_FIELDS = [
  "status",
  "activeTurn",
  "models",
  "commands",
  "stats",
  "queuedMessages",
  "readOnly",
  "pendingInteraction",
  "error",
] as const;

type SessionField = (typeof SESSION_FIELDS)[number];

const OPTIONAL_FIELDS: ReadonlySet<SessionField> = new Set([
  "readOnly",
  "pendingInteraction",
  "error",
]);

export type AgentSessionStateEvent = {
  type: typeof AGENT_SESSION_STATE_EVENT;
  /** Snapshot fields to set. `null` removes a field a snapshot may omit. */
  session?: { [Field in SessionField]?: AgentRuntimeSnapshot[Field] | null };
  /** Provider state keys to set. */
  state?: Record<string, unknown>;
  /** Provider state keys that are gone. */
  removedState?: string[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function same(left: unknown, right: unknown): boolean {
  return left === right || JSON.stringify(left) === JSON.stringify(right);
}

function validField(field: SessionField, value: unknown): boolean {
  if (value === null) return OPTIONAL_FIELDS.has(field) || field === "activeTurn";
  switch (field) {
    case "status":
      return value === "idle" || value === "running" || value === "exited";
    case "activeTurn":
      return isRecord(value) && typeof value.startedAt === "number";
    case "models":
    case "commands":
    case "queuedMessages":
      return Array.isArray(value);
    case "stats":
    case "readOnly":
    case "pendingInteraction":
      return isRecord(value);
    case "error":
      return typeof value === "string";
  }
}

export function isAgentSessionStateEvent(
  value: unknown,
): value is AgentSessionStateEvent {
  if (!isRecord(value) || value.type !== AGENT_SESSION_STATE_EVENT) return false;
  const { session, state, removedState } = value;
  if (session !== undefined) {
    if (!isRecord(session)) return false;
    for (const field of SESSION_FIELDS) {
      if (field in session && !validField(field, session[field])) return false;
    }
  }
  if (state !== undefined && !isRecord(state)) return false;
  return (
    removedState === undefined ||
    (Array.isArray(removedState) &&
      removedState.every((key) => typeof key === "string"))
  );
}

/**
 * The event that takes `held` to the state of `current`, or null when they
 * already agree. Transcript rows are not compared.
 */
export function agentSessionStateChanges(
  held: AgentRuntimeSnapshot,
  current: AgentRuntimeSnapshot,
): AgentSessionStateEvent | null {
  const session: Record<string, unknown> = {};
  for (const field of SESSION_FIELDS) {
    const value = current[field];
    if (same(held[field], value)) continue;
    session[field] = value === undefined ? null : value;
  }
  const state: Record<string, unknown> = {};
  const removedState: string[] = [];
  for (const [key, value] of Object.entries(current.state)) {
    if (value !== undefined && !same(held.state[key], value)) state[key] = value;
  }
  for (const [key, value] of Object.entries(held.state)) {
    if (value !== undefined && current.state[key] === undefined) {
      removedState.push(key);
    }
  }
  if (
    Object.keys(session).length === 0 &&
    Object.keys(state).length === 0 &&
    removedState.length === 0
  ) {
    return null;
  }
  // A client also sets its queue from the result of a command it sent, which
  // can arrive after the event that emptied the queue. Every event restates
  // the queue, so the next one puts that right.
  session.queuedMessages = current.queuedMessages;
  return {
    type: AGENT_SESSION_STATE_EVENT,
    session,
    ...(Object.keys(state).length > 0 ? { state } : {}),
    ...(removedState.length > 0 ? { removedState } : {}),
  };
}

export function applyAgentSessionState(
  current: AgentRuntimeSnapshot,
  event: AgentSessionStateEvent,
): AgentRuntimeSnapshot {
  const next: Record<string, unknown> = { ...current };
  for (const field of SESSION_FIELDS) {
    if (!event.session || !(field in event.session)) continue;
    const value = event.session[field];
    if (value === null && OPTIONAL_FIELDS.has(field)) delete next[field];
    else next[field] = value;
  }
  if (event.state || event.removedState) {
    const state = { ...current.state, ...event.state };
    for (const key of event.removedState ?? []) delete state[key];
    next.state = state;
  }
  return next as AgentRuntimeSnapshot;
}
