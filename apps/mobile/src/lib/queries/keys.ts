export const queryKeys = {
  chatUsage: (id: string) => ["chat", id, "usage"] as const,
  settingsRoot: () => ["settings"] as const,
  settings: (path: string) => ["settings", path] as const,
  authCookie: (server: string, sessionId?: string, updatedAt?: string) =>
    ["authCookie", server, sessionId, updatedAt] as const,
  capabilities: () => ["capabilities", "public"] as const,
  twoFactor: () => ["two-factor"] as const,
  signInMethods: (server: string) => ["sign-in-methods", server] as const,
  signInRequests: (server: string) => ["sign-in-requests", server] as const,
  agentConnections: (server: string) =>
    ["agents", server, "connections"] as const,
  agentSession: (server: string, id: string) =>
    ["agents", server, "session", id] as const,
  agentCatalog: (server: string, workspace: string, provider: string) =>
    ["agents", server, "catalog", workspace, provider] as const,
  agentGitStatus: (server: string, workspace: string) =>
    ["agents", server, "git-status", workspace] as const,
  agentProviderSnapshot: (server: string, target: string) =>
    ["agents", server, "provider-snapshot", target] as const,
  modelConfigs: () => ["modelConfigs"] as const,
  modelPreferences: (server: string, userId: string) => ["modelPreferences", server, userId] as const,
  chats: () => ["chats"] as const,
  // Not under "chats": refreshing the list must not ask this again.
  activeChats: () => ["activeChats"] as const,
  chatShare: (server: string, id: string) => ["chatShare", server, id] as const,
  sharePreview: (server: string, id: string) => ["sharePreview", server, id] as const,
  chatMessages: (id: string) => ["chat", id, "messages"] as const,
  search: (q: string) => ["search", q] as const,
  projects: () => ["projects"] as const,
  project: (id: string) => ["projects", id] as const,
  projectFiles: (id: string) => ["projects", id, "files"] as const,
  personalization: () => ["personalization"] as const,
  scheduledTasksRoot: () => ["scheduledTasks"] as const,
  scheduledTasks: () => ["scheduledTasks", "list"] as const,
  scheduledTaskRuns: (id: string) => ["scheduledTasks", "runs", id] as const,
  scheduledTaskActivity: () => ["scheduledTasks", "activity"] as const,
};
