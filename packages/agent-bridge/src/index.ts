import { isAgentTurnDelta } from "./message-delta";
import {
  AGENT_SESSION_STATE_EVENT,
  isAgentSessionStateEvent,
} from "./session-state";
import { AGENT_HISTORY_SEARCH_QUERY_LENGTH } from "./transcript";
import type {
  AgentConnectionDraft,
  AgentDiscoveryTarget,
  AgentProviderId,
  AgentRuntimeCursor,
  AgentRuntimeEnvelope,
  AgentRuntimeStatus,
  AgentSessionAttention,
  AgentSessionSync,
  AgentSessionCommand,
  AgentSessionLaunchConfig,
  AgentSessionListItem,
  AgentTurnSummary,
  AgentWorkspaceChanges,
  AgentWorkspaceChangesCompare,
  AgentWorkspaceGitBase,
  AgentWorkspaceGitBaseRef,
  AgentWorkspaceGitBranches,
  AgentWorkspaceGitStatus,
  AgentWorkspaceGitSwitchResult,
  AgentWorkspaceGitSwitchTarget,
  AgentWorkspaceGitWorktree,
  AgentWorkspaceGitWorktreeInspection,
  ConnectorShellMode,
  MachineLinkState,
} from "./agents";
import {
  CONNECTOR_SHELL_MODES,
  AGENT_PROVIDER_IDS,
  AGENT_WORKSPACE_CHANGES_COMPARES,
  AGENT_WORKSPACE_CHANGES_MAX_FILES,
  agentConnectionDraftSchema,
  agentUsageUpdateSchema,
  agentDiscoveryTargetSchema,
  agentSessionCommandSchema,
  agentSessionAttentionSchema,
  agentSessionLaunchConfigSchema,
  agentTurnSummarySchema,
} from "./agents";

/** Increment only for a breaking web-to-connector wire contract change. */
export const HOST_CONNECTOR_PROTOCOL_VERSION = 6;
/** Published connector artifact version; independent of wire compatibility. */
export const HOST_CONNECTOR_RELEASE_VERSION = "0.26.1";
/**
 * The name stored for the computer of the connector setup installs. Clients
 * show their own words for it in its place.
 */
export const MANAGED_HOST_CONNECTOR_NAME = "This server";
export const HOST_CONNECTOR_EVENT_BATCH_LIMIT = 256;
/** Headroom below Next.js's default 10 MiB proxy buffer. */
export const HOST_CONNECTOR_EVENT_BATCH_BYTES = 8 * 1024 * 1024;
export const HOST_CONNECTOR_FRAGMENT_BYTES = 1024 * 1024;
export const HOST_CONNECTOR_MAX_EVENT_BYTES = 128 * 1024 * 1024;

export const HOST_CONNECTOR_CAPABILITIES = [
  "session-sync-v1",
  "command-wal-v1",
  "workspace-files-v1",
  /** Image previews and per-file diffs. */
  "workspace-files-v2",
  "workspace-terminal-v1",
  "workspace-git-watch-v1",
  "workspace-git-branch-v1",
  "workspace-git-worktree-v1",
  /**
   * Git status carries `base`, `list_workspace_changes` lists what a workspace
   * changed, and a file diff takes `compare`.
   */
  "workspace-changes-v1",
  /** `session_metadata` may name the provider session a live session moved to. */
  "session-move-v1",
  /** `session_search` finds a query in the transcript a client has not loaded. */
  "session-search-v1",
  /** `install_connector` installs a Host Connector on a machine over SSH. */
  "connector-install-v1",
  /**
   * `link_machine`, `set_machine_links` and `unlink_machine`: this connector
   * installs the Host Connector on an SSH machine and carries its traffic to
   * the server over SSH.
   */
  "machine-links-v1",
  /** `update_connector` upgrades this connector in place. */
  "connector-update-v1",
] as const;
export type HostConnectorCapability =
  (typeof HOST_CONNECTOR_CAPABILITIES)[number];

export type HostConnectorServerInfo = {
  protocolVersion: typeof HOST_CONNECTOR_PROTOCOL_VERSION;
  capabilities: string[];
};

export * from "./agents";
export * from "./paths";
export * from "./catalog";
export * from "./history";
export * from "./commands";
export * from "./state";
export * from "./session-state";
export * from "./replica";
export * from "./transcript";
export * from "./turn-changes";
export * from "./message-delta";
export * from "./session-held";

export type ConnectorTarget =
  | { transport: "local" }
  | { transport: "ssh"; alias: string };

export type ConnectorSshHost = {
  alias: string;
  hostname: string;
  port: number;
  username: string;
};

export type AgentDaemonTarget = ConnectorTarget & {
  shellMode?: ConnectorShellMode;
};

export type AgentDaemonWorkspaceDescriptor = {
  connectionId: string;
  workspaceId: string;
  provider: AgentProviderId;
  target: AgentDaemonTarget;
  executable: string;
  cwd: string;
  detectedVersion?: string | null;
};

export type AgentDaemonSessionDescriptor = AgentDaemonWorkspaceDescriptor & {
  sessionId: string;
  providerSessionId: string;
  providerSessionPath: string;
  launchConfig: AgentSessionLaunchConfig;
};

