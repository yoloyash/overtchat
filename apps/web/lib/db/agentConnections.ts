import "server-only";
import {
  and,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  ne,
  notInArray,
  sql,
} from "drizzle-orm";
import { db } from "@/lib/db/client";
import {
  agentConnections,
  agentHosts,
  agentSessions,
  agentWorkspaces,
  user,
} from "@/lib/db/schema";
import type {
  AgentConnectionListItem,
  AgentDiscoveryTarget,
  AgentProviderSessionMetadata,
  AgentProviderId,
  AgentSessionLaunchConfig,
  AgentSessionListItem,
  AgentTransportId,
  AgentTurnSummary,
} from "@overtchat/agent-bridge";
import type { ConnectorShellMode } from "@overtchat/agent-bridge";
import { agentPromptWithoutHistory } from "@overtchat/agent-bridge";
import {
  arrangePinnedAgentSessions,
  type AgentSessionPinChange,
} from "@overtchat/shared/agent-attention";
import { resolveInitialAgentSessionTitle } from "@/lib/agents/sessionTitle";

export type AgentHostRow = typeof agentHosts.$inferSelect;
export type AgentConnectionRow = typeof agentConnections.$inferSelect;
export type AgentWorkspaceRow = typeof agentWorkspaces.$inferSelect;
export type AgentSessionRow = typeof agentSessions.$inferSelect;

export type OwnedAgentConnection = {
  host: AgentHostRow;
  connection: AgentConnectionRow;
};

export type OwnedAgentWorkspace = OwnedAgentConnection & {
  workspace: AgentWorkspaceRow;
};

export type OwnedAgentSession = OwnedAgentWorkspace & {
  agentSession: AgentSessionRow;
};

export type NewAgentConnection = {
  userId: string;
  host: {
    name: string;
    transport: AgentTransportId;
    connectorId: string;
    sshAlias?: string | null;
  };
  connection: {
    provider: AgentProviderId;
    executable: string;
    shellMode: ConnectorShellMode;
    detectedVersion: string;
  };
};

export type AgentWorkspaceInstallation = NewAgentConnection & {
  workspace: {
    path: string;
    name: string;
    /** Defaults to that of the folder's workspaces for other agents on the host. */
    worktreeParentPath?: string | null;
  };
  sessions: ProviderSessionMetadata[];
  ids?: {
    hostId: string;
    connectionId: string;
    workspaceId: string;
    sessionIds?: Record<string, string>;
  };
};

export type ProviderSessionMetadata = AgentProviderSessionMetadata;

/** Stored session fields; callers overlay live connector state. */
export function toSessionListItem(row: AgentSessionRow): AgentSessionListItem {
  return {
    id: row.id,
    providerSessionId: row.providerSessionId,
    name: row.name,
    // A session opened with attached history lists what was typed after it.
    firstMessage:
      row.firstMessage === null
        ? null
        : agentPromptWithoutHistory(row.firstMessage),
    messageCount: row.messageCount,
    createdAt: row.providerCreatedAt?.getTime() ?? null,
    modifiedAt: row.providerModifiedAt?.getTime() ?? null,
    runtimeStatus: "idle",
    turnStartedAt: null,
    attention: null,
    lastTurn: row.lastTurn ?? null,
    readTurnEndedAt: row.readTurnEndedAt,
    pinOrder: row.pinOrder,
    archivedAt: row.archivedAt?.getTime() ?? null,
  };
}

