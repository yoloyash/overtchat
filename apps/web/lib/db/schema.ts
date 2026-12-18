import { relations, sql } from "drizzle-orm";
import {
  sqliteTable,
  text,
  integer,
  index,
  primaryKey,
  uniqueIndex,
  type AnySQLiteColumn,
} from "drizzle-orm/sqlite-core";
import type { UIMessage, UIMessagePart, UIDataTypes, UITools } from "ai";
import {
  CHAT_GENERATION_STATUSES,
  CHAT_KINDS,
  SCHEDULED_TASK_RUN_STATUSES,
  SCHEDULED_TASK_RUN_TRIGGERS,
  MODEL_SELECTION_MODES,
  type ChatGenerationStatus,
  type ChatKind,
  type ModelCapabilities,
  type ScheduledTaskRunStatus,
  type ScheduledTaskRunTrigger,
  type TaskSchedule,
  type RoutingSettings,
} from "@overtchat/shared";
import {
  API_FORMAT_IDS,
  PROVIDER_IDS,
} from "@/lib/providers/catalog";
import type { ModelPricing } from "@/lib/model-config/schema";
import type { ReasoningOverride } from "@/lib/model-config/reasoning-override";
import { MODEL_CREDENTIAL_SCOPES } from "@overtchat/shared/admin-settings";
import type { McpServerConfig } from "@/lib/mcp/schema";
import {
  INTEGRATION_CONNECTION_STATUSES,
  INTEGRATION_PROVIDERS,
  type IntegrationId,
} from "@/lib/integrations/schema";
import type { AgentTurnSummary } from "@overtchat/agent-bridge";

// One durable bootstrap record. A null nonce means setup is permanently closed.
export const initialSetup = sqliteTable("initial_setup", {
  id: integer("id").primaryKey(),
  nonce: text("nonce"),
});

export const user = sqliteTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: integer("email_verified", { mode: "boolean" })
    .default(false)
    .notNull(),
  image: text("image"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
    .notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
    .$onUpdate(() => /* @__PURE__ */ new Date())
    .notNull(),
  role: text("role"),
  banned: integer("banned", { mode: "boolean" }).default(false),
  banReason: text("ban_reason"),
  banExpires: integer("ban_expires", { mode: "timestamp_ms" }),
  twoFactorEnabled: integer("two_factor_enabled", { mode: "boolean" }).default(
    false,
  ),
});

// Better Auth's twoFactor plugin. The secret and backup codes are encrypted
// with BETTER_AUTH_SECRET; `verified` stays false until the first code checks.
export const twoFactor = sqliteTable(
  "two_factor",
  {
    id: text("id").primaryKey(),
    secret: text("secret").notNull(),
    backupCodes: text("backup_codes").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    verified: integer("verified", { mode: "boolean" }).default(true),
    failedVerificationCount: integer("failed_verification_count").default(0),
    lockedUntil: integer("locked_until", { mode: "timestamp_ms" }),
  },
  (table) => [
    index("twoFactor_secret_idx").on(table.secret),
    index("twoFactor_userId_idx").on(table.userId),
  ],
);

export const session = sqliteTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    token: text("token").notNull().unique(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .$onUpdate(() => /* @__PURE__ */ new Date())
      .notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    impersonatedBy: text("impersonated_by"),
  },
  (table) => [index("session_userId_idx").on(table.userId)],
);

// Registrations belong to a login as well as a user: revoking the login also
// revokes delivery, even if the device cannot unregister before signing out.
export const pushDevices = sqliteTable(
  "push_devices",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    sessionId: text("session_id")
      .notNull()
      .references(() => session.id, { onDelete: "cascade" }),
    token: text("token").notNull().unique(),
    chats: integer("chats", { mode: "boolean" }).notNull().default(false),
    agents: integer("agents", { mode: "boolean" }).notNull().default(false),
    previews: integer("previews", { mode: "boolean" }).notNull().default(false),
    signIns: integer("sign_ins", { mode: "boolean" }).notNull().default(false),
  },
  (table) => [index("push_devices_user_idx").on(table.userId)],
);

// A two-factor sign-in waiting for the user to approve it on a signed-in
// device. `challenge` is a hash of the pending sign-in's cookie, and `code` is
// the Better Auth one-time code released to that sign-in once it's approved.
export const signInApprovals = sqliteTable(
  "sign_in_approvals",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    challenge: text("challenge").notNull().unique(),
    code: text("code"),
    number: integer("number").notNull(),
    choices: text("choices", { mode: "json" }).$type<number[]>().notNull(),
    device: text("device").notNull(),
    ipAddress: text("ip_address"),
    status: text("status", {
      enum: ["pending", "approved", "denied", "mismatch"],
    })
      .notNull()
      .default("pending"),
    decidedBySessionId: text("decided_by_session_id").references(
      () => session.id,
      { onDelete: "set null" },
    ),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [index("sign_in_approvals_user_idx").on(table.userId)],
);

