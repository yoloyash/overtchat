import { z } from "zod";
import { isAbsoluteAgentPath } from "./paths";

export const CONNECTOR_SHELL_MODES = ["interactive", "login"] as const;
export type ConnectorShellMode = (typeof CONNECTOR_SHELL_MODES)[number];

export const AGENT_PROVIDER_IDS = [
  "pi",
  "omp",
  "codex",
  "opencode",
  "claude",
  "hermes",
] as const;
export type AgentProviderId = (typeof AGENT_PROVIDER_IDS)[number];
export type AgentRuntimeStatus = "idle" | "running" | "exited";

/** Longest status text a connector sends; clients truncate further for display. */
export const AGENT_STATUS_TEXT_LIMIT = 280;
const agentStatusTextSchema = z.string().max(AGENT_STATUS_TEXT_LIMIT);

/** The request an agent is blocked on, summarized for lists and notifications. */
export const agentSessionAttentionSchema = z.object({
  kind: z.enum(["approval", "question"]),
  /** Interaction id; a new id is a new request. */
  id: z.string().min(1),
  requestedAt: z.number().finite(),
  /** One line, such as the question or the tool action. */
  title: agentStatusTextSchema,
  /** A command, path or other short detail. */
  detail: agentStatusTextSchema.optional(),
});
export type AgentSessionAttention = z.infer<typeof agentSessionAttentionSchema>;

export const agentTurnSummarySchema = z.object({
  outcome: z.enum(["completed", "failed", "stopped"]),
  startedAt: z.number().finite().nullable(),
  endedAt: z.number().finite(),
  /** Plain-text start of the final assistant reply. */
  preview: agentStatusTextSchema.optional(),
  error: agentStatusTextSchema.optional(),
});
export type AgentTurnSummary = z.infer<typeof agentTurnSummarySchema>;

export const AGENT_THINKING_LEVELS = [
  "off",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
] as const;
export type AgentThinkingLevel = (typeof AGENT_THINKING_LEVELS)[number];

export const AGENT_TRANSPORT_IDS = ["local", "ssh"] as const;
export type AgentTransportId = (typeof AGENT_TRANSPORT_IDS)[number];

const connectorIdSchema = z.string().min(1).max(128);
const sshAliasSchema = z
  .string()
  .trim()
  .min(1)
  .max(253)
  .regex(/^(?!-)[a-zA-Z0-9._-]+$/, "Enter a valid SSH host alias.");

const connectionBaseSchema = z.object({
  connectorId: connectorIdSchema,
  provider: z.enum(AGENT_PROVIDER_IDS),
  name: z.string().trim().min(1).max(80),
  executable: z.string().trim().min(1).max(500),
});

export const localConnectionDraftSchema = connectionBaseSchema.extend({
  transport: z.literal("local"),
});

export const sshConnectionDraftSchema = connectionBaseSchema.extend({
  transport: z.literal("ssh"),
  sshAlias: sshAliasSchema,
});

export const agentConnectionDraftSchema = z.discriminatedUnion("transport", [
  localConnectionDraftSchema,
  sshConnectionDraftSchema,
]);

export const agentDiscoveryTargetSchema = z.discriminatedUnion("transport", [
  z.object({
    connectorId: connectorIdSchema,
    transport: z.literal("local"),
  }),
  z.object({
    connectorId: connectorIdSchema,
    transport: z.literal("ssh"),
    sshAlias: sshAliasSchema,
  }),
]);

export type AgentConnectionDraft = z.infer<
  typeof agentConnectionDraftSchema
>;
export type AgentDiscoveryTarget = z.infer<
  typeof agentDiscoveryTargetSchema
>;
export type LocalConnectionDraft = z.infer<typeof localConnectionDraftSchema>;
export type SshConnectionDraft = z.infer<typeof sshConnectionDraftSchema>;

export const addAgentWorkspaceSchema = z.object({
  path: z
    .string()
    .trim()
    .min(1)
    .max(4_096)
    .refine(isAbsoluteAgentPath, {
      message: "Enter an absolute directory path.",
    }),
  name: z.string().trim().min(1).max(120).optional(),
});

