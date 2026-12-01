import type { TFunction } from "i18next";
import {
  rankAgentSessions as sharedRankAgentSessions,
  searchAgentSessions as sharedSearchAgentSessions,
  type AgentSessionSearch,
} from "@overtchat/shared/agent-session-search";
import type { AgentAttentionItem } from "@/lib/agents/attention";
import type { AgentWorkspaceGroup } from "@/lib/agents/workspaces";

// The search is shared with the mobile client so both find the same sessions;
// this module binds it to the web's workspace groups.
export {
  agentSessionCreatedAt,
  agentSessionHosts,
  agentSessionLineMarks,
  agentSessionProviders,
  agentSessionSnippet,
  agentSessionTitleMarks,
  agentSessionWorkspaces,
  type AgentSessionSearch,
  type AgentSessionSnippet,
  type AgentSessionSort,
} from "@overtchat/shared/agent-session-search";

/** Sessions matching a search, newest first by the chosen sort. */
export function searchAgentSessions(
  groups: readonly AgentWorkspaceGroup[],
  search: AgentSessionSearch,
  t: TFunction,
): AgentAttentionItem[] {
  return sharedSearchAgentSessions(groups, search, t);
}

/** Sessions for a switcher: the closest match first, then the most recent. */
export function rankAgentSessions(
  groups: readonly AgentWorkspaceGroup[],
  query: string,
  t: TFunction,
): (AgentAttentionItem & { said: boolean })[] {
  return sharedRankAgentSessions(groups, query, t);
}