export const account = sqliteTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: integer("access_token_expires_at", {
      mode: "timestamp_ms",
    }),
    refreshTokenExpiresAt: integer("refresh_token_expires_at", {
      mode: "timestamp_ms",
    }),
    scope: text("scope"),
    password: text("password"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .$onUpdate(() => /* @__PURE__ */ new Date())
      .notNull(),
  },
  (table) => [index("account_userId_idx").on(table.userId)],
);

export const verification = sqliteTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .$onUpdate(() => /* @__PURE__ */ new Date())
      .notNull(),
  },
  (table) => [index("verification_identifier_idx").on(table.identifier)],
);

export const projects = sqliteTable(
  "projects",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    instructions: text("instructions"),
    defaultModelConfigId: text("default_model_config_id").references(
      () => modelConfigs.id,
      { onDelete: "set null" },
    ),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .$onUpdate(() => /* @__PURE__ */ new Date())
      .notNull(),
  },
  (table) => [
    index("projects_userId_updatedAt_idx").on(table.userId, table.updatedAt),
  ],
);

export const userPersonalization = sqliteTable("user_personalization", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  enabled: integer("enabled", { mode: "boolean" }).default(true).notNull(),
  preferredName: text("preferred_name"),
  occupation: text("occupation"),
  about: text("about"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
    .notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
    .$onUpdate(() => /* @__PURE__ */ new Date())
    .notNull(),
});

export const memories = sqliteTable(
  "memories",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    value: text("value").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .$onUpdate(() => /* @__PURE__ */ new Date())
      .notNull(),
  },
  (table) => [
    uniqueIndex("memories_userId_key_idx").on(table.userId, table.key),
  ],
);

export const hostConnectors = sqliteTable(
  "host_connectors",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .references(() => user.id, { onDelete: "cascade" }),
    managed: integer("managed", { mode: "boolean" })
      .default(false)
      .notNull(),
    name: text("name").notNull(),
    tokenHash: text("token_hash").notNull(),
    version: text("version"),
    /**
     * With `viaSshAlias`: the connector that installed this one over SSH and
     * carries its traffic to the server. Null for one that dials on its own.
     */
    viaConnectorId: text("via_connector_id").references(
      (): AnySQLiteColumn => hostConnectors.id,
      { onDelete: "set null" },
    ),
    viaSshAlias: text("via_ssh_alias"),
    lastSeenAt: integer("last_seen_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .$onUpdate(() => /* @__PURE__ */ new Date())
      .notNull(),
  },
  // One per machine: an administrator may own several.
  (table) => [index("host_connectors_userId_idx").on(table.userId)],
);

export const hostConnectorPairings = sqliteTable(
  "host_connector_pairings",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    secretHash: text("secret_hash").notNull(),
    /** Pairs this connector again in place of adding one. */
    connectorId: text("connector_id").references(() => hostConnectors.id, {
      onDelete: "cascade",
    }),
    /**
     * With `adoptSshAlias`, the SSH machine of that connector which the
     * connector that pairs takes over as its own.
     */
    adoptConnectorId: text("adopt_connector_id").references(
      () => hostConnectors.id,
      { onDelete: "cascade" },
    ),
    adoptSshAlias: text("adopt_ssh_alias"),
    /** The connector that pairs reaches the server through the adopted one. */
    linked: integer("linked", { mode: "boolean" }).default(false).notNull(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
  },
  (table) => [index("host_connector_pairings_userId_idx").on(table.userId)],
);