export const detectedAgentInstallationSchema = z.object({
  provider: z.enum(AGENT_PROVIDER_IDS),
  executable: z.string().trim().min(1).max(500),
  version: z.string().trim().min(1).max(120),
  shellMode: z.enum(CONNECTOR_SHELL_MODES),
});

export const agentProviderSnapshotRequestSchema = z.object({
  target: agentDiscoveryTargetSchema,
  refresh: z.boolean().optional(),
});

export const createAgentWorkspaceSchema = z.object({
  target: agentDiscoveryTargetSchema,
  path: addAgentWorkspaceSchema.shape.path,
  installations: z.array(detectedAgentInstallationSchema).optional(),
});

const agentProviderSnapshotEntrySchema = z.discriminatedUnion("status", [
  detectedAgentInstallationSchema.extend({ status: z.literal("ready") }),
  z.object({
    provider: z.enum(AGENT_PROVIDER_IDS),
    status: z.literal("unavailable"),
  }),
]);

export const agentProviderSnapshotSchema = z.object({
  target: agentDiscoveryTargetSchema,
  providers: z.array(agentProviderSnapshotEntrySchema).length(
    AGENT_PROVIDER_IDS.length,
  ),
  refreshedAt: z.number().int().nonnegative(),
});

export type AddAgentWorkspaceInput = z.infer<
  typeof addAgentWorkspaceSchema
>;
export type AgentProviderSnapshotRequest = z.infer<
  typeof agentProviderSnapshotRequestSchema
>;
export type AgentProviderSnapshot = z.infer<
  typeof agentProviderSnapshotSchema
>;
export type AgentProviderSnapshotEntry = AgentProviderSnapshot["providers"][number];

export type AgentSessionListItem = {
  id: string;
  providerSessionId: string;
  name: string | null;
  firstMessage: string | null;
  messageCount: number;
  createdAt: number | null;
  modifiedAt: number | null;
  runtimeStatus: AgentRuntimeStatus;
  /** The fields below are absent from servers that predate attention state. */
  turnStartedAt?: number | null;
  attention?: AgentSessionAttention | null;
  lastTurn?: AgentTurnSummary | null;
  /** End of the latest turn the owner has seen, on the connector's clock. */
  readTurnEndedAt?: number | null;
  /**
   * Where the session sits among its owner's pinned sessions, lowest first;
   * null when it is not pinned. Absent from servers that predate pinning.
   */
  pinOrder?: number | null;
};

export type AgentProviderSessionMetadata = {
  providerSessionId: string;
  providerSessionPath: string;
  name: string | null;
  firstMessage: string | null;
  messageCount: number;
  createdAt: Date | null;
  modifiedAt: Date | null;
  launchConfig?: AgentSessionLaunchConfig;
};

export type AgentWorkspaceListItem = {
  id: string;
  path: string;
  name: string;
  /**
   * Set when OvertChat created this workspace as a Git worktree: the path of
   * the workspace it was created from, on the same machine.
   */
  worktreeParentPath?: string | null;
  sessions: AgentSessionListItem[];
};

export type AgentWorkspaceGitStatus = {
  isGit: boolean;
  repositoryRoot: string | null;
  branch: string | null;
  upstream: string | null;
  ahead: number | null;
  behind: number | null;
  dirty: boolean;
  changedFiles: number;
  additions: number;
  deletions: number;
  lineStatsComplete: boolean;
  /** Present when the connector supports workspace-files-v1. */
  files?: AgentWorkspaceGitFile[];
  /**
   * Present when the connector supports workspace-changes-v1. Null when there
   * is nothing to compare against: no commit yet, or no base branch.
   */
  base?: AgentWorkspaceGitBase | null;
};

/**
 * The branch a workspace's work is compared against, and how much the
 * workspace holds that the branch does not: its commits since they parted
 * plus its uncommitted work.
 */
export type AgentWorkspaceGitBase = {
  /** The exact ref, such as `refs/remotes/origin/main`. */
  ref: string;
  /** The name to show, such as `main`. */
  name: string;
  changedFiles: number;
  additions: number;
  deletions: number;
  lineStatsComplete: boolean;
};