export type AgentSessionDirectoryEntry = {
  sessionId: string;
  runtimeStatus: AgentRuntimeStatus;
  /** Start of the active turn; older connectors omit it. */
  turnStartedAt?: number | null;
  /** What the agent is waiting on the user for; older connectors omit it. */
  attention?: AgentSessionAttention | null;
  /** How the latest turn ended; null until this runtime finishes a turn. */
  lastTurn?: AgentTurnSummary | null;
};

export type AgentDaemonRequest =
  | { type: "list_ssh_hosts" }
  /**
   * Runs the Host Connector installer on a machine reached over SSH, which
   * pairs the connector it installs with `pairCode`.
   */
  | {
      type: "install_connector";
      sshAlias: string;
      /** The release whose installer runs. */
      version: string;
      /** The address the installed connector dials. */
      serverUrl: string;
      pairCode: string;
      name: string;
      allowInsecureHttp: boolean;
    }
  /**
   * Gives an SSH machine its own Host Connector that reaches the server
   * through this one: installs it and pairs it with `pairCode`, or reports the
   * connector that machine already has. `replace` names a linked connector the
   * server no longer knows, left behind when its machine was removed while it
   * could not be reached: that one is taken off the machine first.
   */
  | {
      type: "link_machine";
      sshAlias: string;
      pairCode: string;
      name: string;
      replace?: string;
    }
  /** The SSH machines whose links stay open. Replaces the previous set. */
  | { type: "set_machine_links"; sshAliases: string[] }
  /**
   * Closes a link; `uninstall` also removes that machine's connector, when it
   * still is the linked connector `connectorId`.
   */
  | {
      type: "unlink_machine";
      sshAlias: string;
      uninstall: boolean;
      connectorId?: string;
    }
  /** Upgrades this connector to `version` and restarts it. */
  | { type: "update_connector"; version: string }
  | {
      type: "provider_snapshot";
      target: AgentDiscoveryTarget;
      refresh?: boolean;
    }
  | { type: "probe"; draft: AgentConnectionDraft }
  | {
      type: "list_sessions";
      workspace: AgentDaemonWorkspaceDescriptor;
    }
  | {
      type: "get_catalog";
      workspace: AgentDaemonWorkspaceDescriptor;
    }
  | { type: "list_directories"; target: AgentDaemonTarget; path?: string }
  | { type: "probe_workspace"; target: AgentDaemonTarget; path: string }
  | { type: "git_status"; target: AgentDaemonTarget; path: string }
  /** Starts pushed status updates; responds with `{ status, revision }`. */
  | {
      type: "watch_git_status";
      watchId: string;
      target: AgentDaemonTarget;
      path: string;
    }
  | { type: "unwatch_git_status"; watchId: string }
  | { type: "list_git_branches"; target: AgentDaemonTarget; path: string }
  /** Responds with an `AgentWorkspaceGitSwitchResult`. */
  | {
      type: "switch_git_branch";
      target: AgentDaemonTarget;
      path: string;
      branch: AgentWorkspaceGitSwitchTarget;
      /** Stash uncommitted changes instead of reporting them. */
      stash: boolean;
    }
  /** Responds with an `AgentWorkspaceGitWorktree`. */
  | {
      type: "create_git_worktree";
      target: AgentDaemonTarget;
      /** Workspace the worktree is created from. */
      path: string;
      base: AgentWorkspaceGitBaseRef;
      /** New branch checked out in the worktree. */
      branch: string;
    }
  /** Responds with an `AgentWorkspaceGitWorktreeInspection`. */
  | { type: "inspect_git_worktree"; target: AgentDaemonTarget; path: string }
  /** Deletes a worktree OvertChat created; the branch is kept. */
  | { type: "remove_git_worktree"; target: AgentDaemonTarget; path: string }
  | {
      type: "list_workspace_directory";
      target: AgentDaemonTarget;
      root: string;
      path: string;
    }
  | {
      type: "read_workspace_file";
      target: AgentDaemonTarget;
      root: string;
      path: string;
      /** Also read image files, as base64. Requires `workspace-files-v2`. */
      images?: boolean;
    }
  /** Responds with an `AgentWorkspaceFileDiff`. Requires `workspace-files-v2`. */
  | {
      type: "read_workspace_file_diff";
      target: AgentDaemonTarget;
      root: string;
      path: string;
      /** The path a renamed file had in the last commit. */
      originalPath?: string;
      /** Defaults to `uncommitted`. Requires `workspace-changes-v1`. */
      compare?: AgentWorkspaceChangesCompare;
    }
  /** Responds with an `AgentWorkspaceChanges`. Requires `workspace-changes-v1`. */
  | {
      type: "list_workspace_changes";
      target: AgentDaemonTarget;
      root: string;
      compare: AgentWorkspaceChangesCompare;
    }
  | {
      type: "create_session";
      sessionId: string;
      workspace: AgentDaemonWorkspaceDescriptor;
      launchConfig: AgentSessionLaunchConfig;
    }
  | {
      type: "open_session";
      session: AgentDaemonSessionDescriptor;
      after?: AgentRuntimeCursor;
      /**
       * The reader applies `overtchat_session_state` events. Without it, a
       * catch-up that would contain one is answered with a reset.
       */
      stateEvents?: boolean;
    }
  | { type: "session_history"; session: AgentDaemonSessionDescriptor; before: string }
  | {
      type: "session_search";
      session: AgentDaemonSessionDescriptor;
      /** The history anchor of the client's loaded transcript; older messages are searched. */
      before: string;
      query: string;
    }
  | {
      type: "session_command";
      commandId: string;
      clientMessageId?: string;
      session: AgentDaemonSessionDescriptor;
      command: AgentSessionCommand;
    }
  | {
      type: "subscribe_session";
      subscriptionId: string;
      session: AgentDaemonSessionDescriptor;
      after?: { epoch: string; sequence: number };
      /**
       * The subscriber applies `overtchat_session_state` events. Without it,
       * each one is delivered as a snapshot of the session.
       */
      stateEvents?: boolean;
    }
  | { type: "unsubscribe_session"; subscriptionId: string }
  | { type: "stop_session"; sessionId: string }
  | { type: "stop_workspace"; workspaceId: string }
  | { type: "stop_connection"; connectionId: string }
  | { type: "stop_all" };