export async function listAgentConnections(
  userId: string,
  includeArchived = false,
): Promise<AgentConnectionListItem[]> {
  const connectionRows = await db
    .select({ host: agentHosts, connection: agentConnections })
    .from(agentConnections)
    .innerJoin(agentHosts, eq(agentConnections.hostId, agentHosts.id))
    .where(eq(agentHosts.userId, userId))
    .orderBy(desc(agentHosts.updatedAt));

  if (connectionRows.length === 0) return [];

  const connectionIds = connectionRows.map(({ connection }) => connection.id);
  const workspaceRows = await db
    .select()
    .from(agentWorkspaces)
    .where(inArray(agentWorkspaces.connectionId, connectionIds))
    .orderBy(agentWorkspaces.name);
  const workspaceIds = workspaceRows.map((workspace) => workspace.id);
  const sessionRows =
    workspaceIds.length === 0
      ? []
      : await db
          .select()
          .from(agentSessions)
          .where(and(
            inArray(agentSessions.workspaceId, workspaceIds),
            includeArchived ? undefined : isNull(agentSessions.archivedAt),
          ))
          .orderBy(desc(agentSessions.providerModifiedAt));

  const sessionsByWorkspace = new Map<string, AgentSessionListItem[]>();
  for (const row of sessionRows) {
    const sessions = sessionsByWorkspace.get(row.workspaceId) ?? [];
    sessions.push(toSessionListItem(row));
    sessionsByWorkspace.set(row.workspaceId, sessions);
  }

  const workspacesByConnection = new Map<
    string,
    AgentConnectionListItem["workspaces"]
  >();
  for (const row of workspaceRows) {
    const workspaces = workspacesByConnection.get(row.connectionId) ?? [];
    workspaces.push({
      id: row.id,
      path: row.path,
      name: row.name,
      worktreeParentPath: row.worktreeParentPath,
      sessions: sessionsByWorkspace.get(row.id) ?? [],
    });
    workspacesByConnection.set(row.connectionId, workspaces);
  }

  return connectionRows.map(({ host, connection }) => ({
    id: connection.id,
    provider: connection.provider as AgentProviderId,
    executable: connection.executable,
    detectedVersion: connection.detectedVersion,
    lastValidatedAt: connection.lastValidatedAt?.getTime() ?? null,
    host: {
      id: host.id,
      connectorId: host.connectorId,
      name: host.name,
      transport: host.transport,
      sshAlias: host.sshAlias,
    },
    workspaces: workspacesByConnection.get(connection.id) ?? [],
  }));
}

export async function listActiveAgentSessionIds(
  connectorId: string,
): Promise<string[]> {
  const rows = await db
    .select({ id: agentSessions.id })
    .from(agentSessions)
    .innerJoin(
      agentWorkspaces,
      eq(agentSessions.workspaceId, agentWorkspaces.id),
    )
    .innerJoin(
      agentConnections,
      eq(agentWorkspaces.connectionId, agentConnections.id),
    )
    .innerJoin(agentHosts, eq(agentConnections.hostId, agentHosts.id))
    .innerJoin(user, eq(agentHosts.userId, user.id))
    .where(
      and(
        eq(agentHosts.connectorId, connectorId),
        eq(user.role, "admin"),
        eq(user.banned, false),
      ),
    );
  return rows.map((row) => row.id);
}

export async function getOwnedAgentConnection(
  id: string,
  userId: string,
): Promise<OwnedAgentConnection | null> {
  const [row] = await db
    .select({ host: agentHosts, connection: agentConnections })
    .from(agentConnections)
    .innerJoin(agentHosts, eq(agentConnections.hostId, agentHosts.id))
    .where(and(eq(agentConnections.id, id), eq(agentHosts.userId, userId)))
    .limit(1);
  return row ?? null;
}

export async function getOwnedAgentWorkspace(
  id: string,
  userId: string,
): Promise<OwnedAgentWorkspace | null> {
  const [row] = await db
    .select({
      host: agentHosts,
      connection: agentConnections,
      workspace: agentWorkspaces,
    })
    .from(agentWorkspaces)
    .innerJoin(
      agentConnections,
      eq(agentWorkspaces.connectionId, agentConnections.id),
    )
    .innerJoin(agentHosts, eq(agentConnections.hostId, agentHosts.id))
    .where(and(eq(agentWorkspaces.id, id), eq(agentHosts.userId, userId)))
    .limit(1);
  return row ?? null;
}