export type AgentWorkspaceGitFile = {
  path: string;
  originalPath: string | null;
  indexStatus: string | null;
  worktreeStatus: string | null;
};

export type AgentWorkspaceGitBranch = {
  /** Local branch name, or the branch name within `remote`. */
  name: string;
  /** Remote name for a remote-tracking branch without a local counterpart. */
  remote: string | null;
  current: boolean;
  /** Another worktree has this local branch checked out, so it cannot be switched to here. */
  worktreePath: string | null;
  /** Last commit time in Unix milliseconds. */
  committedAt: number | null;
};

export type AgentWorkspaceGitBranches = {
  isGit: boolean;
  /** Checked-out branch; null when detached or not a repository. */
  current: string | null;
  /** Local branches first, each group most recently committed first. */
  branches: AgentWorkspaceGitBranch[];
  truncated: boolean;
};

export type AgentWorkspaceGitSwitchTarget =
  | { kind: "local"; name: string }
  /** Creates (or reuses) the local branch that tracks `remote/name`. */
  | { kind: "remote"; remote: string; name: string }
  /** Creates a branch at the current commit, keeping uncommitted changes. */
  | { kind: "new"; name: string };

/** A branch a new worktree starts from. */
export type AgentWorkspaceGitBaseRef =
  | { kind: "local"; name: string }
  | { kind: "remote"; remote: string; name: string };

export type AgentWorkspaceGitWorktree = {
  /** Workspace directory inside the worktree, matching the source workspace's place in its repository. */
  path: string;
  /** Root of the new worktree. */
  worktreePath: string;
  /** Directory name of the worktree, used as the workspace name. */
  name: string;
  branch: string;
};

export type AgentWorkspaceGitWorktreeInspection = {
  /** False when the worktree directory is already gone. */
  exists: boolean;
  worktreePath: string | null;
  branch: string | null;
  /** Uncommitted changes, which removing the worktree discards. Its commits stay on the branch. */
  changedFiles: number;
};

export type AgentWorkspaceGitSwitchResult =
  | {
      status: "switched";
      branch: string;
      /** Uncommitted changes were stashed before switching. */
      stashed: boolean;
      /** Changes stashed by an earlier switch away from `branch` were restored. */
      restored: boolean;
      /** A stash from an earlier switch was kept because `branch` has moved since. */
      keptStash: string | null;
    }
  /** Nothing changed; the repository has uncommitted changes and `stash` was false. */
  | { status: "changes_present"; changedFiles: number }
  /** Nothing changed; an agent turn is running in this repository's working tree. */
  | { status: "agent_running" };

export type AgentWorkspaceDirectoryEntry = {
  name: string;
  path: string;
  kind: "file" | "directory" | "symlink";
  symlink: boolean;
  /** True when Git ignores this visible workspace entry. */
  ignored?: boolean;
};

export type AgentWorkspaceDirectoryListing = {
  path: string;
  entries: AgentWorkspaceDirectoryEntry[];
  truncated: boolean;
};

export type AgentWorkspaceTextFilePreview = {
  kind: "text";
  encoding: "utf-8";
  path: string;
  content: string;
  size: number;
  modifiedAt: number;
};

/** Sent only when the request asked for images (`workspace-files-v2`). */
export type AgentWorkspaceImageFilePreview = {
  kind: "image";
  encoding: "base64";
  mediaType: AgentWorkspaceImageMediaType;
  path: string;
  content: string;
  size: number;
  modifiedAt: number;
};

/** Image files the workspace preview shows, by lower-case file extension. */
export const AGENT_WORKSPACE_IMAGE_MEDIA_TYPES = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
} as const;
export type AgentWorkspaceImageMediaType =
  (typeof AGENT_WORKSPACE_IMAGE_MEDIA_TYPES)[keyof typeof AGENT_WORKSPACE_IMAGE_MEDIA_TYPES];

/** Largest image the workspace preview reads. */
export const AGENT_WORKSPACE_IMAGE_MAX_BYTES = 5 * 1024 * 1024;

