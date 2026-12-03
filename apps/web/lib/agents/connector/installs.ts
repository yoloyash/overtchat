import "server-only";
import {
  HostConnectorRequestError,
  MACHINE_UNSUPPORTED,
  type HostConnectorInstallStatus,
} from "@overtchat/agent-bridge";

/** How long a failure stays on screen for the administrator to read. */
const FAILURE_RETENTION_MS = 15 * 60_000;
/** Long enough for the screen that asked to see where the machine went. */
const INSTALLED_RETENTION_MS = 2 * 60_000;

type Install = HostConnectorInstallStatus & {
  userId: string;
  /** Tells an install apart from a later one for the same machine. */
  attempt: symbol;
  endedAt: number | null;
};

/**
 * Connector installs a connector is running on machines it reaches over SSH.
 * A finished install needs no record: the new connector appears in the list.
 */
export class HostConnectorInstalls {
  private readonly installs = new Map<string, Install>();

  constructor(private readonly now: () => number = Date.now) {}

  private key(userId: string, connectorId: string, sshAlias: string): string {
    return JSON.stringify([userId, connectorId, sshAlias]);
  }

  /**
   * Follows an install to its end, replacing an earlier one for the machine.
   * An install that resolves with the machine's connector stays listed for a
   * while, so whoever asked for it can learn where the machine went.
   */
  track(
    userId: string,
    machine: { connectorId: string; sshAlias: string },
    install: Promise<unknown>,
  ): void {
    const key = this.key(userId, machine.connectorId, machine.sshAlias);
    const attempt = Symbol();
    this.installs.set(key, {
      ...machine,
      userId,
      attempt,
      status: "running",
      error: null,
      endedAt: null,
    });
    install.then(
      (machineConnectorId: unknown) => {
        const current = this.installs.get(key);
        if (current?.attempt !== attempt) return;
        if (typeof machineConnectorId !== "string") {
          this.installs.delete(key);
          return;
        }
        this.installs.set(key, {
          ...current,
          status: "installed",
          machineConnectorId,
          endedAt: this.now(),
        });
      },
      (cause: unknown) => {
        const current = this.installs.get(key);
        // Pairing already settled it: the request was lost, not the install.
        if (current?.attempt !== attempt || current.status === "installed") {
          return;
        }
        this.installs.set(key, {
          ...current,
          status: "failed",
          error:
            cause instanceof Error && cause.message
              ? cause.message
              : "The Host Connector install failed.",
          ...(cause instanceof HostConnectorRequestError &&
          cause.code === MACHINE_UNSUPPORTED
            ? { unsupported: true }
            : {}),
          endedAt: this.now(),
        });
      },
    );
  }

  /**
   * The machine's connector has paired, which is the install succeeding,
   * whatever became of the request that started it: a connector that
   * reconnects partway through loses that request, not the install.
   */
  settle(
    userId: string,
    machine: { connectorId: string; sshAlias: string },
    machineConnectorId: string,
  ): void {
    const key = this.key(userId, machine.connectorId, machine.sshAlias);
    const current = this.installs.get(key);
    if (!current) return;
    this.installs.set(key, {
      ...current,
      status: "installed",
      error: null,
      unsupported: false,
      machineConnectorId,
      endedAt: this.now(),
    });
  }

  list(userId: string): HostConnectorInstallStatus[] {
    const statuses: HostConnectorInstallStatus[] = [];
    for (const [key, install] of this.installs) {
      if (
        install.endedAt !== null &&
        this.now() - install.endedAt >
          (install.status === "installed"
            ? INSTALLED_RETENTION_MS
            : FAILURE_RETENTION_MS)
      ) {
        this.installs.delete(key);
        continue;
      }
      if (install.userId !== userId) continue;
      statuses.push({
        connectorId: install.connectorId,
        sshAlias: install.sshAlias,
        status: install.status,
        error: install.error,
        ...(install.unsupported ? { unsupported: true } : {}),
        ...(install.machineConnectorId
          ? { machineConnectorId: install.machineConnectorId }
          : {}),
      });
    }
    return statuses;
  }
}

const globalForInstalls = globalThis as typeof globalThis & {
  overtchatHostConnectorInstalls?: HostConnectorInstalls;
};

export const hostConnectorInstalls =
  globalForInstalls.overtchatHostConnectorInstalls ??
  new HostConnectorInstalls();

globalForInstalls.overtchatHostConnectorInstalls = hostConnectorInstalls;