export const agentHosts = sqliteTable(
  "agent_hosts",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    connectorId: text("connector_id")
      .notNull()
      .references(() => hostConnectors.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    transport: text("transport", { enum: ["local", "ssh"] }).notNull(),
    sshAlias: text("ssh_alias"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .$onUpdate(() => /* @__PURE__ */ new Date())
      .notNull(),
  },
  (table) => [
    index("agent_hosts_userId_updatedAt_idx").on(
      table.userId,
      table.updatedAt,
    ),
    index("agent_hosts_connectorId_idx").on(table.connectorId),
  ],
);

export const agentConnections = sqliteTable(
  "agent_connections",
  {
    id: text("id").primaryKey(),
    hostId: text("host_id")
      .notNull()
      .references(() => agentHosts.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    executable: text("executable").notNull(),
    shellMode: text("shell_mode", {
      enum: ["interactive", "login"],
    })
      .default("login")
      .notNull(),
    detectedVersion: text("detected_version"),
    lastValidatedAt: integer("last_validated_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .$onUpdate(() => /* @__PURE__ */ new Date())
      .notNull(),
  },
  (table) => [
    uniqueIndex("agent_connections_hostId_provider_idx").on(
      table.hostId,
      table.provider,
    ),
  ],
);

export const agentWorkspaces = sqliteTable(
  "agent_workspaces",
  {
    id: text("id").primaryKey(),
    connectionId: text("connection_id")
      .notNull()
      .references(() => agentConnections.id, { onDelete: "cascade" }),
    path: text("path").notNull(),
    name: text("name").notNull(),
    /** Path of the workspace this Git worktree was created from, on the same host. */
    worktreeParentPath: text("worktree_parent_path"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .$onUpdate(() => /* @__PURE__ */ new Date())
      .notNull(),
  },
  (table) => [
    uniqueIndex("agent_workspaces_connectionId_path_idx").on(
      table.connectionId,
      table.path,
    ),
  ],
);

export const agentSessions = sqliteTable(
  "agent_sessions",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => agentWorkspaces.id, { onDelete: "cascade" }),
    providerSessionId: text("provider_session_id").notNull(),
    providerSessionPath: text("provider_session_path").notNull(),
    model: text("model"),
    thinkingOptionId: text("thinking_option_id"),
    modeId: text("mode_id"),
    name: text("name"),
    firstMessage: text("first_message"),
    messageCount: integer("message_count").default(0).notNull(),
    providerCreatedAt: integer("provider_created_at", {
      mode: "timestamp_ms",
    }),
    providerModifiedAt: integer("provider_modified_at", {
      mode: "timestamp_ms",
    }),
    /** How the latest turn reported by a connector ended. */
    lastTurn: text("last_turn", { mode: "json" }).$type<AgentTurnSummary>(),
    /** End of the latest turn the owner has seen, on the connector's clock. */
    readTurnEndedAt: integer("read_turn_ended_at"),
    /** Position among the owner's pinned sessions, lowest first; null when unpinned. */
    pinOrder: integer("pin_order"),
    lastSyncedAt: integer("last_synced_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .$onUpdate(() => /* @__PURE__ */ new Date())
      .notNull(),
  },
  (table) => [
    uniqueIndex("agent_sessions_workspaceId_providerSessionPath_idx").on(
      table.workspaceId,
      table.providerSessionPath,
    ),
    index("agent_sessions_workspaceId_providerModifiedAt_idx").on(
      table.workspaceId,
      table.providerModifiedAt,
    ),
  ],
);

export const chats = sqliteTable(
  "chats",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    projectId: text("project_id").references(() => projects.id, {
      onDelete: "set null",
    }),
    title: text("title"),
    pinned: integer("pinned", { mode: "boolean" }).default(false).notNull(),
    modelConfigId: text("model_config_id").references(() => modelConfigs.id, {
      onDelete: "set null",
    }),
    // The name of the scheduled task whose run started this chat. Kept as
    // text so the chat still says where it came from once the task, or the
    // record of that run, is gone.
    // How this chat picks its model. `manual` runs on `modelConfigId`; `auto`
    // lets the server classify each turn and resolve it to a tier model.
    // Every chat starts manual, which is exactly the old behavior.
    modelSelectionMode: text("model_selection_mode", {
      enum: MODEL_SELECTION_MODES,
    })
      .default("manual")
      .notNull(),
    scheduledTaskName: text("scheduled_task_name"),
    // The MCP servers the user chose for this chat. Null until they choose,
    // and the chat then follows the servers they have on in their settings.
    mcpServerIds: text("mcp_server_ids", { mode: "json" }).$type<string[]>(),
    kind: text("kind", { enum: CHAT_KINDS })
      .$type<ChatKind>()
      .default("text")
      .notNull(),
    activeStreamId: text("active_stream_id"),
    // When the latest reply ended, and when the owner last had the chat in
    // front of them. A reply newer than the last look is unread. Kept apart
    // from `updatedAt`, which renames and moves also change.
    lastReplyAt: integer("last_reply_at", { mode: "timestamp_ms" }),
    lastSeenAt: integer("last_seen_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .$onUpdate(() => /* @__PURE__ */ new Date())
      .notNull(),
  },
  (table) => [
    index("chats_userId_updatedAt_idx").on(table.userId, table.updatedAt),
    index("chats_userId_pinned_updatedAt_idx").on(
      table.userId,
      table.pinned,
      table.updatedAt,
    ),
    index("chats_userId_projectId_updatedAt_idx").on(
      table.userId,
      table.projectId,
      table.updatedAt,
    ),
  ],
);

/**
 * Durable identity and lifecycle for a model generation. Stream chunks remain
 * ephemeral (Redis when configured); SQLite is the authority for whether a
 * user intent is already running or has reached a terminal state.
 */
export const chatGenerations = sqliteTable(
  "chat_generations",
  {
    id: text("id").primaryKey(),
    chatId: text("chat_id")
      .notNull()
      .references(() => chats.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    clientRequestId: text("client_request_id").notNull(),
    requestFingerprint: text("request_fingerprint").notNull(),
    status: text("status", { enum: CHAT_GENERATION_STATUSES })
      .$type<ChatGenerationStatus>()
      .default("running")
      .notNull(),
    error: text("error"),
    responseMessageId: text("response_message_id"),
    startedAt: integer("started_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
    completedAt: integer("completed_at", { mode: "timestamp_ms" }),
  },
  (table) => [
    uniqueIndex("chat_generations_userId_clientRequestId_idx").on(
      table.userId,
      table.clientRequestId,
    ),
    index("chat_generations_chatId_startedAt_idx").on(
      table.chatId,
      table.startedAt,
    ),
  ],
);

export const messages = sqliteTable(
  "messages",
  {
    id: text("id").primaryKey(),
    chatId: text("chat_id")
      .notNull()
      .references(() => chats.id, { onDelete: "cascade" }),
    role: text("role", { enum: ["user", "assistant", "system"] }).notNull(),
    parts: text("parts", { mode: "json" })
      .$type<UIMessagePart<UIDataTypes, UITools>[]>()
      .notNull(),
    metadata: text("metadata", { mode: "json" }).$type<
      Record<string, unknown>
    >(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
  },
  (table) => [
    index("messages_chatId_createdAt_idx").on(table.chatId, table.createdAt),
  ],
);

export const generationUsage = sqliteTable(
  "generation_usage",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    chatId: text("chat_id").references(() => chats.id, {
      onDelete: "set null",
    }),
    messageId: text("message_id").references(() => messages.id, {
      onDelete: "set null",
    }),
    context: text("context", {
      enum: ["chat", "title", "image", "routing"],
    })
      .default("chat")
      .notNull(),
    occurredAt: integer("occurred_at", { mode: "timestamp_ms" }).notNull(),
    providerId: text("provider_id").notNull(),
    model: text("model").notNull(),
    inputTokens: integer("input_tokens"),
    uncachedInputTokens: integer("uncached_input_tokens"),
    outputTokens: integer("output_tokens"),
    cacheReadTokens: integer("cache_read_tokens"),
    cacheWriteTokens: integer("cache_write_tokens"),
    totalTokens: integer("total_tokens"),
    costSource: text("cost_source", {
      enum: ["models.dev", "model_config", "provider"],
    }),
    inputCostNanoUsd: integer("input_cost_nano_usd"),
    outputCostNanoUsd: integer("output_cost_nano_usd"),
    cacheReadCostNanoUsd: integer("cache_read_cost_nano_usd"),
    cacheWriteCostNanoUsd: integer("cache_write_cost_nano_usd"),
    totalCostNanoUsd: integer("total_cost_nano_usd"),
    finishReason: text("finish_reason"),
  },
  (table) => [
    index("generation_usage_userId_occurredAt_idx").on(
      table.userId,
      table.occurredAt,
    ),
    index("generation_usage_userId_providerId_model_occurredAt_idx").on(
      table.userId,
      table.providerId,
      table.model,
      table.occurredAt,
    ),
    index("generation_usage_context_occurredAt_idx").on(
      table.context,
      table.occurredAt,
    ),
    index("generation_usage_chatId_idx").on(table.chatId),
    index("generation_usage_messageId_idx").on(table.messageId),
  ],
);

export const userRelations = relations(user, ({ one, many }) => ({
  sessions: many(session),
  accounts: many(account),
  chats: many(chats),
  projects: many(projects),
  hostConnectors: many(hostConnectors),
  hostConnectorPairings: many(hostConnectorPairings),
  agentHosts: many(agentHosts),
  generationUsage: many(generationUsage),
  memories: many(memories),
  personalization: one(userPersonalization),
}));

export const userPersonalizationRelations = relations(
  userPersonalization,
  ({ one }) => ({
    user: one(user, {
      fields: [userPersonalization.userId],
      references: [user.id],
    }),
  }),
);

export const memoriesRelations = relations(memories, ({ one }) => ({
  user: one(user, {
    fields: [memories.userId],
    references: [user.id],
  }),
}));

export const sessionRelations = relations(session, ({ one }) => ({
  user: one(user, {
    fields: [session.userId],
    references: [user.id],
  }),
}));

export const accountRelations = relations(account, ({ one }) => ({
  user: one(user, {
    fields: [account.userId],
    references: [user.id],
  }),
}));

export const chatsRelations = relations(chats, ({ one, many }) => ({
  user: one(user, {
    fields: [chats.userId],
    references: [user.id],
  }),
  project: one(projects, {
    fields: [chats.projectId],
    references: [projects.id],
  }),
  messages: many(messages),
  generations: many(chatGenerations),
  generationUsage: many(generationUsage),
}));

export const chatGenerationsRelations = relations(
  chatGenerations,
  ({ one }) => ({
    chat: one(chats, {
      fields: [chatGenerations.chatId],
      references: [chats.id],
    }),
    user: one(user, {
      fields: [chatGenerations.userId],
      references: [user.id],
    }),
  }),
);

export const projectsRelations = relations(projects, ({ one, many }) => ({
  user: one(user, {
    fields: [projects.userId],
    references: [user.id],
  }),
  chats: many(chats),
}));

export const hostConnectorsRelations = relations(
  hostConnectors,
  ({ one, many }) => ({
    user: one(user, {
      fields: [hostConnectors.userId],
      references: [user.id],
    }),
    hosts: many(agentHosts),
  }),
);

export const hostConnectorPairingsRelations = relations(
  hostConnectorPairings,
  ({ one }) => ({
    user: one(user, {
      fields: [hostConnectorPairings.userId],
      references: [user.id],
    }),
  }),
);

export const agentHostsRelations = relations(agentHosts, ({ one, many }) => ({
  user: one(user, {
    fields: [agentHosts.userId],
    references: [user.id],
  }),
  connector: one(hostConnectors, {
    fields: [agentHosts.connectorId],
    references: [hostConnectors.id],
  }),
  connections: many(agentConnections),
}));

export const agentConnectionsRelations = relations(
  agentConnections,
  ({ one, many }) => ({
    host: one(agentHosts, {
      fields: [agentConnections.hostId],
      references: [agentHosts.id],
    }),
    workspaces: many(agentWorkspaces),
  }),
);

export const agentWorkspacesRelations = relations(
  agentWorkspaces,
  ({ one, many }) => ({
    connection: one(agentConnections, {
      fields: [agentWorkspaces.connectionId],
      references: [agentConnections.id],
    }),
    sessions: many(agentSessions),
  }),
);

export const agentSessionsRelations = relations(agentSessions, ({ one }) => ({
  workspace: one(agentWorkspaces, {
    fields: [agentSessions.workspaceId],
    references: [agentWorkspaces.id],
  }),
}));

export const messagesRelations = relations(messages, ({ one, many }) => ({
  chat: one(chats, {
    fields: [messages.chatId],
    references: [chats.id],
  }),
  generationUsage: many(generationUsage),
}));

export const generationUsageRelations = relations(
  generationUsage,
  ({ one }) => ({
    user: one(user, {
      fields: [generationUsage.userId],
      references: [user.id],
    }),
    chat: one(chats, {
      fields: [generationUsage.chatId],
      references: [chats.id],
    }),
    message: one(messages, {
      fields: [generationUsage.messageId],
      references: [messages.id],
    }),
  }),
);

export type GenerationUsageRow = typeof generationUsage.$inferSelect;
export type NewGenerationUsageRow = typeof generationUsage.$inferInsert;

export const uploads = sqliteTable(
  "uploads",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    filename: text("filename").notNull(),
    mediaType: text("media_type").notNull(),
    category: text("category", {
      enum: ["image", "document", "text", "spreadsheet"],
    }).notNull(),
    size: integer("size").notNull(),
    pageCount: integer("page_count"),
    extractedText: text("extracted_text"),
    truncated: integer("truncated", { mode: "boolean" })
      .default(false)
      .notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
  },
  (table) => [index("uploads_userId_idx").on(table.userId)],
);

export const uploadsRelations = relations(uploads, ({ one }) => ({
  user: one(user, {
    fields: [uploads.userId],
    references: [user.id],
  }),
}));

/**
 * Reference files every chat in a project can read. Each row links an
 * existing upload; the bytes and extracted text stay in `uploads`. Removing a
 * row never touches messages that attached the same upload.
 */
export const projectFiles = sqliteTable(
  "project_files",
  {
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    uploadId: text("upload_id")
      .notNull()
      .references(() => uploads.id, { onDelete: "cascade" }),
    /** The chat whose output was saved into the project, when there was one. */
    sourceChatId: text("source_chat_id").references(() => chats.id, {
      onDelete: "set null",
    }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.uploadId] }),
    index("project_files_upload_idx").on(table.uploadId),
  ],
);

export const projectFilesRelations = relations(projectFiles, ({ one }) => ({
  project: one(projects, {
    fields: [projectFiles.projectId],
    references: [projects.id],
  }),
  upload: one(uploads, {
    fields: [projectFiles.uploadId],
    references: [uploads.id],
  }),
}));

export const userModelPreferences = sqliteTable("user_model_preferences", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  defaultModelId: text("default_model_id").references(() => modelConfigs.id, {
    onDelete: "set null",
  }),
  // Auto routing: the decision model, the tier-to-model map, and the tool
  // sub-model. Settings are per user and never a per-message choice.
  routing: text("routing", { mode: "json" }).$type<RoutingSettings>(),
});

export const modelConfigs = sqliteTable(
  "model_configs",
  {
    id: text("id").primaryKey(),
    label: text("label").notNull(),
    modelType: text("model_type", { enum: ["chat", "image"] }).default("chat").notNull(),
    providerId: text("provider_id", { enum: PROVIDER_IDS })
      .default("custom")
      .notNull(),
    apiFormat: text("api_format", { enum: API_FORMAT_IDS })
      .default("openai-chat")
      .notNull(),
    baseUrl: text("base_url").notNull(),
    apiKey: text("api_key"),
    /** Extra request headers for this connection; values may hold `{{CHAT_ID}}`. */
    headers: text("headers", { mode: "json" }).$type<Record<string, string>>(),
    model: text("model").notNull(),
    pricing: text("pricing", { mode: "json" }).$type<ModelPricing>(),
    contextWindow: integer("context_window"),
    discoveredContextWindow: integer("discovered_context_window"),
    discoveredCapabilities: text("discovered_capabilities", {
      mode: "json",
    }).$type<ModelCapabilities>(),
    reasoningOverride: text("reasoning_override", {
      mode: "json",
    }).$type<ReasoningOverride>(),
    systemPrompt: text("system_prompt"),
    providerOptions: text("provider_options", { mode: "json" }).$type<
      Record<string, unknown>
    >(),
    toolCallingEnabled: integer("tool_calling_enabled", { mode: "boolean" })
      .default(true)
      .notNull(),
    enabled: integer("enabled", { mode: "boolean" }).default(true).notNull(),
    taskModel: integer("task_model", { mode: "boolean" })
      .default(false)
      .notNull(),
    /**
     * `shared`: every user calls this model with its own base URL and key.
     * `user`: each user calls it with their own credential from
     * `model_config_user_credentials`; users without one cannot see or use it.
     */
    credentialScope: text("credential_scope", { enum: MODEL_CREDENTIAL_SCOPES })
      .default("shared")
      .notNull(),
    /**
     * The synthetic Auto row. It is listed like any model config so Auto can
     * be chosen and set as a default; it is never called directly, never a
     * routing target, and never used by background tasks.
     */
    isRouter: integer("is_router", { mode: "boolean" }).default(false).notNull(),
    sortOrder: integer("sort_order").default(0).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    uniqueIndex("model_configs_activeImage_idx")
      .on(table.enabled)
      .where(sql`${table.modelType} = 'image' AND ${table.enabled} = true`),
    uniqueIndex("model_configs_taskModel_idx")
      .on(table.taskModel)
      .where(sql`${table.taskModel} = true`),
    uniqueIndex("model_configs_router_idx")
      .on(table.isRouter)
      .where(sql`${table.isRouter} = true`),
  ],
);

/** One user's credential for a model whose `credentialScope` is `user`. */
export const modelConfigUserCredentials = sqliteTable(
  "model_config_user_credentials",
  {
    modelConfigId: text("model_config_id")
      .notNull()
      .references(() => modelConfigs.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    apiKey: text("api_key"),
    /** Overrides the model's base URL for this user when set. */
    baseUrl: text("base_url"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.modelConfigId, table.userId] }),
    index("model_config_user_credentials_userId_idx").on(table.userId),
  ],
);