/** The image type a workspace path previews as, from its extension. */
export function agentWorkspaceImageMediaType(
  filePath: string,
): AgentWorkspaceImageMediaType | null {
  const name = filePath.split(/[\\/]/u).at(-1)?.toLowerCase() ?? "";
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return null;
  const extension = name.slice(dot + 1);
  return Object.hasOwn(AGENT_WORKSPACE_IMAGE_MEDIA_TYPES, extension)
    ? AGENT_WORKSPACE_IMAGE_MEDIA_TYPES[
        extension as keyof typeof AGENT_WORKSPACE_IMAGE_MEDIA_TYPES
      ]
    : null;
}

/** Extensible read-only preview payload; future content kinds add union members. */
export type AgentWorkspaceFilePreview =
  | AgentWorkspaceTextFilePreview
  | AgentWorkspaceImageFilePreview;

/** Largest patch a workspace file diff returns before it is cut short. */
export const AGENT_WORKSPACE_FILE_DIFF_MAX_BYTES = 512 * 1024;

/**
 * What a list of workspace changes, or one file's diff, is compared between:
 * - `all`: the working tree against where the branch left its base;
 * - `uncommitted`: the working tree against the last commit;
 * - `committed`: the last commit against where the branch left its base.
 */
export const AGENT_WORKSPACE_CHANGES_COMPARES = [
  "all",
  "uncommitted",
  "committed",
] as const;
export type AgentWorkspaceChangesCompare =
  (typeof AGENT_WORKSPACE_CHANGES_COMPARES)[number];

/** The most files one list of workspace changes names; `total` counts them all. */
export const AGENT_WORKSPACE_CHANGES_MAX_FILES = 2000;

export type AgentWorkspaceChangedFile = {
  /** Relative to the workspace. */
  path: string;
  /** The path a renamed file had before. */
  originalPath: string | null;
  change: "added" | "modified" | "deleted" | "renamed";
  /** Binary files count no lines. */
  additions: number;
  deletions: number;
  binary: boolean;
};

/** The files a workspace changed under one comparison (`workspace-changes-v1`). */
export type AgentWorkspaceChanges = {
  compare: AgentWorkspaceChangesCompare;
  /**
   * The base branch, when the repository has one. `all` and `committed` list
   * nothing without it.
   */
  base: { ref: string; name: string } | null;
  files: AgentWorkspaceChangedFile[];
  total: { files: number; additions: number; deletions: number };
  /** True when `files` was cut at the limit. */
  truncated: boolean;
};

/**
 * One file's changes (`workspace-files-v2`): uncommitted ones against the last
 * commit, or another comparison with `workspace-changes-v1`.
 */
export type AgentWorkspaceFileDiff = {
  path: string;
  /** Unified diff text; empty when nothing changed or the file is binary. */
  patch: string;
  /** True when the patch was cut at the size limit. */
  truncated: boolean;
  binary: boolean;
};

export const AGENT_TERMINAL_MIN_COLUMNS = 2;
export const AGENT_TERMINAL_MAX_COLUMNS = 1_000;
export const AGENT_TERMINAL_MIN_ROWS = 1;
export const AGENT_TERMINAL_MAX_ROWS = 1_000;
export const AGENT_TERMINAL_MAX_INPUT_CHARS = 64 * 1_024;
export const AGENT_TERMINAL_MAX_OUTPUT_CHARS = 256 * 1_024;
export const AGENT_TERMINAL_MAX_SNAPSHOT_CHARS = 4 * 1_024 * 1_024;

export type AgentTerminalSize = {
  cols: number;
  rows: number;
};

export type AgentTerminalSnapshot = AgentTerminalSize & {
  workspaceId: string;
  revision: number;
  data: string;
  exited: boolean;
  exitCode: number | null;
  signal: number | null;
};

export type AgentTerminalEvent =
  | {
      type: "output";
      revision: number;
      data: string;
    }
  | {
      type: "exit";
      revision: number;
      exitCode: number | null;
      signal: number | null;
    };

