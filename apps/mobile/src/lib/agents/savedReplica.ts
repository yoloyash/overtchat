import {
  isAgentRuntimeCursor,
  type AgentSessionReplica,
} from "@overtchat/agent-bridge";

/**
 * A session's replica as the device saved it, when it is one the stream can
 * resume from: this session's, with its rows and the cursor it had reached.
 * Anything else is ignored and the session is read whole from the server.
 */
export function savedAgentReplica(
  value: unknown,
  id: string,
): AgentSessionReplica | undefined {
  if (!value || typeof value !== "object") return undefined;
  const { snapshot, cursor } = value as Partial<AgentSessionReplica>;
  if (
    !snapshot ||
    typeof snapshot !== "object" ||
    snapshot.sessionId !== id ||
    !Array.isArray(snapshot.messages) ||
    !snapshot.state ||
    typeof snapshot.state !== "object" ||
    (cursor !== null && !isAgentRuntimeCursor(cursor))
  ) {
    return undefined;
  }
  return value as AgentSessionReplica;
}
