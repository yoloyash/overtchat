import type { AgentWorkspaceGitStatus } from "@overtchat/agent-bridge";

export type AgentWorkspaceChangeTotals = {
  changedFiles: number;
  additions: number;
  deletions: number;
  lineStatsComplete: boolean;
};

/**
 * How much a workspace has changed, for the counts beside its branch: its
 * commits and uncommitted work against its base branch where the connector
 * reports one, and its uncommitted work alone where it does not.
 */
export function agentWorkspaceChangeTotals(
  status: AgentWorkspaceGitStatus,
): AgentWorkspaceChangeTotals {
  const { changedFiles, additions, deletions, lineStatsComplete } =
    status.base ?? status;
  return { changedFiles, additions, deletions, lineStatsComplete };
}

/** A line count short enough for a sidebar row, such as 1.2k. */
export function formatAgentWorkspaceLineCount(
  count: number,
  language: string,
): string {
  return new Intl.NumberFormat(language, {
    notation: "compact",
    maximumFractionDigits: 1,
  })
    .format(count)
    .toLowerCase();
}