/**
 * The model a role resolves to. Roles are named slots rather than columns:
 * the automated task that titles a chat, and the difficulty tiers a chat can
 * carry. `role` is the primary key, so a role points at one model or none, and
 * it is validated in code rather than by a CHECK constraint — a row written by
 * a newer build is skipped on read instead of breaking an older one.
 *
 * Deleting a model takes its assignments with it; nothing else may dangle.
 */
export const modelRoleAssignments = sqliteTable(
  "model_role_assignments",
  {
    role: text("role").primaryKey(),
    modelConfigId: text("model_config_id")
      .notNull()
      .references(() => modelConfigs.id, { onDelete: "cascade" }),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .$onUpdate(() => /* @__PURE__ */ new Date())
      .notNull(),
  },
  (table) => [index("model_role_assignments_modelConfigId_idx").on(table.modelConfigId)],
);

export const mcpServers = sqliteTable("mcp_servers", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  availability: text("availability", {
    enum: ["everyone", "admins", "disabled"],
  })
    .default("everyone")
    .notNull(),
  config: text("config", { mode: "json" }).$type<McpServerConfig>().notNull(),
  // Tools of the server an administrator switched off, by the names the
  // server gives them. Nobody's chats are given these.
  disabledTools: text("disabled_tools", { mode: "json" }).$type<string[]>(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
    .notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
    .$onUpdate(() => new Date())
    .notNull(),
});