export type AgentConnectionListItem = {
  id: string;
  provider: AgentProviderId;
  executable: string;
  detectedVersion: string | null;
  lastValidatedAt: number | null;
  host: {
    id: string;
    connectorId: string;
    name: string;
    transport: AgentTransportId;
    sshAlias: string | null;
  };
  workspaces: AgentWorkspaceListItem[];
};

export type HostConnectorListItem = {
  id: string;
  name: string;
  managed: boolean;
  version: string | null;
  lastSeenAt: number | null;
  online: boolean;
  upgrade: {
    version: string;
    command: string;
  } | null;
  /**
   * The connector that installed this one over SSH and carries its traffic to
   * the server. Null for a connector that dials on its own; absent from a
   * server that predates links.
   */
  via?: {
    connectorId: string;
    sshAlias: string;
    /** Null until the connector that keeps the link has reported on it. */
    link: { state: MachineLinkState; error: string | null } | null;
  } | null;
  /**
   * Set while the connector is behind the server and can upgrade itself when
   * asked. Null otherwise; absent from a server that predates it.
   */
  update?: {
    status: "available" | "running" | "failed";
    error: string | null;
  } | null;
};

/** A link one connector keeps open so another can reach the server. */
export type MachineLinkState = "connecting" | "up" | "down";

export type HostConnectorPairing = {
  pairCode: string;
  expiresAt: number;
  command: string;
  /** Whether a connector is running the command on the machine over SSH. */
  installing?: boolean;
};

/** An install a connector runs on a machine it reaches over SSH. */
export type HostConnectorInstallStatus = {
  connectorId: string;
  sshAlias: string;
  /** `installed` is reported for a short while, then the entry is dropped. */
  status: "running" | "failed" | "installed";
  /** What the installer reported when it failed. */
  error: string | null;
  /** The machine cannot have a connector at all, so no command is offered. */
  unsupported?: boolean;
  /** Once installed: the machine's own connector, new or already there. */
  machineConnectorId?: string | null;
};

/** What the connector that runs a pairing command becomes. */
export type HostConnectorPairingRequest =
  /** Another machine, beside the connectors already paired. */
  | { target: "new" }
  /** A connector paired before, which keeps its workspaces and chats. */
  | { target: "connector"; connectorId: string }
  /**
   * A machine `connectorId` reaches over SSH. Its workspaces and chats move to
   * the connector installed on it.
   */
  | {
      target: "machine";
      connectorId: string;
      sshAlias: string;
      /** Asks `connectorId` to run the install command over SSH itself. */
      install?: boolean;
    };

export type AgentModel = {
  provider: AgentProviderId;
  id: string;
  label: string;
  description?: string;
  isDefault?: boolean;
  metadata?: {
    provider?: string;
    modelId?: string;
  };
  api: string;
  baseUrl: string;
  reasoning: boolean;
  input: Array<"text" | "image">;
  contextWindow: number | null;
  maxTokens: number | null;
  thinkingOptions?: AgentSelectOption[];
  defaultThinkingOptionId?: string;
  cost: {
    input: number;
    output: number;
    cacheRead: number;
    cacheWrite: number;
  };
};

export type AgentSelectOption = {
  id: string;
  label: string;
  description?: string;
  isDefault?: boolean;
};

export const agentSessionLaunchConfigSchema = z
  .object({
    model: z.string().trim().min(1).max(500).optional(),
    thinkingOptionId: z.string().trim().min(1).max(120).optional(),
    modeId: z.string().trim().min(1).max(120).optional(),
  })
  .strict();

export type AgentSessionLaunchConfig = z.infer<
  typeof agentSessionLaunchConfigSchema
>;

export type AgentProviderNotice = {
  type: "info" | "warning";
  message: string;
};

export function isAgentProviderNotice(value: unknown): value is AgentProviderNotice {
  return (
    value !== null &&
    typeof value === "object" &&
    (Reflect.get(value, "type") === "info" ||
      Reflect.get(value, "type") === "warning") &&
    typeof Reflect.get(value, "message") === "string"
  );
}

