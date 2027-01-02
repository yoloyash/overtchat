export const libraryKeys = {
  all: () => ["library"] as const,
  list: (query: string) => [...libraryKeys.all(), "list", query] as const,
};

export const chatKeys = {
  all: () => ["chats"] as const,
  list: () => [...chatKeys.all(), "list"] as const,
  active: () => [...chatKeys.all(), "active"] as const,
  detail: (id: string) => [...chatKeys.all(), "detail", id] as const,
  usage: (id: string) => [...chatKeys.detail(id), "usage"] as const,
};

export const scheduledTaskKeys = {
  all: () => ["scheduledTasks"] as const,
  list: () => [...scheduledTaskKeys.all(), "list"] as const,
  runs: (id: string) => [...scheduledTaskKeys.all(), "runs", id] as const,
  activity: () => [...scheduledTaskKeys.all(), "activity"] as const,
};

export const shareKeys = {
  all: () => ["shares"] as const,
  chat: (id: string) => [...shareKeys.all(), "chat", id] as const,
  preview: (id: string) => [...shareKeys.all(), "preview", id] as const,
  public: (id: string) => ["publicShare", id] as const,
};

export const projectKeys = {
  all: () => ["projects"] as const,
  list: () => [...projectKeys.all(), "list"] as const,
  detail: (id: string) => [...projectKeys.all(), "detail", id] as const,
  files: (id: string) => [...projectKeys.all(), "files", id] as const,
};

export const agentConnectionKeys = {
  all: () => ["agentConnections"] as const,
  list: () => [...agentConnectionKeys.all(), "list"] as const,
  connectors: () => [...agentConnectionKeys.all(), "connectors"] as const,
  sshHosts: (connectorId: string) =>
    [...agentConnectionKeys.all(), "sshHosts", connectorId] as const,
  discovery: (
    connectorId: string,
    transport: "local" | "ssh",
    sshAlias: string,
  ) =>
    [
      ...agentConnectionKeys.all(),
      "discovery",
      connectorId,
      transport,
      sshAlias,
    ] as const,
  providerSnapshot: (
    connectorId: string,
    transport: "local" | "ssh",
    sshAlias: string,
  ) =>
    [
      ...agentConnectionKeys.all(),
      "providerSnapshot",
      connectorId,
      transport,
      sshAlias,
    ] as const,
  targetDirectories: (
    connectorId: string,
    transport: "local" | "ssh",
    sshAlias: string,
    path: string,
  ) =>
    [
      ...agentConnectionKeys.all(),
      "targetDirectories",
      connectorId,
      transport,
      sshAlias,
      path,
    ] as const,
  catalog: (workspaceId: string, provider: string) =>
    [...agentConnectionKeys.all(), "catalog", workspaceId, provider] as const,
};

export const agentSessionKeys = {
  all: () => ["agentSessions"] as const,
  detail: (id: string) =>
    [...agentSessionKeys.all(), "detail", id] as const,
  search: (id: string, anchor: string, query: string) =>
    [...agentSessionKeys.all(), "search", id, anchor, query] as const,
};

export const agentWorkspaceKeys = {
  all: () => ["agentWorkspaces"] as const,
  gitStatus: (id: string) =>
    [...agentWorkspaceKeys.all(), "gitStatus", id] as const,
  gitBranches: (id: string) =>
    [...agentWorkspaceKeys.all(), "gitBranches", id] as const,
  worktree: (id: string) =>
    [...agentWorkspaceKeys.all(), "worktree", id] as const,
  directories: (id: string) =>
    [...agentWorkspaceKeys.all(), "directory", id] as const,
  directory: (id: string, path: string) =>
    [...agentWorkspaceKeys.directories(id), path] as const,
  file: (id: string, path: string) =>
    [...agentWorkspaceKeys.all(), "file", id, path] as const,
  /** The uncommitted comparison keeps the key it always had. */
  fileDiff: (id: string, path: string, compare = "uncommitted") =>
    compare === "uncommitted"
      ? ([...agentWorkspaceKeys.all(), "file-diff", id, path] as const)
      : ([...agentWorkspaceKeys.all(), "file-diff", id, path, compare] as const),
  changes: (id: string) =>
    [...agentWorkspaceKeys.all(), "changes", id] as const,
  changesOf: (id: string, compare: string, revision: string) =>
    [...agentWorkspaceKeys.changes(id), compare, revision] as const,
};

export const modelConfigKeys = {
  all: () => ["modelConfigs"] as const,
  publicList: () => [...modelConfigKeys.all(), "list", "public"] as const,
  adminList: () => [...modelConfigKeys.all(), "list", "admin"] as const,
  health: (id: string) => [...modelConfigKeys.all(), "health", id] as const,
  credentials: (id: string) =>
    [...modelConfigKeys.all(), "credentials", id] as const,
};

export const modelPreferenceKeys = {
  detail: (userId: string) => ["modelPreferences", userId] as const,
};

export const mcpServerKeys = {
  all: () => ["mcpServers"] as const,
  adminList: () => [...mcpServerKeys.all(), "list", "admin"] as const,
  availableList: () => [...mcpServerKeys.all(), "list", "available"] as const,
  health: (id: string) => [...mcpServerKeys.all(), "health", id] as const,
};

export const integrationKeys = {
  all: () => ["integrations"] as const,
  list: () => [...integrationKeys.all(), "list"] as const,
  oauthClient: (provider: string) =>
    [...integrationKeys.all(), "oauthClient", provider] as const,
};

export const serverCapabilityKeys = {
  all: () => ["serverCapabilities"] as const,
  list: () => [...serverCapabilityKeys.all(), "list"] as const,
};

export const userKeys = {
  all: () => ["users"] as const,
  list: () => [...userKeys.all(), "list"] as const,
};

export const personalizationKeys = {
  all: () => ["personalization"] as const,
  detail: () => [...personalizationKeys.all(), "detail"] as const,
};

export const activityKeys = {
  all: () => ["activity"] as const,
  leaderboard: (period: string) =>
    [...activityKeys.all(), "leaderboard", period] as const,
  profile: (userId: string, timeZone: string) =>
    [...activityKeys.all(), "profile", userId, timeZone] as const,
};

export const searchKeys = {
  all: () => ["search"] as const,
  byQuery: (q: string) => [...searchKeys.all(), q] as const,
};

export const appUpdateKeys = {
  all: () => ["appUpdate"] as const,
  status: () => [...appUpdateKeys.all(), "status"] as const,
};

export const authKeys = {
  all: () => ["auth"] as const,
  session: () => [...authKeys.all(), "session"] as const,
  twoFactor: () => [...authKeys.all(), "two-factor"] as const,
  signInRequests: () => [...authKeys.all(), "sign-in-requests"] as const,
  signInMethods: () => [...authKeys.all(), "sign-in-methods"] as const,
};