export type HostConnectorCommand =
  | {
      type: "sync";
      connectionEpoch: string;
      activeSessionIds: string[];
      serverInfo?: HostConnectorServerInfo;
    }
  | {
      type: "request";
      requestId: string;
      request: AgentDaemonRequest;
    };

export type HostConnectorEventPayload =
  | {
      type: "response";
      requestId: string;
      success: true;
      data: unknown;
    }
  | {
      type: "response";
      requestId: string;
      success: false;
      error: string;
      /** Set when the server acts on the kind of failure, beyond showing it. */
      code?: HostConnectorRequestErrorCode;
    }
  | {
      type: "session_event";
      subscriptionId: string;
      sessionId: string;
      envelope: AgentRuntimeEnvelope;
    }
  | {
      type: "session_metadata";
      sessionId: string;
      patch: {
        name?: string | null;
        firstMessage?: string | null;
        messageCount?: number;
        providerModifiedAt?: number;
        launchConfig?: AgentSessionLaunchConfig;
        /**
         * The provider session this one now is, sent together when the
         * provider carried the conversation on under a new id and file.
         */
        providerSessionId?: string;
        providerSessionPath?: string;
      };
    }
  | { type: "session_directory"; sessions: AgentSessionDirectoryEntry[] }
  | { type: "session_update"; session: AgentSessionDirectoryEntry }
  /**
   * Live and coalesced: only the latest status per watch is delivered.
   * Revisions order pushes against the watch response, which may arrive later.
   */
  | {
      type: "workspace_git_status";
      watchId: string;
      revision: number;
      status: AgentWorkspaceGitStatus;
    }
  /** Live: the latest state of one link this connector keeps open. */
  | {
      type: "machine_link";
      sshAlias: string;
      state: MachineLinkState;
      /** Why the link is down, in words for the operator. */
      error: string | null;
    };

/**
 * How `update_connector` ended without a restart. A successful upgrade ends
 * the connector before it can answer, so success has no reply: the version it
 * reports when it returns is the proof.
 */
export type ConnectorUpdateResult =
  | { status: "current" }
  | { status: "failed"; error: string };

/** What `link_machine` found or did on the SSH machine. */
export type LinkMachineResult =
  | { installed: true }
  /**
   * The machine already had a Host Connector; nothing was installed. `linked`
   * marks one that reaches this connector's server through a link.
   */
  | { existing: { connectorId: string; linked?: boolean } };

export type HostConnectorEvent = {
  sequence: number;
  payload: HostConnectorEventPayload;
};

export type HostConnectorEventBatch = {
  protocolVersion: typeof HOST_CONNECTOR_PROTOCOL_VERSION;
  connectorEpoch: string;
  events: HostConnectorEvent[];
  /** One event can span requests; it is acknowledged only after reassembly. */
  fragment?: HostConnectorEventFragment;
};

export type HostConnectorEventFragment = {
  sequence: number;
  digest: string;
  index: number;
  totalBytes: number;
  data: string;
};

export type HostConnectorEventAck = {
  connectorEpoch: string;
  acknowledgedSequence: number;
  nextFragmentIndex?: number;
};

export function isHostConnectorEventFragment(value: unknown): value is HostConnectorEventFragment {
  return isRecord(value) && Number.isSafeInteger(value.sequence) && Number(value.sequence) > 0 &&
    typeof value.digest === "string" && /^[a-f0-9]{64}$/u.test(value.digest) &&
    Number.isSafeInteger(value.totalBytes) && Number(value.totalBytes) > 0 &&
    Number(value.totalBytes) <= HOST_CONNECTOR_MAX_EVENT_BYTES &&
    Number.isSafeInteger(value.index) && Number(value.index) >= 0 &&
    Number(value.index) < Math.ceil(Number(value.totalBytes) / HOST_CONNECTOR_FRAGMENT_BYTES) &&
    typeof value.data === "string" && value.data.length <= Math.ceil(HOST_CONNECTOR_FRAGMENT_BYTES / 3) * 4 &&
    value.data.length > 0 && value.data.length % 4 === 0 && /^[A-Za-z0-9+/]*={0,2}$/u.test(value.data);
}