export type AgentReadyConnectionProbe = {
  status: "ready";
  version: string;
  models: AgentModel[];
  shellMode: ConnectorShellMode;
};

export type AgentConnectionProbe = AgentReadyConnectionProbe;

export type DetectedAgentInstallation = {
  provider: AgentProviderId;
  executable: string;
  version: string;
  shellMode: ConnectorShellMode;
};

export type AgentSshHostCandidate = {
  alias: string;
  hostname: string;
  port: number;
  username: string;
};

export type AgentDirectoryListing = {
  path: string;
  parent: string | null;
  directories: Array<{
    name: string;
    path: string;
  }>;
};

export type AgentSlashCommand = {
  name: string;
  description?: string;
  source:
    | "builtin"
    | "extension"
    | "prompt"
    | "skill"
    | "custom"
    | "mcp_prompt"
    | "file";
  argumentHint?: string;
};

export const AGENT_IMAGE_MEDIA_TYPES = [
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
] as const;

export const MAX_AGENT_IMAGES = 4;
export const MAX_AGENT_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_AGENT_IMAGE_TOTAL_BYTES = 20 * 1024 * 1024;

export const agentPromptImageSchema = z.object({
  uploadId: z.string().uuid(),
  filename: z.string().trim().min(1).max(500),
  mediaType: z.enum(AGENT_IMAGE_MEDIA_TYPES),
});

export type AgentPromptImage = z.infer<typeof agentPromptImageSchema>;

export type AgentQueuedMessage = {
  id: string;
  message: string;
  images?: AgentPromptImage[];
  status: "pending" | "sending" | "uncertain";
};

export type AgentInteractionValue =
  | string
  | number
  | boolean
  | string[];

export type AgentRewindMode = "conversation" | "files" | "both";

export type AgentRuntimeCapabilities = {
  steer: boolean;
  /** Defaults to supported for existing providers. */
  renameSession?: boolean;
  customCompactionInstructions?: boolean;
  usage?: boolean;
  rewindConversation?: boolean;
  rewindFiles?: boolean;
  rewindBoth?: boolean;
  editSentMessages?: boolean;
  forkMessages?: boolean;
};

export const AGENT_COLLABORATION_MODES = ["default", "plan"] as const;
export type AgentCollaborationMode =
  (typeof AGENT_COLLABORATION_MODES)[number];

export type AgentMode = {
  id: string;
  label: string;
  description: string;
  dangerous?: boolean;
};

export type AgentProviderCatalog = {
  provider: AgentProviderId;
  models: AgentModel[];
  modes: AgentMode[];
  defaultModeId?: string | null;
};

const agentSelectOptionSchema = z.object({
  id: z.string().trim().min(1).max(120),
  label: z.string().min(1),
  description: z.string().optional(),
  isDefault: z.boolean().optional(),
});

const agentModelSchema = z.object({
  provider: z.enum(AGENT_PROVIDER_IDS),
  id: z.string().min(1),
  label: z.string().min(1),
  description: z.string().optional(),
  isDefault: z.boolean().optional(),
  metadata: z
    .object({
      provider: z.string().optional(),
      modelId: z.string().optional(),
    })
    .optional(),
  api: z.string(),
  baseUrl: z.string(),
  reasoning: z.boolean(),
  input: z.array(z.enum(["text", "image"])),
  contextWindow: z.number().int().positive().nullable(),
  maxTokens: z.number().int().positive().nullable(),
  thinkingOptions: z.array(agentSelectOptionSchema).optional(),
  defaultThinkingOptionId: z.string().trim().min(1).max(120).optional(),
  cost: z.object({
    input: z.number().nonnegative(),
    output: z.number().nonnegative(),
    cacheRead: z.number().nonnegative(),
    cacheWrite: z.number().nonnegative(),
  }),
});

const agentModeSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  description: z.string(),
  dangerous: z.boolean().optional(),
});