export async function findOwnedAgentWorkspaceForTargetProvider(input: {
  userId: string;
  target: AgentDiscoveryTarget;
  provider: AgentProviderId;
  path: string;
}): Promise<OwnedAgentWorkspace | null> {
  const [row] = await db
    .select({
      host: agentHosts,
      connection: agentConnections,
      workspace: agentWorkspaces,
    })
    .from(agentWorkspaces)
    .innerJoin(
      agentConnections,
      eq(agentWorkspaces.connectionId, agentConnections.id),
    )
    .innerJoin(agentHosts, eq(agentConnections.hostId, agentHosts.id))
    .where(
      and(
        eq(agentHosts.userId, input.userId),
        eq(agentHosts.connectorId, input.target.connectorId),
        eq(agentHosts.transport, input.target.transport),
        input.target.transport === "local"
          ? isNull(agentHosts.sshAlias)
          : eq(agentHosts.sshAlias, input.target.sshAlias),
        eq(agentConnections.provider, input.provider),
        eq(agentWorkspaces.path, input.path),
      ),
    )
    .limit(1);
  return row ?? null;
}

/** Every agent's workspace for the same folder on the same host as `workspace`. */
export async function listOwnedAgentWorkspaceFolderRows(
  owned: OwnedAgentWorkspace,
  userId: string,
): Promise<OwnedAgentWorkspace[]> {
  return db
    .select({
      host: agentHosts,
      connection: agentConnections,
      workspace: agentWorkspaces,
    })
    .from(agentWorkspaces)
    .innerJoin(
      agentConnections,
      eq(agentWorkspaces.connectionId, agentConnections.id),
    )
    .innerJoin(agentHosts, eq(agentConnections.hostId, agentHosts.id))
    .where(
      and(
        eq(agentHosts.userId, userId),
        eq(agentHosts.connectorId, owned.host.connectorId),
        eq(agentHosts.transport, owned.host.transport),
        owned.host.sshAlias === null
          ? isNull(agentHosts.sshAlias)
          : eq(agentHosts.sshAlias, owned.host.sshAlias),
        eq(agentWorkspaces.path, owned.workspace.path),
      ),
    );
}

export async function findOwnedAgentConnectionForTargetProvider(input: {
  userId: string;
  target: AgentDiscoveryTarget;
  provider: AgentProviderId;
}): Promise<OwnedAgentConnection | null> {
  const [row] = await db
    .select({ host: agentHosts, connection: agentConnections })
    .from(agentConnections)
    .innerJoin(agentHosts, eq(agentConnections.hostId, agentHosts.id))
    .where(
      and(
        eq(agentHosts.userId, input.userId),
        eq(agentHosts.connectorId, input.target.connectorId),
        eq(agentHosts.transport, input.target.transport),
        input.target.transport === "local"
          ? isNull(agentHosts.sshAlias)
          : eq(agentHosts.sshAlias, input.target.sshAlias),
        eq(agentConnections.provider, input.provider),
      ),
    )
    .limit(1);
  return row ?? null;
}

export async function getOwnedAgentSession(
  id: string,
  userId: string,
): Promise<OwnedAgentSession | null> {
  const [row] = await db
    .select({
      host: agentHosts,
      connection: agentConnections,
      workspace: agentWorkspaces,
      agentSession: agentSessions,
    })
    .from(agentSessions)
    .innerJoin(
      agentWorkspaces,
      eq(agentSessions.workspaceId, agentWorkspaces.id),
    )
    .innerJoin(
      agentConnections,
      eq(agentWorkspaces.connectionId, agentConnections.id),
    )
    .innerJoin(agentHosts, eq(agentConnections.hostId, agentHosts.id))
    .where(and(eq(agentSessions.id, id), eq(agentHosts.userId, userId)))
    .limit(1);
  return row ?? null;
}

export function createAgentConnection(
  input: NewAgentConnection,
): OwnedAgentConnection {
  return db.transaction((tx) => {
    return upsertAgentConnectionRecord(tx, input);
  });
}

type AgentDbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

