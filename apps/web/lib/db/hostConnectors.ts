import "server-only";
import {
  createHash,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { and, asc, desc, eq, gt, inArray, isNull, lt, or } from "drizzle-orm";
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
  | { type: "machine"; connectorId: string; sshAlias: string };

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

export function consumeHostConnectorPairing(input: {
  pairCode: string;
  name: string;
  version: string | null;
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
        lastSeenAt: new Date(),
      })
      .returning()
      .get();
    if (!connector) throw new Error("Failed to pair the Host Connector.");

    let adopted: AdoptedAgentMachine | null = null;
    if (consumed.adoptConnectorId && consumed.adoptSshAlias) {
      // The agents, workspaces and sessions hang off the machine's records
      // and name paths on that machine, so only the way to reach it changes.
      const hosts = tx
        .update(agentHosts)
        .set({
          connectorId: connector.id,
          transport: "local",
          sshAlias: null,
          name: consumed.adoptSshAlias,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(agentHosts.userId, consumed.userId),
            eq(agentHosts.connectorId, consumed.adoptConnectorId),
            eq(agentHosts.transport, "ssh"),
            eq(agentHosts.sshAlias, consumed.adoptSshAlias),
          ),
        )
        .returning({ id: agentHosts.id })
        .all();
      const workspaces =
        hosts.length === 0
          ? []
          : tx
              .select({ id: agentWorkspaces.id })
              .from(agentWorkspaces)
              .innerJoin(
                agentConnections,
                eq(agentWorkspaces.connectionId, agentConnections.id),
              )
              .where(
                inArray(
                  agentConnections.hostId,
                  hosts.map((host) => host.id),
                ),
              )
              .all();
      const sessions =
        workspaces.length === 0
          ? []
          : tx
              .select({ id: agentSessions.id })
              .from(agentSessions)
              .where(
                inArray(
                  agentSessions.workspaceId,
                  workspaces.map((workspace) => workspace.id),
                ),
              )
              .all();
      adopted = {
        fromConnectorId: consumed.adoptConnectorId,
        sshAlias: consumed.adoptSshAlias,
        workspaceIds: workspaces.map((workspace) => workspace.id),
        sessionIds: sessions.map((session) => session.id),
      };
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
  return !connector || connector.managed ? "This server" : connector.name;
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