export function parseHostConnectorCapabilities(
  value: string | null | undefined,
): HostConnectorCapability[] {
  if (!value) return [];
  const known = new Set<string>(HOST_CONNECTOR_CAPABILITIES);
  return [...new Set(value.split(",").map((item) => item.trim()))].filter(
    (item): item is HostConnectorCapability => known.has(item),
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isLoopbackHostname(hostname: string): boolean {
  const normalized = hostname.toLowerCase().replace(/\.$/u, "");
  return (
    normalized === "localhost" ||
    normalized === "[::1]" ||
    /^127(?:\.\d{1,3}){3}$/u.test(normalized)
  );
}

export type HostConnectorServerUrlErrorCode =
  | "invalid_connector_url"
  | "unsupported_connector_url_protocol"
  | "insecure_connector_url";

/** The machine is one a Host Connector cannot be installed on at all. */
export const MACHINE_UNSUPPORTED = "machine_unsupported";

export type HostConnectorRequestErrorCode = typeof MACHINE_UNSUPPORTED;

/** A connector request that failed in a way the server can tell apart. */
export class HostConnectorRequestError extends Error {
  readonly code: HostConnectorRequestErrorCode | undefined;

  constructor(message: string, code?: HostConnectorRequestErrorCode) {
    super(message);
    this.name = "HostConnectorRequestError";
    this.code = code;
  }
}

export class HostConnectorServerUrlError extends Error {
  readonly code: HostConnectorServerUrlErrorCode;

  constructor(code: HostConnectorServerUrlErrorCode, message: string) {
    super(message);
    this.name = "HostConnectorServerUrlError";
    this.code = code;
  }
}

/**
 * Connector CLI flag that pairs over cleartext HTTP to a non-loopback server.
 * The server appends it to the install command only when the operator opted
 * in, so the connector host sees the same decision the server made.
 */
export const HOST_CONNECTOR_INSECURE_HTTP_FLAG = "--allow-insecure-http";

export type HostConnectorServerUrlOptions = {
  /** Accept `http://` to a non-loopback host. Off unless the operator opted in. */
  allowInsecureHttp?: boolean;
};

function parseHostConnectorServerUrl(value: string): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new HostConnectorServerUrlError(
      "invalid_connector_url",
      "OvertChat URL is not a valid URL.",
    );
  }
  if (!["http:", "https:"].includes(url.protocol)) {
    throw new HostConnectorServerUrlError(
      "unsupported_connector_url_protocol",
      "OvertChat URL must use HTTP or HTTPS.",
    );
  }
  return url;
}

/** True for cleartext HTTP to anything other than this machine. */
export function isInsecureHostConnectorServerUrl(value: string): boolean {
  const url = parseHostConnectorServerUrl(value);
  return url.protocol === "http:" && !isLoopbackHostname(url.hostname);
}