export const agentProviderCatalogSchema = z
  .object({
    provider: z.enum(AGENT_PROVIDER_IDS),
    models: z.array(agentModelSchema).min(1),
    modes: z.array(agentModeSchema),
    defaultModeId: z.string().min(1).nullable().optional(),
  })
  .superRefine((catalog, context) => {
    for (const [index, model] of catalog.models.entries()) {
      if (model.provider !== catalog.provider) {
        context.addIssue({
          code: "custom",
          path: ["models", index, "provider"],
          message: "Model provider must match the catalog provider.",
        });
      }
    }
    if (
      catalog.defaultModeId &&
      !catalog.modes.some((mode) => mode.id === catalog.defaultModeId)
    ) {
      context.addIssue({
        code: "custom",
        path: ["defaultModeId"],
        message: "Default mode must be present in the catalog.",
      });
    }
  });

export const AGENT_GOAL_STATUSES = [
  "active",
  "paused",
  "blocked",
  "usageLimited",
  "budgetLimited",
  "complete",
] as const;
export type AgentGoalStatus = (typeof AGENT_GOAL_STATUSES)[number];

export type AgentGoal = {
  objective: string;
  status: AgentGoalStatus;
  tokenBudget: number | null;
  tokensUsed: number;
  timeUsedSeconds: number;
  createdAt: number;
  updatedAt: number;
};

export type AgentUsageWindow = {
  id: string;
  label: string;
  usedPercent: number;
  resetsAt: number | null;
  windowDurationMins: number | null;
};

export type AgentUsageSnapshot = {
  planType: string | null;
  windows: AgentUsageWindow[];
  credits: {
    balance: string | null;
    unlimited: boolean;
  } | null;
  activity: {
    lifetimeTokens: number | null;
    currentStreakDays: number | null;
    longestStreakDays: number | null;
    peakDailyTokens: number | null;
  } | null;
  unavailableReason: string | null;
};

const clientMessageIdSchema = z.string().min(1).max(500).optional();

export const agentSessionCommandSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("prompt"),
    message: z.string().trim().max(200_000),
    images: z.array(agentPromptImageSchema).max(MAX_AGENT_IMAGES).optional(),
    clientMessageId: clientMessageIdSchema,
  }),
  z.object({ type: z.literal("abort") }),
  z.object({
    type: z.literal("queue"),
    message: z.string().trim().max(200_000),
    images: z.array(agentPromptImageSchema).max(MAX_AGENT_IMAGES).optional(),
    clientMessageId: clientMessageIdSchema,
  }),
  z.object({
    type: z.literal("remove_queued_message"),
    id: z.string().min(1).max(500),
  }),
  z.object({
    type: z.literal("steer_queued_message"),
    id: z.string().min(1).max(500),
  }),
  z.object({
    type: z.literal("set_model"),
    modelId: z.string().trim().min(1).max(500),
  }),
  z.object({
    type: z.literal("set_thinking_level"),
    level: z.string().trim().min(1).max(120),
  }),
  z.object({
    type: z.literal("set_collaboration_mode"),
    mode: z.enum(AGENT_COLLABORATION_MODES),
  }),
  z.object({
    type: z.literal("set_fast_mode"),
    enabled: z.boolean(),
  }),
  z.object({
    type: z.literal("set_mode"),
    modeId: z.string().trim().min(1).max(120),
  }),
  z.object({
    type: z.literal("update_goal"),
    action: z.enum(["set", "pause", "resume", "clear"]),
    objective: z.string().trim().min(1).max(20_000).optional(),
  }),
  z.object({
    type: z.literal("implement_plan"),
    plan: z.string().trim().max(100_000),
    clientMessageId: clientMessageIdSchema,
  }),
  z.object({
    type: z.literal("compact"),
    customInstructions: z.string().trim().max(20_000).optional(),
  }),
  z.object({
    type: z.literal("set_auto_compaction"),
    enabled: z.boolean(),
  }),
  z.object({
    type: z.literal("set_session_name"),
    name: z.string().trim().min(1).max(120),
  }),
  z.object({ type: z.literal("new_session") }),
  z.object({ type: z.literal("reload_history") }),
  z.object({ type: z.literal("show_usage") }),
  z.object({
    type: z.literal("rewind"),
    messageId: z.string().min(1).max(500),
    mode: z.enum(["conversation", "files", "both"]),
  }),
  z.object({
    type: z.literal("edit_message"),
    messageId: z.string().min(1).max(500),
  }),
  z.object({
    type: z.literal("fork_message"),
    messageId: z.string().min(1).max(500),
  }),
  z.object({
    type: z.literal("interaction_response"),
    id: z.string().min(1).max(500),
    value: z.string().max(200_000).optional(),
    values: z
      .record(
        z.string().min(1).max(500),
        z.union([
          z.string().max(200_000),
          z.number().finite(),
          z.boolean(),
          z.array(z.string().max(20_000)).max(500),
        ]),
      )
      .optional(),
    confirmed: z.boolean().optional(),
    cancelled: z.boolean().optional(),
  }),
  z.object({ type: z.literal("retry_interactive") }),
]);