export const userMcpServerPreferences = sqliteTable(
  "user_mcp_server_preferences",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    serverId: text("server_id")
      .notNull()
      .references(() => mcpServers.id, { onDelete: "cascade" }),
    enabled: integer("enabled", { mode: "boolean" })
      .default(true)
      .notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.serverId] }),
    index("user_mcp_server_preferences_serverId_idx").on(table.serverId),
  ],
);

// The operator's own OAuth client for a provider. Every user's grant is issued
// to this client, so replacing it invalidates their refresh tokens.
export const integrationOauthClients = sqliteTable(
  "integration_oauth_clients",
  {
    provider: text("provider", { enum: INTEGRATION_PROVIDERS }).primaryKey(),
    clientId: text("client_id").notNull(),
    clientSecret: text("client_secret").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .$onUpdate(() => new Date())
      .notNull(),
  },
);

/**
 * Drafts a user sent from a chat. The chat's saved tool result still says
 * "draft", so this is what lets its card show that the mail went out.
 */
export const gmailSentDrafts = sqliteTable(
  "gmail_sent_drafts",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    draftId: text("draft_id").notNull(),
    /** The sent message's thread, for a link to it. */
    threadId: text("thread_id"),
    sentAt: integer("sent_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.draftId] })],
);

/**
 * What the user did with an email a model wrote in a chat. The chat's saved
 * tool result never changes, so this is what lets its card show that the
 * email is in Gmail's drafts or went out.
 */
export const gmailEmails = sqliteTable(
  "gmail_emails",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    emailId: text("email_id").notNull(),
    /** The draft in Gmail, once the user saved the email there. */
    draftId: text("draft_id"),
    /** The sent message's thread, for a link to it. */
    threadId: text("thread_id"),
    sentAt: integer("sent_at", { mode: "timestamp_ms" }),
  },
  (table) => [primaryKey({ columns: [table.userId, table.emailId] })],
);