export function normalizeHostConnectorServerUrl(
  value: string,
  options: HostConnectorServerUrlOptions = {},
): string {
  const url = parseHostConnectorServerUrl(value);
  if (
    url.protocol === "http:" &&
    !isLoopbackHostname(url.hostname) &&
    !options.allowInsecureHttp
  ) {
    throw new HostConnectorServerUrlError(
      "insecure_connector_url",
      "Non-local OvertChat URLs must use HTTPS.",
    );
  }
  url.username = "";
  url.password = "";
  url.hash = "";
  url.search = "";
  return url.toString().replace(/\/$/u, "");
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function isConnectorTarget(value: unknown): value is ConnectorTarget {
  if (!isRecord(value)) return false;
  return (
    value.transport === "local" ||
    (value.transport === "ssh" && isNonEmptyString(value.alias))
  );
}

export function isHostConnectorProtocolVersion(
  value: unknown,
): value is number {
  return value === HOST_CONNECTOR_PROTOCOL_VERSION;
}

function isAgentDaemonTarget(value: unknown): value is AgentDaemonTarget {
  return (
    isRecord(value) &&
    isConnectorTarget(value) &&
    (Reflect.get(value, "shellMode") === undefined ||
      (typeof Reflect.get(value, "shellMode") === "string" &&
        CONNECTOR_SHELL_MODES.includes(
          Reflect.get(value, "shellMode") as ConnectorShellMode,
        )))
  );
}

export function isAgentDaemonWorkspaceDescriptor(
  value: unknown,
): value is AgentDaemonWorkspaceDescriptor {
  return (
    isRecord(value) &&
    isNonEmptyString(value.connectionId) &&
    isNonEmptyString(value.workspaceId) &&
    (AGENT_PROVIDER_IDS as readonly unknown[]).includes(value.provider) &&
    isAgentDaemonTarget(value.target) &&
    isNonEmptyString(value.executable) &&
    typeof value.cwd === "string" &&
    (value.detectedVersion === undefined ||
      value.detectedVersion === null ||
      typeof value.detectedVersion === "string")
  );
}

export function isAgentDaemonSessionDescriptor(
  value: unknown,
): value is AgentDaemonSessionDescriptor {
  return (
    isRecord(value) &&
    isAgentDaemonWorkspaceDescriptor(value) &&
    isNonEmptyString(Reflect.get(value, "sessionId")) &&
    isNonEmptyString(Reflect.get(value, "providerSessionId")) &&
    isNonEmptyString(Reflect.get(value, "providerSessionPath")) &&
    agentSessionLaunchConfigSchema.safeParse(
      Reflect.get(value, "launchConfig"),
    ).success
  );
}

function isAgentDaemonRequest(value: unknown): value is AgentDaemonRequest {
  if (!isRecord(value) || typeof value.type !== "string") return false;
  switch (value.type) {
    case "list_ssh_hosts":
      return true;
    case "install_connector":
      return (
        isNonEmptyString(value.sshAlias) &&
        typeof value.version === "string" &&
        /^\d+\.\d+\.\d+$/u.test(value.version) &&
        isNonEmptyString(value.serverUrl) &&
        isNonEmptyString(value.pairCode) &&
        isNonEmptyString(value.name) &&
        typeof value.allowInsecureHttp === "boolean"
      );
    case "link_machine":
      return (
        isNonEmptyString(value.sshAlias) &&
        isNonEmptyString(value.pairCode) &&
        isNonEmptyString(value.name) &&
        (value.replace === undefined || isNonEmptyString(value.replace))
      );
    case "set_machine_links":
      return (
        Array.isArray(value.sshAliases) &&
        value.sshAliases.length <= 128 &&
        value.sshAliases.every(isNonEmptyString)
      );
    case "unlink_machine":
      return (
        isNonEmptyString(value.sshAlias) &&
        typeof value.uninstall === "boolean" &&
        (value.connectorId === undefined ||
          isNonEmptyString(value.connectorId))
      );
    case "update_connector":
      return (
        typeof value.version === "string" &&
        /^\d+\.\d+\.\d+$/u.test(value.version)
      );
    case "provider_snapshot":
      return (
        agentDiscoveryTargetSchema.safeParse(value.target).success &&
        (value.refresh === undefined || typeof value.refresh === "boolean")
      );
    case "probe":
      return agentConnectionDraftSchema.safeParse(value.draft).success;
    case "list_sessions":
      return isAgentDaemonWorkspaceDescriptor(value.workspace);
    case "get_catalog":
      return isAgentDaemonWorkspaceDescriptor(value.workspace);
    case "list_directories":
      return (
        isAgentDaemonTarget(value.target) &&
        (value.path === undefined || typeof value.path === "string")
      );
    case "probe_workspace":
      return isAgentDaemonTarget(value.target) && typeof value.path === "string";
    case "git_status":
      return isAgentDaemonTarget(value.target) && typeof value.path === "string";
    case "watch_git_status":
      return (
        isNonEmptyString(value.watchId) &&
        isAgentDaemonTarget(value.target) &&
        typeof value.path === "string"
      );
    case "unwatch_git_status":
      return isNonEmptyString(value.watchId);
    case "list_git_branches":
      return isAgentDaemonTarget(value.target) && isNonEmptyString(value.path);
    case "switch_git_branch":
      return (
        isAgentDaemonTarget(value.target) &&
        isNonEmptyString(value.path) &&
        isAgentWorkspaceGitSwitchTarget(value.branch) &&
        typeof value.stash === "boolean"
      );
    case "create_git_worktree":
      return (
        isAgentDaemonTarget(value.target) &&
        isNonEmptyString(value.path) &&
        isAgentWorkspaceGitBaseRef(value.base) &&
        isAgentWorkspaceGitRefName(value.branch)
      );
    case "inspect_git_worktree":
    case "remove_git_worktree":
      return isAgentDaemonTarget(value.target) && isNonEmptyString(value.path);
    case "list_workspace_directory":
      return (
        isAgentDaemonTarget(value.target) &&
        isNonEmptyString(value.root) &&
        typeof value.path === "string"
      );
    case "read_workspace_file":
      return (
        isAgentDaemonTarget(value.target) &&
        isNonEmptyString(value.root) &&
        typeof value.path === "string" &&
        (value.images === undefined || typeof value.images === "boolean")
      );
    case "read_workspace_file_diff":
      return (
        isAgentDaemonTarget(value.target) &&
        isNonEmptyString(value.root) &&
        isNonEmptyString(value.path) &&
        (value.originalPath === undefined || isNonEmptyString(value.originalPath)) &&
        (value.compare === undefined || isAgentWorkspaceChangesCompare(value.compare))
      );
    case "list_workspace_changes":
      return (
        isAgentDaemonTarget(value.target) &&
        isNonEmptyString(value.root) &&
        isAgentWorkspaceChangesCompare(value.compare)
      );
    case "create_session":
      return (
        isNonEmptyString(value.sessionId) &&
        isAgentDaemonWorkspaceDescriptor(value.workspace) &&
        agentSessionLaunchConfigSchema.safeParse(value.launchConfig).success
      );
    case "open_session":
      return (
        isAgentDaemonSessionDescriptor(value.session) &&
        (value.after === undefined || isAgentRuntimeCursor(value.after)) &&
        (value.stateEvents === undefined || typeof value.stateEvents === "boolean")
      );
    case "session_history":
      return isAgentDaemonSessionDescriptor(value.session) && typeof value.before === "string" && value.before.length > 0 && value.before.length <= 2048;
    case "session_search":
      return (
        isAgentDaemonSessionDescriptor(value.session) &&
        typeof value.before === "string" &&
        value.before.length > 0 &&
        value.before.length <= 2048 &&
        typeof value.query === "string" &&
        value.query.trim().length > 0 &&
        value.query.length <= AGENT_HISTORY_SEARCH_QUERY_LENGTH
      );
    case "session_command":
      return (
        isNonEmptyString(value.commandId) &&
        (value.clientMessageId === undefined ||
          isNonEmptyString(value.clientMessageId)) &&
        isAgentDaemonSessionDescriptor(value.session) &&
        agentSessionCommandSchema.safeParse(value.command).success
      );
    case "subscribe_session":
      return (
        isNonEmptyString(value.subscriptionId) &&
        isAgentDaemonSessionDescriptor(value.session) &&
        (value.after === undefined || isAgentRuntimeCursor(value.after)) &&
        (value.stateEvents === undefined || typeof value.stateEvents === "boolean")
      );
    case "unsubscribe_session":
      return isNonEmptyString(value.subscriptionId);
    case "stop_session":
      return isNonEmptyString(value.sessionId);
    case "stop_workspace":
      return isNonEmptyString(value.workspaceId);
    case "stop_connection":
      return isNonEmptyString(value.connectionId);
    case "stop_all":
      return true;
    default:
      return false;
  }
}

export function isHostConnectorCommand(
  value: unknown,
): value is HostConnectorCommand {
  if (!isRecord(value)) return false;
  switch (value.type) {
    case "sync":
      return (
        isNonEmptyString(value.connectionEpoch) &&
        Array.isArray(value.activeSessionIds) &&
        value.activeSessionIds.every(isNonEmptyString) &&
        (value.serverInfo === undefined ||
          (isRecord(value.serverInfo) &&
            value.serverInfo.protocolVersion ===
              HOST_CONNECTOR_PROTOCOL_VERSION &&
            Array.isArray(value.serverInfo.capabilities) &&
            value.serverInfo.capabilities.every(
              (capability) => typeof capability === "string",
            )))
      );
    case "request":
      return (
        isNonEmptyString(value.requestId) &&
        isAgentDaemonRequest(value.request)
      );
    default:
      return false;
  }
}

export function isAgentRuntimeCursor(
  value: unknown,
): value is AgentRuntimeCursor {
  return (
    isRecord(value) &&
    isNonEmptyString(value.epoch) &&
    Number.isSafeInteger(value.sequence) &&
    Number(value.sequence) >= 0
  );
}

export function isAgentRuntimeEnvelope(
  value: unknown,
): value is AgentRuntimeEnvelope {
  if (
    !isRecord(value) ||
    !isNonEmptyString(value.epoch) ||
    !Number.isSafeInteger(value.sequence) ||
    Number(value.sequence) < 1 ||
    !["snapshot", "runtime_event"].includes(String(value.type)) ||
    !isRecord(value.data)
  ) {
    return false;
  }
  return value.type === "snapshot"
    ? isNonEmptyString(value.data.sessionId) &&
        ["idle", "running", "exited"].includes(String(value.data.status))
    : isNonEmptyString(value.data.type) &&
      (value.data.type !== "overtchat_turn_delta" || isAgentTurnDelta(value.data)) &&
      (value.data.type !== AGENT_SESSION_STATE_EVENT ||
        isAgentSessionStateEvent(value.data)) &&
      (value.data.type !== "usage_update" ||
        agentUsageUpdateSchema.safeParse(Reflect.get(value.data, "usage")).success);
}

/**
 * Overlays live directory state on a list item. A runtime reports `lastTurn`
 * only for turns it finished, so an older stored result survives restarts.
 */
export function applyAgentSessionDirectoryEntry(
  session: AgentSessionListItem,
  entry: AgentSessionDirectoryEntry,
): AgentSessionListItem {
  const lastTurn =
    entry.lastTurn &&
    entry.lastTurn.endedAt > (session.lastTurn?.endedAt ?? -Infinity)
      ? entry.lastTurn
      : (session.lastTurn ?? null);
  return {
    ...session,
    runtimeStatus: entry.runtimeStatus,
    turnStartedAt: entry.turnStartedAt ?? null,
    attention: entry.attention ?? null,
    lastTurn,
  };
}

/** Whether two entries differ only in ways no session list or notification shows. */
export function sameAgentSessionDirectoryEntry(
  a: AgentSessionDirectoryEntry | undefined,
  b: AgentSessionDirectoryEntry,
): boolean {
  return (
    !!a &&
    a.sessionId === b.sessionId &&
    a.runtimeStatus === b.runtimeStatus &&
    (a.turnStartedAt ?? null) === (b.turnStartedAt ?? null) &&
    (a.attention?.id ?? null) === (b.attention?.id ?? null) &&
    (a.lastTurn?.endedAt ?? null) === (b.lastTurn?.endedAt ?? null)
  );
}

export function isAgentSessionDirectoryEntry(
  value: unknown,
): value is AgentSessionDirectoryEntry {
  return (
    isRecord(value) &&
    isNonEmptyString(value.sessionId) &&
    ["idle", "running", "exited"].includes(String(value.runtimeStatus)) &&
    (value.turnStartedAt === undefined ||
      value.turnStartedAt === null ||
      (typeof value.turnStartedAt === "number" &&
        Number.isFinite(value.turnStartedAt))) &&
    (value.attention === undefined ||
      value.attention === null ||
      agentSessionAttentionSchema.safeParse(value.attention).success) &&
    (value.lastTurn === undefined ||
      value.lastTurn === null ||
      agentTurnSummarySchema.safeParse(value.lastTurn).success)
  );
}

export function isAgentSessionSync(value: unknown): value is AgentSessionSync {
  if (
    !isRecord(value) ||
    typeof value.reset !== "boolean" ||
    !isAgentRuntimeCursor(value.cursor)
  ) {
    return false;
  }
  if (value.reset) {
    return (
      isRecord(value.snapshot) &&
      isNonEmptyString(value.snapshot.sessionId) &&
      ["idle", "running", "exited"].includes(String(value.snapshot.status))
    );
  }
  const cursor = value.cursor;
  const events = value.events;
  if (
    !Array.isArray(events) ||
    !events.every(isAgentRuntimeEnvelope) ||
    events.some((event) => event.epoch !== cursor.epoch)
  ) {
    return false;
  }
  return (
    events.every(
      (event, index) =>
        event.sequence <= cursor.sequence &&
        (index === 0 ||
          event.sequence === events[index - 1]!.sequence + 1),
    ) &&
    (events.at(-1)?.sequence ?? cursor.sequence) === cursor.sequence
  );
}

export function isConnectorSshHost(value: unknown): value is ConnectorSshHost {
  if (!isRecord(value)) return false;
  return (
    typeof value.alias === "string" &&
    typeof value.hostname === "string" &&
    typeof value.username === "string" &&
    typeof value.port === "number" &&
    Number.isInteger(value.port) &&
    value.port >= 1 &&
    value.port <= 65_535
  );
}

export function isHostConnectorEvent(
  value: unknown,
): value is HostConnectorEvent {
  if (
    !isRecord(value) ||
    !Number.isSafeInteger(value.sequence) ||
    Number(value.sequence) < 1 ||
    !isRecord(value.payload) ||
    typeof value.payload.type !== "string"
  ) {
    return false;
  }
  const payload = value.payload;
  if (payload.type === "response") {
    return (
      isNonEmptyString(payload.requestId) &&
      ((payload.success === true && "data" in payload) ||
        (payload.success === false &&
          typeof payload.error === "string" &&
          // Any code is let through: one this version does not know is
          // simply not acted on.
          (!("code" in payload) || typeof payload.code === "string")))
    );
  }
  if (payload.type === "session_event") {
    return (
      isNonEmptyString(payload.subscriptionId) &&
      isNonEmptyString(payload.sessionId) &&
      isAgentRuntimeEnvelope(payload.envelope) &&
      (payload.envelope.type !== "snapshot" ||
        payload.envelope.data.sessionId === payload.sessionId)
    );
  }
  if (payload.type === "session_metadata") {
    if (!isNonEmptyString(payload.sessionId) || !isRecord(payload.patch)) {
      return false;
    }
    const allowed = new Set([
      "name",
      "firstMessage",
      "messageCount",
      "providerModifiedAt",
      "launchConfig",
      "providerSessionId",
      "providerSessionPath",
    ]);
    return (
      Object.keys(payload.patch).every((key) => allowed.has(key)) &&
      (payload.patch.name === undefined ||
        payload.patch.name === null ||
        typeof payload.patch.name === "string") &&
      (payload.patch.firstMessage === undefined ||
        payload.patch.firstMessage === null ||
        typeof payload.patch.firstMessage === "string") &&
      (payload.patch.messageCount === undefined ||
        (Number.isSafeInteger(payload.patch.messageCount) &&
          Number(payload.patch.messageCount) >= 0)) &&
      (payload.patch.providerModifiedAt === undefined ||
        (typeof payload.patch.providerModifiedAt === "number" &&
          Number.isFinite(payload.patch.providerModifiedAt))) &&
      (payload.patch.launchConfig === undefined ||
        agentSessionLaunchConfigSchema.safeParse(payload.patch.launchConfig).success) &&
      (payload.patch.providerSessionId === undefined
        ? payload.patch.providerSessionPath === undefined
        : isNonEmptyString(payload.patch.providerSessionId) &&
          isNonEmptyString(payload.patch.providerSessionPath))
    );
  }
  if (payload.type === "session_directory") {
    return (
      Array.isArray(payload.sessions) &&
      payload.sessions.every(isAgentSessionDirectoryEntry) &&
      new Set(payload.sessions.map((session) => session.sessionId)).size ===
        payload.sessions.length
    );
  }
  if (payload.type === "session_update") {
    return isAgentSessionDirectoryEntry(payload.session);
  }
  if (payload.type === "workspace_git_status") {
    return (
      isNonEmptyString(payload.watchId) &&
      Number.isSafeInteger(payload.revision) &&
      Number(payload.revision) >= 0 &&
      isAgentWorkspaceGitStatus(payload.status)
    );
  }
  if (payload.type === "machine_link") {
    return (
      isNonEmptyString(payload.sshAlias) &&
      ["connecting", "up", "down"].includes(payload.state as string) &&
      (payload.error === null || typeof payload.error === "string")
    );
  }
  return false;
}

function isNullableGitString(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function isGitCount(value: unknown): value is number {
  return Number.isSafeInteger(value) && Number(value) >= 0;
}

export function isAgentWorkspaceGitStatus(
  value: unknown,
): value is AgentWorkspaceGitStatus {
  return (
    isRecord(value) &&
    typeof value.isGit === "boolean" &&
    isNullableGitString(value.repositoryRoot) &&
    isNullableGitString(value.branch) &&
    isNullableGitString(value.upstream) &&
    (value.ahead === null || isGitCount(value.ahead)) &&
    (value.behind === null || isGitCount(value.behind)) &&
    typeof value.dirty === "boolean" &&
    isGitCount(value.changedFiles) &&
    isGitCount(value.additions) &&
    isGitCount(value.deletions) &&
    typeof value.lineStatsComplete === "boolean" &&
    (value.files === undefined ||
      (Array.isArray(value.files) &&
        value.files.every(
          (file) =>
            isRecord(file) &&
            typeof file.path === "string" &&
            isNullableGitString(file.originalPath) &&
            isNullableGitString(file.indexStatus) &&
            isNullableGitString(file.worktreeStatus),
        ))) &&
    (value.base === undefined ||
      value.base === null ||
      isAgentWorkspaceGitBase(value.base))
  );
}

export function isAgentWorkspaceGitBase(
  value: unknown,
): value is AgentWorkspaceGitBase {
  return (
    isRecord(value) &&
    isNonEmptyString(value.ref) &&
    isNonEmptyString(value.name) &&
    isGitCount(value.changedFiles) &&
    isGitCount(value.additions) &&
    isGitCount(value.deletions) &&
    typeof value.lineStatsComplete === "boolean"
  );
}

export function isAgentWorkspaceChangesCompare(
  value: unknown,
): value is AgentWorkspaceChangesCompare {
  return AGENT_WORKSPACE_CHANGES_COMPARES.some((compare) => compare === value);
}

export function isAgentWorkspaceChanges(
  value: unknown,
): value is AgentWorkspaceChanges {
  return (
    isRecord(value) &&
    isAgentWorkspaceChangesCompare(value.compare) &&
    (value.base === null ||
      (isRecord(value.base) &&
        isNonEmptyString(value.base.ref) &&
        isNonEmptyString(value.base.name))) &&
    Array.isArray(value.files) &&
    value.files.length <= AGENT_WORKSPACE_CHANGES_MAX_FILES &&
    value.files.every(
      (file) =>
        isRecord(file) &&
        isNonEmptyString(file.path) &&
        (file.originalPath === null || isNonEmptyString(file.originalPath)) &&
        ["added", "modified", "deleted", "renamed"].includes(
          file.change as string,
        ) &&
        isGitCount(file.additions) &&
        isGitCount(file.deletions) &&
        typeof file.binary === "boolean",
    ) &&
    isRecord(value.total) &&
    isGitCount(value.total.files) &&
    isGitCount(value.total.additions) &&
    isGitCount(value.total.deletions) &&
    typeof value.truncated === "boolean"
  );
}

const MAX_GIT_REF_NAME_LENGTH = 255;

/** Shape check only; the workspace host validates names with Git itself. */
export function isAgentWorkspaceGitRefName(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= MAX_GIT_REF_NAME_LENGTH &&
    !value.startsWith("-") &&
    !/[\u0000-\u001f\u007f]/u.test(value)
  );
}

export function isAgentWorkspaceGitSwitchTarget(
  value: unknown,
): value is AgentWorkspaceGitSwitchTarget {
  if (!isRecord(value) || !isAgentWorkspaceGitRefName(value.name)) return false;
  switch (value.kind) {
    case "local":
    case "new":
      return Object.keys(value).length === 2;
    case "remote":
      return (
        isAgentWorkspaceGitRefName(value.remote) &&
        Object.keys(value).length === 3
      );
    default:
      return false;
  }
}

export function isAgentWorkspaceGitBaseRef(
  value: unknown,
): value is AgentWorkspaceGitBaseRef {
  return (
    isAgentWorkspaceGitSwitchTarget(value) &&
    (value.kind === "local" || value.kind === "remote")
  );
}

export function isAgentWorkspaceGitBranches(
  value: unknown,
): value is AgentWorkspaceGitBranches {
  return (
    isRecord(value) &&
    typeof value.isGit === "boolean" &&
    isNullableGitString(value.current) &&
    typeof value.truncated === "boolean" &&
    Array.isArray(value.branches) &&
    value.branches.every(
      (branch) =>
        isRecord(branch) &&
        isNonEmptyString(branch.name) &&
        isNullableGitString(branch.remote) &&
        typeof branch.current === "boolean" &&
        isNullableGitString(branch.worktreePath) &&
        (branch.committedAt === null || isGitCount(branch.committedAt)),
    )
  );
}

export function isAgentWorkspaceGitSwitchResult(
  value: unknown,
): value is AgentWorkspaceGitSwitchResult {
  if (!isRecord(value)) return false;
  switch (value.status) {
    case "switched":
      return (
        isNonEmptyString(value.branch) &&
        typeof value.stashed === "boolean" &&
        typeof value.restored === "boolean" &&
        isNullableGitString(value.keptStash)
      );
    case "changes_present":
      return isGitCount(value.changedFiles);
    case "agent_running":
      return true;
    default:
      return false;
  }
}

export function isAgentWorkspaceGitWorktree(
  value: unknown,
): value is AgentWorkspaceGitWorktree {
  return (
    isRecord(value) &&
    isNonEmptyString(value.path) &&
    isNonEmptyString(value.worktreePath) &&
    isNonEmptyString(value.name) &&
    isNonEmptyString(value.branch)
  );
}

export function isAgentWorkspaceGitWorktreeInspection(
  value: unknown,
): value is AgentWorkspaceGitWorktreeInspection {
  return (
    isRecord(value) &&
    typeof value.exists === "boolean" &&
    isNullableGitString(value.worktreePath) &&
    isNullableGitString(value.branch) &&
    isGitCount(value.changedFiles)
  );
}

export * from "./terminal";
