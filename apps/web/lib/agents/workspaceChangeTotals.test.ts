import { describe, expect, it } from "vitest";
import type { AgentWorkspaceGitStatus } from "@overtchat/agent-bridge";
import {
  agentWorkspaceChangeTotals,
  formatAgentWorkspaceLineCount,
} from "./workspaceChangeTotals";

const status: AgentWorkspaceGitStatus = {
  isGit: true, repositoryRoot: "/srv/project", branch: "topic", upstream: null,
  ahead: null, behind: null, dirty: true, changedFiles: 2, additions: 8,
  deletions: 3, lineStatsComplete: true,
};

describe("workspace change totals", () => {
  it("counts against the base branch when the connector reports one", () => {
    expect(
      agentWorkspaceChangeTotals({
        ...status,
        base: {
          ref: "refs/remotes/origin/main", name: "main", changedFiles: 9,
          additions: 1240, deletions: 34, lineStatsComplete: false,
        },
      }),
    ).toEqual({ changedFiles: 9, additions: 1240, deletions: 34, lineStatsComplete: false });
  });

  it("counts uncommitted work for an older connector or a repository with no base", () => {
    const uncommitted = { changedFiles: 2, additions: 8, deletions: 3, lineStatsComplete: true };
    expect(agentWorkspaceChangeTotals(status)).toEqual(uncommitted);
    expect(agentWorkspaceChangeTotals({ ...status, base: null })).toEqual(uncommitted);
  });

  it("shortens large line counts", () => {
    expect(formatAgentWorkspaceLineCount(34, "en")).toBe("34");
    expect(formatAgentWorkspaceLineCount(1240, "en")).toBe("1.2k");
  });
});