function agentHostTargetCondition(input: NewAgentConnection) {
  return and(
    eq(agentHosts.userId, input.userId),
    eq(agentHosts.connectorId, input.host.connectorId),
    eq(agentHosts.transport, input.host.transport),
    input.host.transport === "local"
      ? isNull(agentHosts.sshAlias)
      : eq(agentHosts.sshAlias, input.host.sshAlias ?? ""),
  );
}

function upsertAgentConnectionRecord(
  tx: AgentDbTransaction,
  input: NewAgentConnection,
  ids?: { hostId: string; connectionId: string },
): OwnedAgentConnection {
  const existing = tx
    .select({ host: agentHosts, connection: agentConnections })
    .from(agentConnections)
    .innerJoin(agentHosts, eq(agentConnections.hostId, agentHosts.id))
    .where(
      and(
        agentHostTargetCondition(input),
        eq(agentConnections.provider, input.connection.provider),
      ),
    )
    .limit(1)
    .get();
  if (existing) {
    const host =
      existing.host.name === input.host.name
        ? existing.host
        : tx
            .update(agentHosts)
            .set({ name: input.host.name, updatedAt: new Date() })
            .where(eq(agentHosts.id, existing.host.id))
            .returning()
            .get();
    const connection = tx
      .update(agentConnections)
      .set({
        executable: input.connection.executable,
        shellMode: input.connection.shellMode,
        detectedVersion: input.connection.detectedVersion,
        lastValidatedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(agentConnections.id, existing.connection.id))
      .returning()
      .get();
    if (!host || !connection) {
      throw new Error("Failed to update the agent connection backing record.");
    }
    return { host, connection };
  }

  const host = tx
    .insert(agentHosts)
    .values({
      id: ids?.hostId ?? crypto.randomUUID(),
      userId: input.userId,
      ...input.host,
    })
    .returning()
    .get();
  if (!host) throw new Error("Failed to save the agent host.");
  const connection = tx
    .insert(agentConnections)
    .values({
      id: ids?.connectionId ?? crypto.randomUUID(),
      hostId: host.id,
      provider: input.connection.provider,
      executable: input.connection.executable,
      shellMode: input.connection.shellMode,
      detectedVersion: input.connection.detectedVersion,
      lastValidatedAt: new Date(),
    })
    .returning()
    .get();
  if (!connection) throw new Error("Failed to save the agent connection.");
  return { host, connection };
}

export async function touchAgentConnectionValidation(
  id: string,
  userId: string,
  detectedVersion: string,
  shellMode: ConnectorShellMode,
): Promise<boolean> {
  const owned = await getOwnedAgentConnection(id, userId);
  if (!owned) return false;
  return updateAgentConnectionRuntime({
    id,
    userId,
    executable: owned.connection.executable,
    detectedVersion,
    shellMode,
  });
}

export async function updateAgentConnectionRuntime(input: {
  id: string;
  userId: string;
  executable: string;
  detectedVersion: string;
  shellMode: ConnectorShellMode;
}): Promise<boolean> {
  const owned = await getOwnedAgentConnection(input.id, input.userId);
  if (!owned) return false;
  const updated = await db
    .update(agentConnections)
    .set({
      executable: input.executable,
      detectedVersion: input.detectedVersion,
      shellMode: input.shellMode,
      lastValidatedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(agentConnections.id, input.id))
    .returning({ id: agentConnections.id });
  return updated.length > 0;
}

export async function deleteAgentConnection(
  id: string,
  userId: string,
): Promise<boolean> {
  const owned = await getOwnedAgentConnection(id, userId);
  if (!owned) return false;
  const deleted = await db
    .delete(agentHosts)
    .where(
      and(eq(agentHosts.id, owned.host.id), eq(agentHosts.userId, userId)),
    )
    .returning({ id: agentHosts.id });
  return deleted.length > 0;
}

export async function createAgentWorkspace(
  connectionId: string,
  userId: string,
  input: { path: string; name: string },
  workspaceId = crypto.randomUUID(),
): Promise<AgentWorkspaceRow | null> {
  const owned = await getOwnedAgentConnection(connectionId, userId);
  if (!owned) return null;
  const [row] = await db
    .insert(agentWorkspaces)
    .values({
      id: workspaceId,
      connectionId,
      path: input.path,
      name: input.name,
    })
    .returning();
  return row ?? null;
}

export function saveAgentWorkspaceInstallation(
  input: AgentWorkspaceInstallation,
): OwnedAgentConnection & {
  workspace: AgentWorkspaceRow;
  sessions: AgentSessionRow[];
} {
  return db.transaction((tx) => {
    const owned = upsertAgentConnectionRecord(tx, input, input.ids);
    const existingWorkspace = tx
      .select()
      .from(agentWorkspaces)
      .where(
        and(
          eq(agentWorkspaces.connectionId, owned.connection.id),
          eq(agentWorkspaces.path, input.workspace.path),
        ),
      )
      .limit(1)
      .get();
    const workspace = existingWorkspace
      ? tx
          .update(agentWorkspaces)
          .set({ name: input.workspace.name, updatedAt: new Date() })
          .where(eq(agentWorkspaces.id, existingWorkspace.id))
          .returning()
          .get()
      : tx
          .insert(agentWorkspaces)
          .values({
            id: input.ids?.workspaceId ?? crypto.randomUUID(),
            connectionId: owned.connection.id,
            path: input.workspace.path,
            name: input.workspace.name,
            // A folder is one workspace across agents, so an agent added
            // later inherits the folder's worktree origin.
            worktreeParentPath:
              input.workspace.worktreeParentPath ??
              tx
                .select({ parent: agentWorkspaces.worktreeParentPath })
                .from(agentWorkspaces)
                .innerJoin(
                  agentConnections,
                  eq(agentWorkspaces.connectionId, agentConnections.id),
                )
                .innerJoin(agentHosts, eq(agentConnections.hostId, agentHosts.id))
                .where(
                  and(
                    agentHostTargetCondition(input),
                    eq(agentWorkspaces.path, input.workspace.path),
                    isNotNull(agentWorkspaces.worktreeParentPath),
                  ),
                )
                .limit(1)
                .get()?.parent ??
              null,
          })
          .returning()
          .get();
    if (!workspace) throw new Error("Failed to save the agent workspace.");
    return {
      ...owned,
      workspace,
      sessions: syncAgentWorkspaceSessionsInTransaction(
        tx,
        workspace.id,
        input.sessions,
        input.ids?.sessionIds,
      ),
    };
  });
}

export async function deleteAgentWorkspace(
  id: string,
  userId: string,
): Promise<boolean> {
  return db.transaction((tx) => {
    const owned = tx
      .select({ connectionId: agentConnections.id, hostId: agentHosts.id })
      .from(agentWorkspaces)
      .innerJoin(
        agentConnections,
        eq(agentWorkspaces.connectionId, agentConnections.id),
      )
      .innerJoin(agentHosts, eq(agentConnections.hostId, agentHosts.id))
      .where(and(eq(agentWorkspaces.id, id), eq(agentHosts.userId, userId)))
      .get();
    if (!owned) return false;

    tx.delete(agentWorkspaces).where(eq(agentWorkspaces.id, id)).run();
    // Decide from current rows, in the same transaction as the workspace removal.
    const remainingWorkspace = tx
      .select({ id: agentWorkspaces.id })
      .from(agentWorkspaces)
      .where(eq(agentWorkspaces.connectionId, owned.connectionId))
      .limit(1)
      .get();
    if (!remainingWorkspace) {
      tx.delete(agentConnections)
        .where(eq(agentConnections.id, owned.connectionId))
        .run();
      const remainingConnection = tx
        .select({ id: agentConnections.id })
        .from(agentConnections)
        .where(eq(agentConnections.hostId, owned.hostId))
        .limit(1)
        .get();
      if (!remainingConnection) {
        tx.delete(agentHosts).where(eq(agentHosts.id, owned.hostId)).run();
      }
    }
    return true;
  });
}

export function syncAgentWorkspaceSessions(
  workspaceId: string,
  sessions: ProviderSessionMetadata[],
): AgentSessionRow[] {
  return db.transaction((tx) =>
    syncAgentWorkspaceSessionsInTransaction(tx, workspaceId, sessions),
  );
}

function syncAgentWorkspaceSessionsInTransaction(
  tx: AgentDbTransaction,
  workspaceId: string,
  sessions: ProviderSessionMetadata[],
  sessionIds: Record<string, string> = {},
): AgentSessionRow[] {
  const now = new Date();
  const paths = sessions.map((session) => session.providerSessionPath);
  for (const session of sessions) {
    const initialTitle = resolveInitialAgentSessionTitle(session);
    tx.insert(agentSessions)
      .values({
        id: sessionIds[session.providerSessionPath] ?? crypto.randomUUID(),
        workspaceId,
        providerSessionId: session.providerSessionId,
        providerSessionPath: session.providerSessionPath,
        name: initialTitle,
        firstMessage: session.firstMessage,
        messageCount: session.messageCount,
        providerCreatedAt: session.createdAt,
        providerModifiedAt: session.modifiedAt,
        model: session.launchConfig?.model,
        thinkingOptionId: session.launchConfig?.thinkingOptionId,
        modeId: session.launchConfig?.modeId,
        lastSyncedAt: now,
      })
      .onConflictDoUpdate({
        target: [
          agentSessions.workspaceId,
          agentSessions.providerSessionPath,
        ],
        set: {
          providerSessionId: session.providerSessionId,
          ...(initialTitle
            ? {
                name: sql`coalesce(nullif(trim(${agentSessions.name}), ''), ${initialTitle})`,
              }
            : {}),
          // Some providers cannot list a session's first prompt. An open
          // session reports it from its transcript, and a list without one
          // must not erase that.
          ...(session.firstMessage !== null
            ? { firstMessage: session.firstMessage }
            : {}),
          messageCount: session.messageCount,
          providerCreatedAt: session.createdAt,
          providerModifiedAt: session.modifiedAt,
          ...(session.launchConfig?.model
            ? { model: session.launchConfig.model }
            : {}),
          ...(session.launchConfig?.thinkingOptionId
            ? { thinkingOptionId: session.launchConfig.thinkingOptionId }
            : {}),
          ...(session.launchConfig?.modeId
            ? { modeId: session.launchConfig.modeId }
            : {}),
          lastSyncedAt: now,
          updatedAt: now,
        },
      })
      .run();
  }

  // Provider lists can be truncated. Keep the archive and its identity even
  // if this refresh does not reach an older conversation.
  tx.delete(agentSessions)
    .where(
      and(
        eq(agentSessions.workspaceId, workspaceId),
        isNull(agentSessions.archivedAt),
        notInArray(agentSessions.providerSessionPath, paths),
      ),
    )
    .run();

  return tx
    .select()
    .from(agentSessions)
    .where(eq(agentSessions.workspaceId, workspaceId))
    .orderBy(desc(agentSessions.providerModifiedAt))
    .all();
}

export async function upsertAgentSession(
  workspaceId: string,
  session: ProviderSessionMetadata,
  sessionId = crypto.randomUUID(),
  launchConfig: AgentSessionLaunchConfig = {},
): Promise<AgentSessionRow> {
  const now = new Date();
  const initialTitle = resolveInitialAgentSessionTitle(session);
  const [row] = await db
    .insert(agentSessions)
    .values({
      id: sessionId,
      workspaceId,
      providerSessionId: session.providerSessionId,
      providerSessionPath: session.providerSessionPath,
      model: launchConfig.model,
      thinkingOptionId: launchConfig.thinkingOptionId,
      modeId: launchConfig.modeId,
      name: initialTitle,
      firstMessage: session.firstMessage,
      messageCount: session.messageCount,
      providerCreatedAt: session.createdAt,
      providerModifiedAt: session.modifiedAt,
      lastSyncedAt: now,
    })
    .onConflictDoUpdate({
      target: [
        agentSessions.workspaceId,
        agentSessions.providerSessionPath,
      ],
      set: {
        providerSessionId: session.providerSessionId,
        model: launchConfig.model,
        thinkingOptionId: launchConfig.thinkingOptionId,
        modeId: launchConfig.modeId,
        ...(initialTitle
          ? {
              name: sql`coalesce(nullif(trim(${agentSessions.name}), ''), ${initialTitle})`,
            }
          : {}),
        firstMessage: session.firstMessage,
        messageCount: session.messageCount,
        providerCreatedAt: session.createdAt,
        providerModifiedAt: session.modifiedAt,
        lastSyncedAt: now,
        updatedAt: now,
      },
    })
    .returning();
  if (!row) throw new Error("Failed to save agent session metadata.");
  return row;
}

export async function replaceAgentSessionProviderSession(
  id: string,
  session: ProviderSessionMetadata,
  launchConfig?: AgentSessionLaunchConfig,
): Promise<void> {
  const now = new Date();
  await db
    .update(agentSessions)
    .set({
      providerSessionId: session.providerSessionId,
      providerSessionPath: session.providerSessionPath,
      ...(launchConfig
        ? {
            model: launchConfig.model ?? null,
            thinkingOptionId: launchConfig.thinkingOptionId ?? null,
            modeId: launchConfig.modeId ?? null,
          }
        : {}),
      firstMessage: session.firstMessage,
      messageCount: session.messageCount,
      providerCreatedAt: session.createdAt,
      providerModifiedAt: session.modifiedAt,
      lastSyncedAt: now,
      updatedAt: now,
    })
    .where(eq(agentSessions.id, id));
}

/**
 * Follows a session whose provider carried the conversation on under a new id
 * and file. Only the connector that runs the session may move it. A row the
 * session list already made for the new file is the same conversation without
 * this session's history here, so it gives way.
 */
export function moveAgentSessionProviderSession(
  connectorId: string,
  id: string,
  session: { providerSessionId: string; providerSessionPath: string },
): void {
  db.transaction((tx) => {
    const owned = tx
      .select({ workspaceId: agentSessions.workspaceId })
      .from(agentSessions)
      .innerJoin(
        agentWorkspaces,
        eq(agentSessions.workspaceId, agentWorkspaces.id),
      )
      .innerJoin(
        agentConnections,
        eq(agentWorkspaces.connectionId, agentConnections.id),
      )
      .innerJoin(agentHosts, eq(agentConnections.hostId, agentHosts.id))
      .where(
        and(eq(agentSessions.id, id), eq(agentHosts.connectorId, connectorId)),
      )
      .get();
    if (!owned) return;
    tx.delete(agentSessions)
      .where(
        and(
          eq(agentSessions.workspaceId, owned.workspaceId),
          eq(agentSessions.providerSessionPath, session.providerSessionPath),
          ne(agentSessions.id, id),
        ),
      )
      .run();
    tx.update(agentSessions)
      .set({
        providerSessionId: session.providerSessionId,
        providerSessionPath: session.providerSessionPath,
        updatedAt: new Date(),
      })
      .where(eq(agentSessions.id, id))
      .run();
  });
}

export async function updateAgentSessionMetadata(
  id: string,
  patch: {
    name?: string | null;
    firstMessage?: string | null;
    messageCount?: number;
    providerModifiedAt?: Date;
    launchConfig?: AgentSessionLaunchConfig;
  },
): Promise<void> {
  const { launchConfig, name: providerName, ...metadata } = patch;
  const initialTitle = resolveInitialAgentSessionTitle({
    name: providerName,
    firstMessage: patch.firstMessage,
  });
  await db
    .update(agentSessions)
    .set({
      ...metadata,
      ...(initialTitle
        ? {
            name: sql`coalesce(nullif(trim(${agentSessions.name}), ''), ${initialTitle})`,
          }
        : {}),
      ...(launchConfig
        ? {
            model: launchConfig.model ?? null,
            thinkingOptionId: launchConfig.thinkingOptionId ?? null,
            modeId: launchConfig.modeId ?? null,
          }
        : {}),
      updatedAt: new Date(),
      lastSyncedAt: new Date(),
    })
    .where(eq(agentSessions.id, id));
}

/** Stores a turn result unless a later one is already stored. */
export function recordAgentSessionLastTurn(
  id: string,
  lastTurn: AgentTurnSummary,
): void {
  db.update(agentSessions)
    .set({ lastTurn })
    .where(
      and(
        eq(agentSessions.id, id),
        sql`coalesce(json_extract(${agentSessions.lastTurn}, '$.endedAt'), -1) < ${lastTurn.endedAt}`,
      ),
    )
    .run();
}

/** Marks the stored latest turn as seen; the watermark never moves back. */
export function markAgentSessionRead(id: string): void {
  db.update(agentSessions)
    .set({
      readTurnEndedAt: sql`max(coalesce(${agentSessions.readTurnEndedAt}, -1), json_extract(${agentSessions.lastTurn}, '$.endedAt'))`,
    })
    .where(
      and(eq(agentSessions.id, id), isNotNull(agentSessions.lastTurn)),
    )
    .run();
}

/** Rewinds the watermark so the latest finished turn reads as unread. */
export function markAgentSessionUnread(id: string): boolean {
  const result = db
    .update(agentSessions)
    .set({
      readTurnEndedAt: sql`json_extract(${agentSessions.lastTurn}, '$.endedAt') - 1`,
    })
    .where(
      and(eq(agentSessions.id, id), isNotNull(agentSessions.lastTurn)),
    )
    .run();
  return result.changes > 0;
}

/**
 * Pins, unpins or moves a session, then numbers its owner's pinned sessions
 * from zero in their new order. One transaction, so two changes cannot
 * interleave.
 */
export function setAgentSessionPin(
  userId: string,
  id: string,
  change: AgentSessionPinChange,
): void {
  db.transaction((tx) => {
    const pinned = tx
      .select({ id: agentSessions.id })
      .from(agentSessions)
      .innerJoin(
        agentWorkspaces,
        eq(agentSessions.workspaceId, agentWorkspaces.id),
      )
      .innerJoin(
        agentConnections,
        eq(agentWorkspaces.connectionId, agentConnections.id),
      )
      .innerJoin(agentHosts, eq(agentConnections.hostId, agentHosts.id))
      .where(
        and(eq(agentHosts.userId, userId), isNotNull(agentSessions.pinOrder)),
      )
      .orderBy(agentSessions.pinOrder, agentSessions.id)
      .all();
    const order = arrangePinnedAgentSessions(
      pinned.map((row) => row.id),
      id,
      change,
    );
    if (!change.pinned) {
      tx.update(agentSessions)
        .set({ pinOrder: null })
        .where(eq(agentSessions.id, id))
        .run();
    }
    order.forEach((sessionId, pinOrder) => {
      tx.update(agentSessions)
        .set({ pinOrder })
        .where(and(eq(agentSessions.id, sessionId), isNull(agentSessions.archivedAt)))
        .run();
    });
  });
}

/** The caller has authorized the workspace; repeated archives keep their date. */
export function setAgentSessionArchived(owned: OwnedAgentSession, archived: boolean) {
  db.update(agentSessions)
    .set(archived ? { archivedAt: new Date(), pinOrder: null } : { archivedAt: null })
    .where(and(
      eq(agentSessions.id, owned.agentSession.id),
      eq(agentSessions.workspaceId, owned.workspace.id),
      archived ? isNull(agentSessions.archivedAt) : undefined,
    ))
    .run();
}

export async function renameAgentSession(
  id: string,
  name: string,
): Promise<void> {
  await db
    .update(agentSessions)
    .set({
      name: name.trim(),
      updatedAt: new Date(),
      lastSyncedAt: new Date(),
    })
    .where(eq(agentSessions.id, id));
}