export type AgentSessionCommand = z.infer<typeof agentSessionCommandSchema>;

export type AgentSessionStats = {
  sessionFile: string | null;
  sessionId: string | null;
  userMessages: number;
  assistantMessages: number;
  toolCalls: number;
  toolResults: number;
  totalMessages: number;
  tokens: {
    input: number;
    output: number;
    cacheRead: number;
    cacheWrite: number;
    total: number;
  };
  cost: number;
  contextUsage?: {
    tokens: number | null;
    contextWindow: number;
    percent: number | null;
  };
};

/** Usage is independent of transcript counts. Null explicitly clears unknown context. */
export const agentUsageUpdateSchema = z.object({
  tokens: z
    .object({
      input: z.number().nonnegative(),
      output: z.number().nonnegative(),
      cacheRead: z.number().nonnegative(),
      cacheWrite: z.number().nonnegative(),
      total: z.number().nonnegative(),
    })
    .optional(),
  cost: z.number().nonnegative().optional(),
  contextUsage: z
    .object({
      tokens: z.number().nonnegative().nullable(),
      contextWindow: z.number().positive(),
      percent: z.number().nonnegative().nullable(),
    })
    .nullable()
    .optional(),
});

export type AgentUsageUpdate = z.infer<typeof agentUsageUpdateSchema>;

export type AgentRuntimeSnapshot = {
  /** Present only on a client transcript window, never the canonical timeline. */
  history?: { beforeCursor: string | null };
  sessionId: string;
  provider: AgentProviderId;
  capabilities: AgentRuntimeCapabilities;
  status: AgentRuntimeStatus;
  activeTurn: { startedAt: number } | null;
  state: Record<string, unknown>;
  messages: unknown[];
  models: AgentModel[];
  commands: AgentSlashCommand[];
  stats: AgentSessionStats;
  queuedMessages: AgentQueuedMessage[];
  readOnly?: {
    reason: string;
    retryable: boolean;
  };
  pendingInteraction?: {
    type: "interaction_request";
    id: string;
    method: string;
    [key: string]: unknown;
  };
  error?: string;
};

export type AgentRuntimeEnvelope =
  | {
      epoch: string;
      sequence: number;
      type: "snapshot";
      data: AgentRuntimeSnapshot;
      /**
       * Set by a runtime when its rows are the ones its earlier envelopes
       * already produced, so only the session's state can differ. The
       * connector timeline then records and delivers the changed state in
       * place of the snapshot; the mark itself never reaches a client.
       */
      rows?: "unchanged";
    }
  | {
      epoch: string;
      sequence: number;
      type: "runtime_event";
      data: {
        type: string;
        [key: string]: unknown;
      };
    };

export type AgentRuntimeCursor = {
  epoch: string;
  sequence: number;
};

/**
 * An authoritative point-in-time reconciliation result owned by the Host
 * Connector. Reset snapshots are deliberately not runtime envelopes: reading
 * current state must not consume a sequence number that other subscribers can
 * never observe.
 */
export type AgentSessionSync =
  | {
      reset: true;
      cursor: AgentRuntimeCursor;
      snapshot: AgentRuntimeSnapshot;
    }
  | {
      reset: false;
      cursor: AgentRuntimeCursor;
      events: AgentRuntimeEnvelope[];
    };
