import type { TFunction } from "i18next";
import {
  searchAgentSessions as sharedSearchAgentSessions,
  type AgentSessionSearch,
} from "@overtchat/shared/agent-session-search";
import type { AgentAttentionItem } from "@/lib/agents/attention";
import type { WorkspaceGroup } from "@/lib/agents/workspaces";

// The search is shared with the web client so both find the same sessions;
// this module binds it to the app's workspace groups.
export {
  AGENT_SESSION_NAME_MATCH,
  AGENT_SESSION_TEXT_MATCH,
  agentSessionCreatedAt,
  agentSessionHosts,
  agentSessionProviders,
  agentSessionSnippet,
  agentSessionWorkspaces,
  type AgentSessionSearch,
  type AgentSessionSnippet,
  type AgentSessionSort,
} from "@overtchat/shared/agent-session-search";

/** Sessions matching a search, newest first by the chosen sort. */
export function searchAgentSessions(
  groups: readonly WorkspaceGroup[],
  search: AgentSessionSearch,
  t: TFunction,
): AgentAttentionItem[] {
  return sharedSearchAgentSessions(groups, search, t);
}