/**
 * One user's sign-in to a provider. It covers the integrations whose scopes it
 * was granted. Tokens never leave the server.
 */
export const integrationAccounts = sqliteTable(
  "integration_accounts",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    provider: text("provider", { enum: INTEGRATION_PROVIDERS }).notNull(),
    accountEmail: text("account_email").notNull(),
    refreshToken: text("refresh_token").notNull(),
    accessToken: text("access_token"),
    accessTokenExpiresAt: integer("access_token_expires_at", {
      mode: "timestamp_ms",
    }),
    status: text("status", { enum: INTEGRATION_CONNECTION_STATUSES })
      .default("connected")
      .notNull(),
    /** What the provider granted, which can be less than was asked for. */
    scopes: text("scopes", { mode: "json" }).$type<string[]>().notNull(),
    // The integrations whose tools are offered in every chat. Any other
    // integration reaches a chat only once the user turns it on there.
    alwaysOn: text("always_on", { mode: "json" })
      .$type<IntegrationId[]>()
      .default(sql`'[]'`)
      .notNull(),
    // The integrations whose tools may send as the user without asking them
    // first. Only Gmail sends; it is off unless the user turns it on.
    sendWithoutAsking: text("send_without_asking", { mode: "json" })
      .$type<IntegrationId[]>()
      .default(sql`'[]'`)
      .notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.provider] })],
);

