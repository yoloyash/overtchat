import "server-only";
import {
  createHash,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import {
  and,
  asc,
  desc,
  eq,
  gt,
  isNull,
  lt,
  notInArray,
  or,
} from "drizzle-orm";
import { MANAGED_HOST_CONNECTOR_NAME } from "@overtchat/agent-bridge";
import { db } from "@/lib/db/client";
import {
  agentConnections,
  agentHosts,
  agentSessions,
  agentWorkspaces,
  hostConnectorPairings,
  hostConnectors,
  user,
} from "@/lib/db/schema";

const PAIRING_TTL_MS = 10 * 60_000;

export type HostConnectorRow = typeof hostConnectors.$inferSelect;

/** What the connector that redeems a pairing code becomes. */
export type HostConnectorPairingTarget =
  /** Another machine, alongside the connectors already paired. */
  | { type: "new" }
  /** The same connector again, keeping its machines and sessions. */
  | { type: "connector"; connectorId: string }
  /**
   * The machine `connectorId` reaches over SSH as `sshAlias`. Its workspaces
   * and sessions move to the connector installed on it.
   */
  | {
      type: "machine";
      connectorId: string;
      sshAlias: string;
      /** The new connector reaches the server through `connectorId`. */
      linked?: boolean;
    };

/** An SSH machine's records after they moved to its own connector. */
export type AdoptedAgentMachine = {
  fromConnectorId: string;
  sshAlias: string;
  workspaceIds: string[];
  sessionIds: string[];
};

function installationOwnerUserId(): string | null {
  return (
    db
      .select({ id: user.id })
      .from(user)
      .where(eq(user.role, "admin"))
      .orderBy(asc(user.createdAt))
      .limit(1)
      .get()?.id ?? null
  );
}

function hashSecret(value: string): string {
  return createHash("sha256").update(value).digest("base64url");
}

function secretsMatch(expected: string, actual: string): boolean {
  const expectedBytes = Buffer.from(expected);
  const actualBytes = Buffer.from(actual);
  return (
    expectedBytes.length === actualBytes.length &&
    timingSafeEqual(expectedBytes, actualBytes)
  );
}

function credential(prefix: string): {
  id: string;
  secret: string;
  value: string;
  secretHash: string;
} {
  const id = randomBytes(12).toString("base64url");
  const secret = randomBytes(32).toString("base64url");
  return {
    id,
    secret,
    value: `${prefix}_${id}.${secret}`,
    secretHash: hashSecret(secret),
  };
}

function parseCredential(
  value: string,
  prefix: string,
): { id: string; secret: string } | null {
  const match = new RegExp(`^${prefix}_([A-Za-z0-9_-]+)\\.([A-Za-z0-9_-]+)$`, "u")
    .exec(value);
  return match?.[1] && match[2]
    ? { id: match[1], secret: match[2] }
    : null;
}

function pairingTargetCondition(target: HostConnectorPairingTarget) {
  return and(
    target.type === "connector"
      ? eq(hostConnectorPairings.connectorId, target.connectorId)
      : isNull(hostConnectorPairings.connectorId),
    target.type === "machine"
      ? and(
          eq(hostConnectorPairings.adoptConnectorId, target.connectorId),
          eq(hostConnectorPairings.adoptSshAlias, target.sshAlias),
        )
      : isNull(hostConnectorPairings.adoptConnectorId),
  );
}

export function createHostConnectorPairing(
  userId: string,
  target: HostConnectorPairingTarget = { type: "new" },
): {
  pairCode: string;
  expiresAt: Date;
} {
  const pair = credential("ocp");
  const expiresAt = new Date(Date.now() + PAIRING_TTL_MS);
  db.transaction((tx) => {
    // A newer code for the same machine replaces the one it was asked for
    // before; codes for other machines stay valid alongside it.
    tx.delete(hostConnectorPairings)
      .where(
        and(
          eq(hostConnectorPairings.userId, userId),
          or(
            pairingTargetCondition(target),
            lt(hostConnectorPairings.expiresAt, new Date()),
          ),
        ),
      )
      .run();
    tx.insert(hostConnectorPairings)
      .values({
        id: pair.id,
        userId,
        secretHash: pair.secretHash,
        connectorId: target.type === "connector" ? target.connectorId : null,
        adoptConnectorId:
          target.type === "machine" ? target.connectorId : null,
        adoptSshAlias: target.type === "machine" ? target.sshAlias : null,
        linked: target.type === "machine" && target.linked === true,
        expiresAt,
      })
      .run();
  });
  return { pairCode: pair.value, expiresAt };
}

export function provisionManagedHostConnector(input: {
  name: string;
  version: string | null;
}): { connector: HostConnectorRow; token: string } {
  const token = credential("oct");
  const installationOwner = installationOwnerUserId();
  return db.transaction((tx) => {
    const managed = tx
      .select()
      .from(hostConnectors)
      .where(eq(hostConnectors.managed, true))
      .limit(1)
      .get();
    // Setup takes over the connector an administrator paired by hand on this
    // server. With several paired there is no telling which one that is, so
    // the managed connector is added beside them.
    const ownerConnectors =
      managed || !installationOwner
        ? []
        : tx
            .select()
            .from(hostConnectors)
            .where(eq(hostConnectors.userId, installationOwner))
            .limit(2)
            .all();
    const existing =
      managed ?? (ownerConnectors.length === 1 ? ownerConnectors[0] : null);
    const ownerUserId = existing?.userId ?? installationOwner;
    const connector = existing
      ? tx
          .update(hostConnectors)
          .set({
            userId: ownerUserId,
            managed: true,
            name: input.name,
            tokenHash: token.secretHash,
            version: input.version,
            updatedAt: new Date(),
          })
          .where(eq(hostConnectors.id, existing.id))
          .returning()
          .get()
      : tx
          .insert(hostConnectors)
          .values({
            id: token.id,
            userId: ownerUserId,
            managed: true,
            name: input.name,
            tokenHash: token.secretHash,
            version: input.version,
          })
          .returning()
          .get();
    if (!connector) throw new Error("Failed to provision the Host Connector.");
    return {
      connector,
      token: existing
        ? `oct_${existing.id}.${token.secret}`
        : token.value,
    };
  });
}

export function claimManagedHostConnector(userId: string): void {
  db.update(hostConnectors)
    .set({ userId, updatedAt: new Date() })
    .where(and(eq(hostConnectors.managed, true), isNull(hostConnectors.userId)))
    .run();
}

export function getManagedHostConnector(): HostConnectorRow | null {
  return (
    db
      .select()
      .from(hostConnectors)
      .where(eq(hostConnectors.managed, true))
      .limit(1)
      .get() ?? null
  );
}

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Hands the machine a connector reaches over SSH to the connector installed
 * on it. The agents, workspaces and sessions hang off the machine's records
 * and name paths on that machine, so only the way to reach it changes. Where
 * the receiving connector already has the same agent or folder, the records
 * are folded into its own.
 */
function moveSshMachine(
  tx: Transaction,
  input: {
    userId: string;
    fromConnectorId: string;
    sshAlias: string;
    toConnectorId: string;
    name: string;
  },
): AdoptedAgentMachine {
  const hosts = tx
    .select({ id: agentHosts.id })
    .from(agentHosts)
    .where(
      and(
        eq(agentHosts.userId, input.userId),
        eq(agentHosts.connectorId, input.fromConnectorId),
        eq(agentHosts.transport, "ssh"),
        eq(agentHosts.sshAlias, input.sshAlias),
      ),
    )
    .all();
  const workspaceIds: string[] = [];
  const sessionIds: string[] = [];
  for (const host of hosts) {
    const connections = tx
      .select({ id: agentConnections.id, provider: agentConnections.provider })
      .from(agentConnections)
      .where(eq(agentConnections.hostId, host.id))
      .all();
    let folded = connections.length > 0;
    for (const connection of connections) {
      const workspaces = tx
        .select({ id: agentWorkspaces.id, path: agentWorkspaces.path })
        .from(agentWorkspaces)
        .where(eq(agentWorkspaces.connectionId, connection.id))
        .all();
      for (const workspace of workspaces) {
        workspaceIds.push(workspace.id);
        sessionIds.push(
          ...tx
            .select({ id: agentSessions.id })
            .from(agentSessions)
            .where(eq(agentSessions.workspaceId, workspace.id))
            .all()
            .map((session) => session.id),
        );
      }
      // The same agent the receiving connector already runs on this machine.
      const own = tx
        .select({ id: agentConnections.id })
        .from(agentConnections)
        .innerJoin(agentHosts, eq(agentConnections.hostId, agentHosts.id))
        .where(
          and(
            eq(agentHosts.userId, input.userId),
            eq(agentHosts.connectorId, input.toConnectorId),
            eq(agentHosts.transport, "local"),
            eq(agentConnections.provider, connection.provider),
          ),
        )
        .get();
      if (!own) {
        folded = false;
        continue;
      }
      for (const workspace of workspaces) {
        const ownWorkspace = tx
          .select({ id: agentWorkspaces.id })
          .from(agentWorkspaces)
          .where(
            and(
              eq(agentWorkspaces.connectionId, own.id),
              eq(agentWorkspaces.path, workspace.path),
            ),
          )
          .get();
        if (!ownWorkspace) {
          tx.update(agentWorkspaces)
            .set({ connectionId: own.id, updatedAt: new Date() })
            .where(eq(agentWorkspaces.id, workspace.id))
            .run();
          continue;
        }
        // A transcript both already list is one session, not two.
        const listed = tx
          .select({ path: agentSessions.providerSessionPath })
          .from(agentSessions)
          .where(eq(agentSessions.workspaceId, ownWorkspace.id))
          .all()
          .map((session) => session.path);
        tx.update(agentSessions)
          .set({ workspaceId: ownWorkspace.id })
          .where(
            and(
              eq(agentSessions.workspaceId, workspace.id),
              listed.length === 0
                ? undefined
                : notInArray(agentSessions.providerSessionPath, listed),
            ),
          )
          .run();
        tx.delete(agentWorkspaces)
          .where(eq(agentWorkspaces.id, workspace.id))
          .run();
      }
      tx.delete(agentConnections)
        .where(eq(agentConnections.id, connection.id))
        .run();
    }
    if (folded) {
      tx.delete(agentHosts).where(eq(agentHosts.id, host.id)).run();
    } else {
      tx.update(agentHosts)
        .set({
          connectorId: input.toConnectorId,
          transport: "local",
          sshAlias: null,
          name: input.name,
          updatedAt: new Date(),
        })
        .where(eq(agentHosts.id, host.id))
        .run();
    }
  }
  return {
    fromConnectorId: input.fromConnectorId,
    sshAlias: input.sshAlias,
    workspaceIds,
    sessionIds,
  };
}

/**
 * Moves an SSH machine's records to a connector that machine already has.
 * Null when that connector is not this user's.
 */
export function moveSshMachineToConnector(input: {
  userId: string;
  fromConnectorId: string;
  sshAlias: string;
  toConnectorId: string;
}): AdoptedAgentMachine | null {
  return db.transaction((tx) => {
    const connector = tx
      .select({ id: hostConnectors.id, name: hostConnectors.name })
      .from(hostConnectors)
      .where(
        and(
          eq(hostConnectors.id, input.toConnectorId),
          eq(hostConnectors.userId, input.userId),
        ),
      )
      .get();
    if (!connector || connector.id === input.fromConnectorId) return null;
    return moveSshMachine(tx, { ...input, name: connector.name });
  });
}

/** Whether any account has a connector with this id. */
export function hostConnectorExists(id: string): boolean {
  return (
    db
      .select({ id: hostConnectors.id })
      .from(hostConnectors)
      .where(eq(hostConnectors.id, id))
      .get() !== undefined
  );
}

/** The connector installed on an SSH machine that another one links. */
export function getLinkedHostConnectorId(
  viaConnectorId: string,
  sshAlias: string,
): string | null {
  return (
    db
      .select({ id: hostConnectors.id })
      .from(hostConnectors)
      .where(
        and(
          eq(hostConnectors.viaConnectorId, viaConnectorId),
          eq(hostConnectors.viaSshAlias, sshAlias),
        ),
      )
      .orderBy(desc(hostConnectors.createdAt))
      .get()?.id ?? null
  );
}

/** The SSH machines whose connectors reach the server through this one. */
export function listLinkedSshAliases(connectorId: string): string[] {
  return db
    .select({ sshAlias: hostConnectors.viaSshAlias })
    .from(hostConnectors)
    .where(eq(hostConnectors.viaConnectorId, connectorId))
    .all()
    .flatMap((row) => (row.sshAlias ? [row.sshAlias] : []));
}

export function consumeHostConnectorPairing(input: {
  pairCode: string;
  name: string;
  version: string | null;
  /**
   * Whether the connector reaches this server through the one that installed
   * it. The same code run by hand pairs a connector that dials on its own.
   */
  linked?: boolean;
}): {
  connector: HostConnectorRow;
  token: string;
  adopted: AdoptedAgentMachine | null;
} | null {
  const parsed = parseCredential(input.pairCode, "ocp");
  if (!parsed) return null;
  const pair = db
    .select()
    .from(hostConnectorPairings)
    .where(eq(hostConnectorPairings.id, parsed.id))
    .get();
  if (
    !pair ||
    pair.expiresAt.getTime() <= Date.now() ||
    !secretsMatch(pair.secretHash, hashSecret(parsed.secret))
  ) {
    return null;
  }

  const token = credential("oct");
  return db.transaction((tx) => {
    const consumed = tx
      .delete(hostConnectorPairings)
      .where(
        and(
          eq(hostConnectorPairings.id, pair.id),
          eq(hostConnectorPairings.secretHash, pair.secretHash),
          gt(hostConnectorPairings.expiresAt, new Date()),
        ),
      )
      .returning()
      .get();
    if (!consumed) return null;

    if (consumed.connectorId) {
      const connector = tx
        .update(hostConnectors)
        .set({
          name: input.name,
          tokenHash: token.secretHash,
          version: input.version,
          lastSeenAt: new Date(),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(hostConnectors.id, consumed.connectorId),
            eq(hostConnectors.userId, consumed.userId),
            eq(hostConnectors.managed, false),
          ),
        )
        .returning()
        .get();
      return connector
        ? {
            connector,
            token: `oct_${connector.id}.${token.secret}`,
            adopted: null,
          }
        : null;
    }

    const connector = tx
      .insert(hostConnectors)
      .values({
        id: token.id,
        userId: consumed.userId,
        name: input.name,
        tokenHash: token.secretHash,
        version: input.version,
        ...(input.linked === true &&
        consumed.linked &&
        consumed.adoptConnectorId &&
        consumed.adoptSshAlias
          ? {
              viaConnectorId: consumed.adoptConnectorId,
              viaSshAlias: consumed.adoptSshAlias,
            }
          : {}),
        lastSeenAt: new Date(),
      })
      .returning()
      .get();
    if (!connector) throw new Error("Failed to pair the Host Connector.");

    let adopted: AdoptedAgentMachine | null = null;
    if (consumed.adoptConnectorId && consumed.adoptSshAlias) {
      adopted = moveSshMachine(tx, {
        userId: consumed.userId,
        fromConnectorId: consumed.adoptConnectorId,
        sshAlias: consumed.adoptSshAlias,
        toConnectorId: connector.id,
        name: consumed.adoptSshAlias,
      });
    }
    return { connector, token: token.value, adopted };
  });
}

export function authenticateHostConnectorToken(
  token: string,
): HostConnectorRow | null {
  const parsed = parseCredential(token, "oct");
  if (!parsed) return null;
  const connector = db
    .select()
    .from(hostConnectors)
    .where(eq(hostConnectors.id, parsed.id))
    .get();
  if (
    !connector ||
    !secretsMatch(connector.tokenHash, hashSecret(parsed.secret))
  ) {
    return null;
  }
  return connector;
}

export function listHostConnectors(userId: string): HostConnectorRow[] {
  return db
    .select()
    .from(hostConnectors)
    .where(eq(hostConnectors.userId, userId))
    .orderBy(asc(hostConnectors.createdAt))
    .all();
}

export function listAvailableHostConnectors(
  userId: string,
): HostConnectorRow[] {
  return db
    .select()
    .from(hostConnectors)
    .where(
      or(
        eq(hostConnectors.managed, true),
        eq(hostConnectors.userId, userId),
      ),
    )
    .orderBy(desc(hostConnectors.managed), asc(hostConnectors.createdAt))
    .all();
}

export function getAvailableHostConnector(
  id: string,
  userId: string,
): HostConnectorRow | null {
  return (
    db
      .select()
      .from(hostConnectors)
      .where(
        and(
          eq(hostConnectors.id, id),
          or(
            eq(hostConnectors.managed, true),
            eq(hostConnectors.userId, userId),
          ),
        ),
      )
      .get() ?? null
  );
}

export function getOwnedHostConnector(
  id: string,
  userId: string,
): HostConnectorRow | null {
  return (
    db
      .select()
      .from(hostConnectors)
      .where(
        and(eq(hostConnectors.id, id), eq(hostConnectors.userId, userId)),
      )
      .get() ?? null
  );
}

/**
 * What the computer a connector runs on is called. The one setup installs is
 * on the server; any other is known by the name it paired with.
 */
export function hostConnectorMachineName(connectorId: string): string {
  const connector = db
    .select({ name: hostConnectors.name, managed: hostConnectors.managed })
    .from(hostConnectors)
    .where(eq(hostConnectors.id, connectorId))
    .get();
  return !connector || connector.managed
    ? MANAGED_HOST_CONNECTOR_NAME
    : connector.name;
}

/** Whether the user reaches a machine over SSH as `sshAlias` from a connector. */
export function hasSshAgentMachine(
  userId: string,
  connectorId: string,
  sshAlias: string,
): boolean {
  return (
    db
      .select({ id: agentHosts.id })
      .from(agentHosts)
      .where(
        and(
          eq(agentHosts.userId, userId),
          eq(agentHosts.connectorId, connectorId),
          eq(agentHosts.transport, "ssh"),
          eq(agentHosts.sshAlias, sshAlias),
        ),
      )
      .limit(1)
      .get() !== undefined
  );
}

export function touchHostConnector(
  id: string,
  version?: string | null,
): void {
  db.update(hostConnectors)
    .set({
      lastSeenAt: new Date(),
      ...(version !== undefined ? { version } : {}),
      updatedAt: new Date(),
    })
    .where(eq(hostConnectors.id, id))
    .run();
}

export function deleteHostConnector(id: string, userId: string): boolean {
  return (
    db
      .delete(hostConnectors)
      .where(and(eq(hostConnectors.id, id), eq(hostConnectors.userId, userId)))
      .returning({ id: hostConnectors.id })
      .all().length > 0
  );
}

export function deleteExpiredHostConnectorPairings(): void {
  db.delete(hostConnectorPairings)
    .where(lt(hostConnectorPairings.expiresAt, new Date()))
    .run();
}
