import "server-only";
import type { ConnectorUpdateResult } from "@overtchat/agent-bridge";

/** Past this, an update that has not shown the new version has failed. */
const UPDATE_TIMEOUT_MS = 10 * 60_000;
/** How long a failure stays on screen for the administrator to read. */
const FAILURE_RETENTION_MS = 15 * 60_000;

type Update = {
  status: "running" | "failed";
  error: string | null;
  startedAt: number;
};

/**
 * Upgrades that connectors were asked to perform on themselves. The connector
 * restarts partway through, so the only proof of success is the version it
 * reports afterwards.
 */
export class HostConnectorUpdates {
  private readonly updates = new Map<string, Update>();

  constructor(private readonly now: () => number = Date.now) {}

  /**
   * `request` answers only when the upgrade did not restart the connector. It
   * also ends, without an answer, when the connector restarts as it should;
   * that is no failure, and the version it then reports settles the matter.
   */
  start(connectorId: string, request: Promise<ConnectorUpdateResult>): void {
    const update: Update = {
      status: "running",
      error: null,
      startedAt: this.now(),
    };
    this.updates.set(connectorId, update);
    request.then(
      (result) => {
        if (this.updates.get(connectorId) !== update) return;
        if (result.status === "current") {
          this.updates.delete(connectorId);
          return;
        }
        this.updates.set(connectorId, {
          ...update,
          status: "failed",
          error: result.error,
        });
      },
      () => {},
    );
  }

  /** The connector reports the wanted version: nothing is left to track. */
  finish(connectorId: string): void {
    this.updates.delete(connectorId);
  }

  get(connectorId: string): { status: "running" | "failed"; error: string | null } | null {
    const update = this.updates.get(connectorId);
    if (!update) return null;
    const age = this.now() - update.startedAt;
    if (update.status === "running" && age > UPDATE_TIMEOUT_MS) {
      const failed: Update = {
        ...update,
        status: "failed",
        error:
          "The update did not finish. The Host Connector is still on its previous version.",
      };
      this.updates.set(connectorId, failed);
      return { status: failed.status, error: failed.error };
    }
    if (
      update.status === "failed" &&
      age > UPDATE_TIMEOUT_MS + FAILURE_RETENTION_MS
    ) {
      this.updates.delete(connectorId);
      return null;
    }
    return { status: update.status, error: update.error };
  }
}

const globalForUpdates = globalThis as typeof globalThis & {
  overtchatHostConnectorUpdates?: HostConnectorUpdates;
};

export const hostConnectorUpdates =
  globalForUpdates.overtchatHostConnectorUpdates ?? new HostConnectorUpdates();

globalForUpdates.overtchatHostConnectorUpdates = hostConnectorUpdates;