// A sign-in the user has started but not finished. Starting again replaces it.
export const integrationAuthorizations = sqliteTable(
  "integration_authorizations",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    provider: text("provider", { enum: INTEGRATION_PROVIDERS }).notNull(),
    state: text("state").notNull(),
    codeVerifier: text("code_verifier").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.provider] })],
);

export const serverCapabilities = sqliteTable("server_capabilities", {
  id: text("id", { enum: ["search", "tts", "stt"] }).primaryKey(),
  provider: text("provider").notNull(),
  bundledInstalled: integer("bundled_installed", { mode: "boolean" })
    .default(false)
    .notNull(),
  baseUrl: text("base_url"),
  apiKey: text("api_key"),
  model: text("model"),
  voice: text("voice"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
    .notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
    .$onUpdate(() => new Date())
    .notNull(),
});

// A voice connection leases a chat; messages and generations use the ordinary
// chat tables. No chat FK: starting the microphone must not create an empty chat.
export const voiceSessions = sqliteTable("voice_sessions", {
  chatId: text("chat_id").primaryKey(),
  id: text("id").notNull().unique(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  authSessionId: text("auth_session_id").notNull().references(() => session.id, { onDelete: "cascade" }),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
});

// Frozen UIMessage snapshots: edits and later turns never change a public link.
export const chatShares = sqliteTable("chat_shares", {
  id: text("id").primaryKey(),
  chatId: text("chat_id").notNull().unique().references(() => chats.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  messages: text("messages", { mode: "json" }).$type<UIMessage[]>().notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
}, (table) => [index("chat_shares_user_idx").on(table.userId)]);

// Keeps immutable uploads alive even after editing them out of the source chat.
export const chatShareUploads = sqliteTable("chat_share_uploads", {
  shareId: text("share_id").notNull().references(() => chatShares.id, { onDelete: "cascade" }),
  uploadId: text("upload_id").notNull().references(() => uploads.id, { onDelete: "cascade" }),
}, (table) => [
  primaryKey({ columns: [table.shareId, table.uploadId] }),
  index("chat_share_uploads_upload_idx").on(table.uploadId),
]);

/**
 * A prompt the server runs for its owner on a schedule. `nextRunAt` is the
 * clock: the scheduler runs a task that is on once that time has come, and
 * moves it forward in the same transaction that records the run.
 */
export const scheduledTasks = sqliteTable(
  "scheduled_tasks",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    prompt: text("prompt").notNull(),
    modelConfigId: text("model_config_id").references(() => modelConfigs.id, {
      onDelete: "set null",
    }),
    /** Where each run's chat is filed. */
    projectId: text("project_id").references(() => projects.id, {
      onDelete: "set null",
    }),
    webSearchEnabled: integer("web_search_enabled", { mode: "boolean" })
      .default(true)
      .notNull(),
    schedule: text("schedule", { mode: "json" }).$type<TaskSchedule>().notNull(),
    /** IANA zone of the schedule's wall-clock fields. */
    timeZone: text("time_zone").notNull(),
    enabled: integer("enabled", { mode: "boolean" }).default(true).notNull(),
    /** Set when the server switched the task off, and why. */
    pausedReason: text("paused_reason"),
    /** Null while the task is off, and once a one-time task has run. */
    nextRunAt: integer("next_run_at", { mode: "timestamp_ms" }),
    /** Scheduled runs that failed in a row. */
    failureCount: integer("failure_count").default(0).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
    /** The owner's last edit; the scheduler's own writes leave it alone. */
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
  },
  (table) => [
    index("scheduled_tasks_user_idx").on(table.userId, table.createdAt),
    index("scheduled_tasks_due_idx").on(table.enabled, table.nextRunAt),
  ],
);

/**
 * One time a task ran, or was passed over. A scheduled time is recorded once
 * per task, so a second claim of the same time cannot start a second run.
 */
export const scheduledTaskRuns = sqliteTable(
  "scheduled_task_runs",
  {
    id: text("id").primaryKey(),
    taskId: text("task_id")
      .notNull()
      .references(() => scheduledTasks.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** The chat the run wrote. Deleting the chat keeps the run. */
    chatId: text("chat_id").references(() => chats.id, {
      onDelete: "set null",
    }),
    trigger: text("trigger", { enum: SCHEDULED_TASK_RUN_TRIGGERS })
      .$type<ScheduledTaskRunTrigger>()
      .notNull(),
    status: text("status", { enum: SCHEDULED_TASK_RUN_STATUSES })
      .$type<ScheduledTaskRunStatus>()
      .notNull(),
    error: text("error"),
    /** The time the schedule asked for, or when Run now was pressed. */
    scheduledFor: integer("scheduled_for", { mode: "timestamp_ms" }).notNull(),
    startedAt: integer("started_at", { mode: "timestamp_ms" }).notNull(),
    finishedAt: integer("finished_at", { mode: "timestamp_ms" }),
    /** When the owner opened the run's chat. */
    seenAt: integer("seen_at", { mode: "timestamp_ms" }),
  },
  (table) => [
    uniqueIndex("scheduled_task_runs_occurrence_idx").on(
      table.taskId,
      table.trigger,
      table.scheduledFor,
    ),
    index("scheduled_task_runs_task_idx").on(table.taskId, table.startedAt),
    index("scheduled_task_runs_unseen_idx").on(table.userId, table.seenAt),
    index("scheduled_task_runs_chat_idx").on(table.chatId),
    index("scheduled_task_runs_status_idx").on(table.status),
  ],
);
