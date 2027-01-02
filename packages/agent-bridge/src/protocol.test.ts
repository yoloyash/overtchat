import { describe, expect, it } from "vitest";
import {
  HOST_CONNECTOR_CAPABILITIES,
  HOST_CONNECTOR_PROTOCOL_VERSION,
  isHostConnectorCommand,
  isAgentRuntimeEnvelope,
  isAgentSessionSync,
  isAgentSessionDirectoryEntry,
  isHostConnectorEvent,
  isAgentWorkspaceChanges,
  isAgentWorkspaceGitBranches,
  isAgentWorkspaceGitStatus,
  isAgentWorkspaceGitSwitchResult,
  isAgentWorkspaceGitWorktree,
  isAgentWorkspaceGitWorktreeInspection,
  parseHostConnectorCapabilities,
} from "./index";
import {
  agentProviderCatalogSchema,
  agentWorkspaceImageMediaType,
} from "./agents";

describe("Host Connector protocol compatibility", () => {
  it.each([undefined, "responding", "waiting"])("accepts the retired response phase %s from older connectors and journals", (phase) => {
    const snapshot = { sessionId: "session", status: "running", activeTurn: { startedAt: 123, phase } };
    expect(isAgentRuntimeEnvelope({ epoch: "epoch", sequence: 1, type: "snapshot", data: snapshot })).toBe(true);
    expect(isAgentSessionSync({ reset: true, cursor: { epoch: "epoch", sequence: 1 }, snapshot })).toBe(true);
    expect(isAgentSessionDirectoryEntry({ sessionId: "session", runtimeStatus: "running", responsePhase: phase })).toBe(true);
    expect(isAgentRuntimeEnvelope({ epoch: "epoch", sequence: 1, type: "runtime_event", data: { type: "overtchat_status", status: "running", phase } })).toBe(true);
  });

  it("identifies the current wire protocol", () => {
    expect(HOST_CONNECTOR_PROTOCOL_VERSION).toBe(6);
  });

  it("selects known capabilities and ignores unknown additive tokens", () => {
    expect(
      parseHostConnectorCapabilities(
        ` ${HOST_CONNECTOR_CAPABILITIES[0]},future-capability,${HOST_CONNECTOR_CAPABILITIES[0]} `,
      ),
    ).toEqual([HOST_CONNECTOR_CAPABILITIES[0]]);
    expect(
      parseHostConnectorCapabilities(HOST_CONNECTOR_CAPABILITIES.join(",")),
    ).toEqual(HOST_CONNECTOR_CAPABILITIES);
    expect(parseHostConnectorCapabilities(null)).toEqual([]);
  });

  it("accepts optional server information on the legacy sync command", () => {
    expect(
      isHostConnectorCommand({
        type: "sync",
        connectionEpoch: "connection",
        activeSessionIds: [],
        serverInfo: {
          protocolVersion: HOST_CONNECTOR_PROTOCOL_VERSION,
          capabilities: [...HOST_CONNECTOR_CAPABILITIES, "future-capability"],
        },
      }),
    ).toBe(true);
    expect(
      isHostConnectorCommand({
        type: "sync",
        connectionEpoch: "connection",
        activeSessionIds: [],
      }),
    ).toBe(true);
  });

  it("validates provider-neutral workspace file requests", () => {
    for (const type of [
      "list_workspace_directory",
      "read_workspace_file",
      "read_workspace_file_diff",
    ] as const) {
      expect(
        isHostConnectorCommand({
          type: "request",
          requestId: "request",
          request: {
            type,
            target: { transport: "ssh", alias: "workstation" },
            root: "/srv/project",
            path: "apps/web",
          },
        }),
      ).toBe(true);
    }
  });

  it("validates image reads and file diff requests", () => {
    const request = (value: Record<string, unknown>) =>
      isHostConnectorCommand({
        type: "request",
        requestId: "request",
        request: { target: { transport: "local" }, root: "/srv/project", ...value },
      });
    const read = { type: "read_workspace_file", path: "shot.png" };
    expect(request({ ...read, images: true })).toBe(true);
    expect(request({ ...read, images: "yes" })).toBe(false);
    const diff = { type: "read_workspace_file_diff", path: "src/new.ts" };
    expect(request({ ...diff, originalPath: "src/old.ts" })).toBe(true);
    expect(request({ ...diff, originalPath: "" })).toBe(false);
    expect(request({ ...diff, path: "" })).toBe(false);
    expect(request({ ...diff, root: "" })).toBe(false);
  });

  it("validates transcript search requests", () => {
    const request = (value: Record<string, unknown>) =>
      isHostConnectorCommand({
        type: "request",
        requestId: "request",
        request: {
          type: "session_search",
          session: {
            connectionId: "connection",
            workspaceId: "workspace",
            provider: "codex",
            target: { transport: "local" },
            executable: "codex",
            cwd: "/workspace",
            sessionId: "session",
            providerSessionId: "provider-session",
            providerSessionPath: "/sessions/provider-session.jsonl",
            launchConfig: {},
          },
          before: "anchor",
          query: "retry budget",
          ...value,
        },
      });
    expect(request({})).toBe(true);
    expect(request({ query: "x".repeat(200) })).toBe(true);
    expect(request({ query: "x".repeat(201) })).toBe(false);
    expect(request({ query: "   " })).toBe(false);
    expect(request({ query: undefined })).toBe(false);
    expect(request({ before: "" })).toBe(false);
    expect(request({ before: "x".repeat(2049) })).toBe(false);
    expect(request({ session: undefined })).toBe(false);
    expect(HOST_CONNECTOR_CAPABILITIES).toContain("session-search-v1");
  });

  it("maps workspace paths to the image types the preview shows", () => {
    expect(agentWorkspaceImageMediaType("docs/Shot.PNG")).toBe("image/png");
    expect(agentWorkspaceImageMediaType("C:\\repo\\photo.jpeg")).toBe("image/jpeg");
    expect(agentWorkspaceImageMediaType("logo.svg")).toBeNull();
    expect(agentWorkspaceImageMediaType("png")).toBeNull();
    expect(agentWorkspaceImageMediaType(".gif")).toBeNull();
    expect(agentWorkspaceImageMediaType("a.constructor")).toBeNull();
  });

  it("validates Git branch requests and results", () => {
    const request = (value: Record<string, unknown>) =>
      isHostConnectorCommand({ type: "request", requestId: "request", request: value });
    const target = { transport: "ssh", alias: "workstation" };
    expect(request({ type: "list_git_branches", target, path: "/srv/project" })).toBe(true);
    expect(request({ type: "list_git_branches", target, path: "" })).toBe(false);
    for (const branch of [
      { kind: "local", name: "feature/one" },
      { kind: "new", name: "topic" },
      { kind: "remote", remote: "origin", name: "main" },
    ]) {
      expect(
        request({ type: "switch_git_branch", target, path: "/srv/project", branch, stash: false }),
      ).toBe(true);
    }
    for (const branch of [
      { kind: "local", name: "--orphan" },
      { kind: "local", name: "bad\nname" },
      { kind: "local", name: "" },
      { kind: "remote", name: "main" },
      { kind: "local", name: "main", remote: "origin" },
      { kind: "tag", name: "v1" },
    ]) {
      expect(
        request({ type: "switch_git_branch", target, path: "/srv/project", branch, stash: false }),
      ).toBe(false);
    }
    expect(
      request({
        type: "switch_git_branch",
        target,
        path: "/srv/project",
        branch: { kind: "local", name: "main" },
      }),
    ).toBe(false);

    expect(
      isAgentWorkspaceGitBranches({
        isGit: true,
        current: "main",
        truncated: false,
        branches: [
          { name: "main", remote: null, current: true, worktreePath: null, committedAt: 1 },
          { name: "next", remote: "origin", current: false, worktreePath: null, committedAt: null },
        ],
      }),
    ).toBe(true);
    expect(
      isAgentWorkspaceGitBranches({ isGit: true, current: null, truncated: false, branches: [{ name: "" }] }),
    ).toBe(false);
    expect(
      isAgentWorkspaceGitSwitchResult({
        status: "switched",
        branch: "main",
        stashed: true,
        restored: false,
        keptStash: "stash@{0}",
      }),
    ).toBe(true);
    expect(isAgentWorkspaceGitSwitchResult({ status: "changes_present", changedFiles: 3 })).toBe(true);
    expect(isAgentWorkspaceGitSwitchResult({ status: "agent_running" })).toBe(true);
    expect(isAgentWorkspaceGitSwitchResult({ status: "switched", branch: "main" })).toBe(false);
  });

  it("validates workspace comparison requests and results", () => {
    const request = (value: Record<string, unknown>) =>
      isHostConnectorCommand({ type: "request", requestId: "request", request: value });
    const target = { transport: "local" };
    const list = (compare: unknown) =>
      request({ type: "list_workspace_changes", target, root: "/srv/project", compare });
    expect(list("all")).toBe(true);
    expect(list("uncommitted")).toBe(true);
    expect(list("committed")).toBe(true);
    expect(list("staged")).toBe(false);
    expect(list(undefined)).toBe(false);
    const diff = (compare: unknown) =>
      request({
        type: "read_workspace_file_diff", target, root: "/srv/project", path: "a.ts",
        ...(compare === undefined ? {} : { compare }),
      });
    expect(diff(undefined)).toBe(true);
    expect(diff("committed")).toBe(true);
    expect(diff("head")).toBe(false);

    const status = {
      isGit: true, repositoryRoot: "/srv/project", branch: "topic", upstream: null,
      ahead: null, behind: null, dirty: false, changedFiles: 0, additions: 0,
      deletions: 0, lineStatsComplete: true,
    };
    const base = {
      ref: "refs/remotes/origin/main", name: "main", changedFiles: 2,
      additions: 9, deletions: 1, lineStatsComplete: true,
    };
    // An older connector omits the base; a repository without one reports null.
    expect(isAgentWorkspaceGitStatus(status)).toBe(true);
    expect(isAgentWorkspaceGitStatus({ ...status, base: null })).toBe(true);
    expect(isAgentWorkspaceGitStatus({ ...status, base })).toBe(true);
    expect(isAgentWorkspaceGitStatus({ ...status, base: { ...base, name: "" } })).toBe(false);
    expect(isAgentWorkspaceGitStatus({ ...status, base: { ...base, additions: -1 } })).toBe(false);

    const file = {
      path: "src/a.ts", originalPath: null, change: "modified",
      additions: 3, deletions: 1, binary: false,
    };
    const changes = {
      compare: "all", base: { ref: "refs/heads/main", name: "main" }, files: [file],
      total: { files: 1, additions: 3, deletions: 1 }, truncated: false,
    };
    expect(isAgentWorkspaceChanges(changes)).toBe(true);
    expect(isAgentWorkspaceChanges({ ...changes, base: null, files: [] })).toBe(true);
    expect(isAgentWorkspaceChanges({ ...changes, compare: "head" })).toBe(false);
    expect(isAgentWorkspaceChanges({ ...changes, files: [{ ...file, change: "copied" }] })).toBe(false);
    expect(isAgentWorkspaceChanges({ ...changes, files: [{ ...file, originalPath: "" }] })).toBe(false);
    expect(isAgentWorkspaceChanges({ ...changes, total: { files: 1 } })).toBe(false);
  });

  it("validates Git worktree requests and results", () => {
    const request = (value: Record<string, unknown>) =>
      isHostConnectorCommand({ type: "request", requestId: "request", request: value });
    const target = { transport: "local" };
    const create = (base: unknown, branch: unknown = "topic") =>
      request({ type: "create_git_worktree", target, path: "/srv/project", base, branch });
    expect(create({ kind: "local", name: "main" })).toBe(true);
    expect(create({ kind: "remote", remote: "origin", name: "main" })).toBe(true);
    expect(create({ kind: "new", name: "main" })).toBe(false);
    expect(create({ kind: "local", name: "main" }, "-b")).toBe(false);
    expect(create({ kind: "local", name: "main" }, "")).toBe(false);
    for (const type of ["inspect_git_worktree", "remove_git_worktree"]) {
      expect(request({ type, target, path: "/wt/topic" })).toBe(true);
      expect(request({ type, target, path: "" })).toBe(false);
    }

    expect(
      isAgentWorkspaceGitWorktree({
        path: "/wt/topic/app",
        worktreePath: "/wt/topic",
        name: "topic",
        branch: "topic",
      }),
    ).toBe(true);
    expect(isAgentWorkspaceGitWorktree({ path: "/wt/topic", name: "topic" })).toBe(false);
    expect(
      isAgentWorkspaceGitWorktreeInspection({
        exists: true,
        worktreePath: "/wt/topic",
        branch: null,
        changedFiles: 2,
      }),
    ).toBe(true);
    expect(
      isAgentWorkspaceGitWorktreeInspection({
        exists: false,
        worktreePath: null,
        branch: null,
        changedFiles: -1,
      }),
    ).toBe(false);
  });

  it("validates a request to install a connector on a machine over SSH", () => {
    const request = (value: unknown) =>
      isHostConnectorCommand({ type: "request", requestId: "request", request: value });
    const install = {
      type: "install_connector",
      sshAlias: "laptop",
      version: "0.22.0",
      serverUrl: "https://chat.example.com",
      pairCode: "ocp_pair.secret",
      name: "laptop",
      allowInsecureHttp: false,
    };

    expect(request(install)).toBe(true);
    // The version becomes part of the installer's address.
    expect(request({ ...install, version: "0.22.0/../x" })).toBe(false);
    expect(request({ ...install, version: "latest" })).toBe(false);
    expect(request({ ...install, pairCode: "" })).toBe(false);
    expect(request({ ...install, allowInsecureHttp: undefined })).toBe(false);
  });

  it("validates the requests that give an SSH machine its own connector", () => {
    const request = (value: unknown) =>
      isHostConnectorCommand({ type: "request", requestId: "request", request: value });
    const link = {
      type: "link_machine",
      sshAlias: "laptop",
      pairCode: "ocp_pair.secret",
      name: "laptop",
    };

    expect(request(link)).toBe(true);
    expect(request({ ...link, sshAlias: "" })).toBe(false);
    expect(request({ ...link, pairCode: undefined })).toBe(false);
    expect(request({ ...link, name: 7 })).toBe(false);
    // The linked connector to take off the machine first, when one is named.
    expect(request({ ...link, replace: "connector-gone" })).toBe(true);
    expect(request({ ...link, replace: "" })).toBe(false);
    expect(request({ ...link, replace: 7 })).toBe(false);

    expect(request({ type: "set_machine_links", sshAliases: [] })).toBe(true);
    expect(
      request({ type: "set_machine_links", sshAliases: ["laptop", "desk"] }),
    ).toBe(true);
    expect(request({ type: "set_machine_links" })).toBe(false);
    expect(request({ type: "set_machine_links", sshAliases: "laptop" })).toBe(false);
    expect(request({ type: "set_machine_links", sshAliases: ["laptop", ""] })).toBe(
      false,
    );
    expect(
      request({
        type: "set_machine_links",
        sshAliases: Array.from({ length: 129 }, (_, index) => `host-${index}`),
      }),
    ).toBe(false);

    expect(
      request({ type: "unlink_machine", sshAlias: "laptop", uninstall: true }),
    ).toBe(true);
    expect(
      request({ type: "unlink_machine", sshAlias: "laptop", uninstall: false }),
    ).toBe(true);
    // Whether the machine's connector is removed is never left to a default.
    expect(request({ type: "unlink_machine", sshAlias: "laptop" })).toBe(false);
    expect(
      request({ type: "unlink_machine", sshAlias: "", uninstall: true }),
    ).toBe(false);
    // The only connector that may be removed there, when one is named.
    const unlink = { type: "unlink_machine", sshAlias: "laptop", uninstall: true };
    expect(request({ ...unlink, connectorId: "connector-laptop" })).toBe(true);
    expect(request({ ...unlink, connectorId: "" })).toBe(false);
    expect(request({ ...unlink, connectorId: 7 })).toBe(false);
  });

  it("validates a request for a connector to update itself", () => {
    const request = (value: unknown) =>
      isHostConnectorCommand({ type: "request", requestId: "request", request: value });

    expect(request({ type: "update_connector", version: "0.24.0" })).toBe(true);
    // The version becomes part of the installer's address.
    expect(request({ type: "update_connector", version: "0.24.0/../x" })).toBe(
      false,
    );
    expect(request({ type: "update_connector", version: "latest" })).toBe(false);
    expect(request({ type: "update_connector" })).toBe(false);
  });

  it("validates what a connector reports about a machine's link", () => {
    const event = (payload: unknown) =>
      isHostConnectorEvent({ sequence: 1, payload });
    const link = { type: "machine_link", sshAlias: "laptop", state: "up", error: null };

    expect(event(link)).toBe(true);
    expect(event({ ...link, state: "connecting" })).toBe(true);
    expect(
      event({ ...link, state: "down", error: "Could not reach laptop over SSH." }),
    ).toBe(true);
    expect(event({ ...link, state: "broken" })).toBe(false);
    expect(event({ ...link, state: undefined })).toBe(false);
    expect(event({ ...link, sshAlias: "" })).toBe(false);
    expect(event({ ...link, error: undefined })).toBe(false);
    expect(event({ ...link, error: 5 })).toBe(false);
  });

  it("lets a failed request say what kind of failure it was", () => {
    const failure = {
      type: "response",
      requestId: "link",
      success: false,
      error: "laptop runs Windows.",
    };
    expect(isHostConnectorEvent({ sequence: 1, payload: failure })).toBe(true);
    expect(
      isHostConnectorEvent({
        sequence: 1,
        payload: { ...failure, code: "machine_unsupported" },
      }),
    ).toBe(true);
    // One a newer connector sends is let through and not acted on.
    expect(
      isHostConnectorEvent({
        sequence: 1,
        payload: { ...failure, code: "something_newer" },
      }),
    ).toBe(true);
    expect(
      isHostConnectorEvent({ sequence: 1, payload: { ...failure, code: 5 } }),
    ).toBe(false);
  });

  it("accepts a session-directory snapshot and provider-independent upserts", () => {
    expect(
      isHostConnectorEvent({
        sequence: 1,
        payload: {
          type: "session_directory",
          sessions: [
            { sessionId: "session", runtimeStatus: "running" },
          ],
        },
      }),
    ).toBe(true);
    expect(
      isHostConnectorEvent({
        sequence: 2,
        payload: {
          type: "session_update",
          session: { sessionId: "session", runtimeStatus: "idle" },
        },
      }),
    ).toBe(true);
    expect(
      isHostConnectorEvent({
        sequence: 3,
        payload: {
          type: "session_directory",
          sessions: [
            { sessionId: "session", runtimeStatus: "idle" },
            { sessionId: "session", runtimeStatus: "running" },
          ],
        },
      }),
    ).toBe(false);
  });

  it("accepts the provider session a live session moved to only as a pair", () => {
    const metadata = (patch: Record<string, unknown>) =>
      isHostConnectorEvent({
        sequence: 1,
        payload: { type: "session_metadata", sessionId: "session", patch },
      });
    expect(
      metadata({
        providerSessionId: "continued",
        providerSessionPath: "/sessions/continued.jsonl",
      }),
    ).toBe(true);
    expect(metadata({ name: "Title" })).toBe(true);
    expect(metadata({ providerSessionId: "continued" })).toBe(false);
    expect(metadata({ providerSessionPath: "/sessions/continued.jsonl" })).toBe(false);
    expect(metadata({ providerSessionId: "", providerSessionPath: "/s.jsonl" })).toBe(false);
  });

  it("accepts attention fields as optional additions to directory entries", () => {
    const attention = {
      kind: "approval",
      id: "request",
      requestedAt: 1_000,
      title: "Run command",
      detail: "npm ci",
    };
    const lastTurn = {
      outcome: "failed",
      startedAt: 500,
      endedAt: 900,
      preview: "Partial reply",
      error: "Rate limited",
    };
    expect(
      isAgentSessionDirectoryEntry({
        sessionId: "session",
        runtimeStatus: "running",
        turnStartedAt: 500,
        attention,
        lastTurn,
      }),
    ).toBe(true);
    expect(
      isAgentSessionDirectoryEntry({
        sessionId: "session",
        runtimeStatus: "idle",
        turnStartedAt: null,
        attention: null,
        lastTurn: null,
      }),
    ).toBe(true);
    // Future summary fields stay additive.
    expect(
      isAgentSessionDirectoryEntry({
        sessionId: "session",
        runtimeStatus: "idle",
        lastTurn: { ...lastTurn, tokens: 12 },
      }),
    ).toBe(true);
    for (const invalid of [
      { turnStartedAt: "soon" },
      { attention: { ...attention, kind: "nudge" } },
      { attention: { ...attention, id: "" } },
      { attention: { ...attention, title: "x".repeat(281) } },
      { lastTurn: { ...lastTurn, outcome: "paused" } },
      { lastTurn: { ...lastTurn, endedAt: undefined } },
    ]) {
      expect(
        isAgentSessionDirectoryEntry({
          sessionId: "session",
          runtimeStatus: "idle",
          ...invalid,
        }),
      ).toBe(false);
    }
  });

  it("validates provider catalogs at the connector boundary", () => {
    const catalog = {
      provider: "omp",
      models: [
        {
          provider: "omp",
          id: "openai/gpt-5",
          label: "GPT-5",
          api: "openai-responses",
          baseUrl: "",
          reasoning: true,
          input: ["text"],
          contextWindow: null,
          maxTokens: null,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        },
      ],
      modes: [{ id: "full", label: "Full Access", description: "Yolo" }],
      defaultModeId: "full",
    };
    expect(agentProviderCatalogSchema.safeParse(catalog).success).toBe(true);
    expect(
      agentProviderCatalogSchema.safeParse({
        ...catalog,
        models: [{ ...catalog.models[0], provider: "pi" }],
      }).success,
    ).toBe(false);
  });

  it("validates usage events, including explicit unknown context", () => {
    const envelope = (usage: unknown) => ({
      epoch: "runtime",
      sequence: 1,
      type: "runtime_event",
      data: { type: "usage_update", usage },
    });
    expect(isAgentRuntimeEnvelope(envelope({ contextUsage: null }))).toBe(true);
    expect(
      isAgentRuntimeEnvelope(
        envelope({
          contextUsage: { tokens: 0, contextWindow: 100000, percent: 0 },
        }),
      ),
    ).toBe(true);
    expect(
      isAgentRuntimeEnvelope(
        envelope({ contextUsage: { tokens: 12, contextWindow: 0, percent: 0 } }),
      ),
    ).toBe(false);
    expect(isAgentRuntimeEnvelope(envelope({ cost: Infinity }))).toBe(false);
    expect(isAgentRuntimeEnvelope(envelope({ tokens: { total: -1 } }))).toBe(
      false,
    );
  });
});
