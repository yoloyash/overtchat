import { ConnectorTerminalManager } from "./terminal.js";
import { createHash } from "node:crypto";
import type {
  AgentDaemonRequest,
  AgentDaemonSessionDescriptor,
  AgentDaemonTarget,
  AgentDaemonWorkspaceDescriptor,
  AgentPromptImage,
  AgentRuntimeCursor,
  AgentRuntimeEnvelope,
  AgentSessionDirectoryEntry,
  AgentSessionSync,
  HostConnectorCommand,
  HostConnectorEventPayload,
} from "@overtchat/agent-bridge";
import {
  HostConnectorRequestError,
  isAgentProviderNotice,
  parseHostConnectorCapabilities,
  sameAgentSessionDirectoryEntry,
} from "@overtchat/agent-bridge";
import {
  AgentRuntimeRegistry,
  AgentProviderCatalogManager,
  AgentProviderSnapshotManager,
  agentProviderAdapter,
  configureProcessSpawner,
  configureHostEnvironmentResolver,
  configureManagedProcessSpawner,
  configureTcpTunnelOpener,
  createAgentTurnChangeTracker,
  deleteAgentTurnSnapshots,
  listAgentDirectories,
  createAgentWorkspaceGitWorktree,
  inspectAgentWorkspaceGitWorktree,
  listAgentWorkspaceGitBranches,
  removeAgentWorkspaceGitWorktree,
  probeAgentWorkspace,
  switchAgentWorkspaceGitBranch,
  workspaceFilesService,
  type AgentSessionRuntime,
  type HostTarget,
  type ResolvedAgentImage,
} from "@overtchat/agent-runtime";
import { installConnectorOverSsh } from "./remote-install.js";
import type { MachineLinks } from "./machine-links.js";
import { runSelfUpdate } from "./self-update.js";
import { CONNECTOR_VERSION } from "./version.js";
import { listSshHosts } from "./ssh.js";
import { ConnectorProcessHost } from "./runtime.js";
import { ConnectorStateJournal } from "./state.js";
import { ConnectorTimelineStore } from "./timeline.js";
import {
  WorkspaceGitStatusReader,
  WorkspaceGitWatches,
} from "./workspace-git.js";

type Emit = (event: HostConnectorEventPayload) => void;
type ResolveImages = (
  images: readonly AgentPromptImage[],
) => Promise<ResolvedAgentImage[]>;

type TimelineCapture = {
  runtime: AgentSessionRuntime;
  providerSessionId: string;
  providerSessionPath: string;
  ready: Promise<void>;
  initialized: boolean;
  buffered: AgentRuntimeEnvelope[];
  pending: Set<Promise<AgentRuntimeEnvelope | null>>;
  unsubscribe: () => void;
  failure?: Error;
};

type SessionSubscription = {
  sessionId: string;
  unsubscribeTimeline: () => void;
  releaseRuntime: () => void;
};

const SHUTDOWN_GRACE_MS = 5_000;

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(",")}]`;
  }
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

function commandFingerprint(
  request: Extract<AgentDaemonRequest, { type: "session_command" }>,
): string {
  return createHash("sha256")
    .update(
      canonicalJson({
        sessionId: request.session.sessionId,
        clientMessageId: request.clientMessageId,
        command: request.command,
      }),
    )
    .digest("hex");
}

function unknownCommandOutcome(error?: unknown): Error {
  const detail = error ? ` ${errorMessage(error)}` : "";
  return new Error(
    `The command may already have been accepted, so OvertChat will not replay it automatically. Inspect the session before trying different work.${detail}`,
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function hostTarget(target: AgentDaemonTarget): HostTarget {
  return target.transport === "local"
    ? { transport: "local", shellMode: target.shellMode }
    : {
        transport: "ssh",
        alias: target.alias,
        shellMode: target.shellMode,
      };
}

function sameHost(left: AgentDaemonTarget, right: AgentDaemonTarget): boolean {
  return left.transport === "local"
    ? right.transport === "local"
    : right.transport === "ssh" && left.alias === right.alias;
}

function workspaceDescriptor(
  descriptor: AgentDaemonWorkspaceDescriptor,
) {
  return {
    ...descriptor,
    target: hostTarget(descriptor.target),
  };
}

type TurnSnapshotOwner = {
  target: HostTarget;
  cwd: string;
  sessionIds: string[];
};

function sessionDescriptor(descriptor: AgentDaemonSessionDescriptor) {
  return {
    ...descriptor,
    target: hostTarget(descriptor.target),
  };
}

export class ConnectorDaemon {
  readonly terminals: ConnectorTerminalManager;
  private readonly providerSnapshots = new AgentProviderSnapshotManager();
  private readonly providerCatalogs = new AgentProviderCatalogManager();
  private readonly workspaceGit = new WorkspaceGitStatusReader();
  private readonly gitWatches = new WorkspaceGitWatches(this.workspaceGit);
  private readonly registry: AgentRuntimeRegistry;
  private readonly subscriptions = new Map<string, SessionSubscription>();
  private readonly captures = new Map<string, TimelineCapture>();
  private readonly publishedSessions = new Map<
    string,
    AgentSessionDirectoryEntry
  >();
  private readonly sessionTails = new Map<string, Promise<void>>();
  /** Sessions whose provider failed its last start. */
  private readonly failedStarts = new Set<string>();
  private readonly activeRequests = new Set<Promise<void>>();
  private readonly shutdownAbort = new AbortController();
  /** Fires the moment stopping begins, before any request is waited for. */
  private readonly stopping = new AbortController();
  private readonly serverCapabilities = new Set<string>();
  private connectionEpoch: string | null = null;
  private accepting = true;
  private storesClosing = false;

  constructor(
    private readonly emit: Emit,
    resolveImages: ResolveImages,
    private readonly journal: ConnectorStateJournal,
    private readonly timelines: ConnectorTimelineStore,
    private readonly fail: (error: Error) => void = () => {},
    private readonly shutdownGraceMs = SHUTDOWN_GRACE_MS,
    private readonly processHost = new ConnectorProcessHost(),
    /** Absent on a connector that itself reaches the server through a link. */
    private readonly machineLinks?: MachineLinks,
  ) {
    this.terminals = new ConnectorTerminalManager(undefined, this.processHost.inspectEnvironment);
    configureProcessSpawner(this.processHost.spawn);
    configureHostEnvironmentResolver(this.processHost.inspectEnvironment);
    configureManagedProcessSpawner(this.processHost.spawnManaged);
    configureTcpTunnelOpener(this.processHost.openTcpTunnel);
    this.registry = new AgentRuntimeRegistry({
      resolveImages,
      loadTranscript: ({ sessionId, providerSessionId }) =>
        this.timelines.readTranscript(sessionId, providerSessionId),
      updateSessionMetadata: async (sessionId, patch) => {
        const { providerModifiedAt, ...metadata } = patch;
        if (patch.launchConfig) {
          await this.journal.updateSessionLaunchConfig(
            sessionId,
            patch.launchConfig,
          );
        }
        this.emit({
          type: "session_metadata",
          sessionId,
          patch: {
            ...metadata,
            ...(providerModifiedAt
              ? { providerModifiedAt: providerModifiedAt.getTime() }
              : {}),
          },
        });
      },
      loadQueuedMessages: (sessionId) => this.journal.sessionQueue(sessionId),
      saveQueuedMessages: (sessionId, messages) =>
        this.journal.saveSessionQueue(sessionId, messages),
      sessionMoved: (sessionId, runtime) => {
        void this.followMovedSession(sessionId, runtime).catch((error) => {
          console.error("[connector] could not follow a moved agent session:", error);
        });
      },
      runtimeExited: (sessionId, runtime) => {
        void this.retireRuntime(sessionId, runtime).catch((error) => {
          console.error(
            `Unable to retire the ${sessionId} session runtime: ${errorMessage(error)}`,
          );
        });
      },
      resolveCatalog: (descriptor) =>
        this.providerCatalogs.getCatalog(descriptor),
      trackTurnChanges: (descriptor) =>
        createAgentTurnChangeTracker(
          descriptor.target,
          descriptor.cwd,
          descriptor.sessionId,
        ),
    });
  }

  handle(command: HostConnectorCommand): Promise<void> {
    if (!this.accepting) return Promise.resolve();
    const operation = this.dispatch(command);
    this.activeRequests.add(operation);
    const remove = () => this.activeRequests.delete(operation);
    void operation.then(remove, remove);
    return operation;
  }

  private async dispatch(command: HostConnectorCommand): Promise<void> {
    if (command.type === "sync") {
      await this.beginConnection(
        command.connectionEpoch,
        command.activeSessionIds,
        command.serverInfo?.capabilities ?? [],
      );
      return;
    }
    const startedAt = Date.now();
    try {
      const data = await this.handleRequest(command.request);
      this.emit({
        type: "response",
        requestId: command.requestId,
        success: true,
        data,
      });
    } catch (error) {
      this.emit({
        type: "response",
        requestId: command.requestId,
        success: false,
        error: errorMessage(error),
        ...(error instanceof HostConnectorRequestError && error.code
          ? { code: error.code }
          : {}),
      });
    } finally {
      const elapsedMs = Date.now() - startedAt;
      if (elapsedMs >= 250) {
        console.info(
          `[connector:timing] request type=${command.request.type} elapsed_ms=${elapsedMs}`,
        );
      }
    }
  }

  async stop(): Promise<void> {
    this.accepting = false;
    this.stopping.abort();
    if (!(await this.waitForActiveRequests(this.shutdownGraceMs))) {
      // The write-ahead command entry is already durable. Unblock the daemon's
      // request wrapper without pretending a provider outcome is known, then
      // stop the provider below. Late provider settlement has no daemon
      // continuation and therefore cannot touch closing stores.
      this.shutdownAbort.abort();
      await this.waitForActiveRequests(this.shutdownGraceMs);
    }
    // From this point on, an accepted request that outlived both grace periods
    // may finish its provider operation, but it must not start another journal
    // or timeline operation. The stores are closed by the client immediately
    // after this method returns.
    this.storesClosing = true;
    this.terminals.stopAll();
    const gitWatchCleanup = this.gitWatches.stop();
    for (const subscription of this.subscriptions.values()) {
      this.closeSubscription(subscription);
    }
    this.subscriptions.clear();
    // Calling finishCapture freezes every observer synchronously before the
    // registry is told to stop, so provider shutdown cannot publish a fake
    // `exited` state into the durable timeline. The asynchronous drains and
    // provider stops then share one final bounded grace period.
    const captureCleanup = Promise.all(
      [...this.captures.keys()].map((sessionId) =>
        this.finishCapture(sessionId, false),
      ),
    ).then(() => undefined);
    const runtimeCleanup = this.registry.stopAll();
    const [captureOutcome, runtimeOutcome] = await Promise.all([
      this.settleWithin(captureCleanup, this.shutdownGraceMs),
      this.settleWithin(runtimeCleanup, this.shutdownGraceMs),
    ]);
    await gitWatchCleanup;
    await this.machineLinks?.stop();
    await this.processHost.stop();
    const failure = [captureOutcome, runtimeOutcome].find(
      (outcome): outcome is PromiseRejectedResult =>
        outcome?.status === "rejected",
    )?.reason;
    if (failure) throw failure;
  }

  private async waitForActiveRequests(milliseconds: number): Promise<boolean> {
    if (this.activeRequests.size === 0) return true;
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<false>((resolve) => {
      timer = setTimeout(() => resolve(false), milliseconds);
      timer.unref();
    });
    const settled = Promise.allSettled([...this.activeRequests]).then(
      () => true as const,
    );
    const result = await Promise.race([settled, timeout]);
    if (timer) clearTimeout(timer);
    return result;
  }

  private async settleWithin(
    operation: Promise<void>,
    milliseconds: number,
  ): Promise<PromiseSettledResult<void> | null> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), milliseconds);
      timer.unref();
    });
    const settled = operation.then<
      PromiseFulfilledResult<void>,
      PromiseRejectedResult
    >(
      (value) => ({ status: "fulfilled", value }),
      (reason) => ({ status: "rejected", reason }),
    );
    const result = await Promise.race([settled, timeout]);
    if (timer) clearTimeout(timer);
    return result;
  }

  private async beginConnection(
    connectionEpoch: string,
    activeSessionIds: string[],
    serverCapabilities: string[],
  ): Promise<void> {
    this.serverCapabilities.clear();
    for (const capability of parseHostConnectorCapabilities(
      serverCapabilities.join(","),
    )) {
      this.serverCapabilities.add(capability);
    }
    if (this.connectionEpoch !== connectionEpoch) {
      this.connectionEpoch = connectionEpoch;
      this.publishedSessions.clear();
      // The new server connection re-establishes the watches it still needs.
      this.gitWatches.unwatchAll();
      for (const subscription of this.subscriptions.values()) {
        this.closeSubscription(subscription);
      }
      this.subscriptions.clear();
    }
    const active = new Set(activeSessionIds);
    const removed = this.journal
      .sessionIds()
      .filter((sessionId) => !active.has(sessionId));
    const snapshots = this.turnSnapshotOwners(removed);
    await Promise.all(
      removed.map((sessionId) => this.registry.stopSession(sessionId)),
    );
    this.assertAccepting();
    await Promise.all(
      removed.map((sessionId) => this.finishCapture(sessionId, true)),
    );
    this.assertAccepting();
    await this.journal.retainSessions(active);
    void this.removeTurnSnapshots(snapshots);
    this.publishSessionDirectory(active);
  }

  /** Where each session's turn snapshots live, read before its record goes. */
  private turnSnapshotOwners(sessionIds: readonly string[]): TurnSnapshotOwner[] {
    const owners = new Map<string, TurnSnapshotOwner>();
    for (const sessionId of sessionIds) {
      const descriptor = this.journal.sessionDescriptor(sessionId);
      if (!descriptor) continue;
      const key = JSON.stringify([descriptor.target, descriptor.cwd]);
      const owner = owners.get(key) ?? {
        target: hostTarget(descriptor.target),
        cwd: descriptor.cwd,
        sessionIds: [],
      };
      owner.sessionIds.push(sessionId);
      owners.set(key, owner);
    }
    return [...owners.values()];
  }

  /** Deleted sessions leave no snapshots in their repositories. Best effort. */
  private async removeTurnSnapshots(
    owners: readonly TurnSnapshotOwner[],
  ): Promise<void> {
    for (const owner of owners) {
      try {
        await deleteAgentTurnSnapshots(owner.target, owner.cwd, owner.sessionIds);
      } catch {
        // The machine or the folder may already be gone.
      }
    }
  }

  private requireMachineLinks(): MachineLinks {
    if (!this.machineLinks) {
      throw new Error("This Host Connector cannot link other machines.");
    }
    return this.machineLinks;
  }

  private async handleRequest(request: AgentDaemonRequest): Promise<unknown> {
    switch (request.type) {
      case "list_ssh_hosts":
        return listSshHosts();
      case "install_connector":
        return installConnectorOverSsh(request);
      case "link_machine":
        return this.requireMachineLinks().link(request);
      case "set_machine_links":
        this.requireMachineLinks().set(request.sshAliases);
        return {};
      case "unlink_machine":
        await this.requireMachineLinks().unlink(
          request.sshAlias,
          request.uninstall,
          request.connectorId,
        );
        return {};
      case "update_connector":
        return runSelfUpdate(
          request.version,
          CONNECTOR_VERSION,
          process.env,
          this.stopping.signal,
        );
      case "provider_snapshot":
        if (request.refresh) this.processHost.refreshEnvironment(request.target.transport === "local"
          ? { transport: "local" }
          : { transport: "ssh", alias: request.target.sshAlias });
        return this.providerSnapshots.getSnapshot(request.target, {
          refresh: request.refresh,
        });
      case "probe":
        return agentProviderAdapter(request.draft.provider).probeConnection(
          request.draft,
        );
      case "list_sessions": {
        const workspace = workspaceDescriptor(request.workspace);
        return agentProviderAdapter(workspace.provider).listWorkspaceSessions(
          workspace.target,
          workspace.executable,
          workspace.cwd,
        );
      }
      case "get_catalog": {
        const workspace = workspaceDescriptor(request.workspace);
        return this.providerCatalogs.getCatalog(workspace);
      }
      case "list_directories":
        return listAgentDirectories(hostTarget(request.target), request.path);
      case "probe_workspace":
        return probeAgentWorkspace(hostTarget(request.target), request.path);
      case "git_status": {
        const target = hostTarget(request.target);
        return (
          this.gitWatches.current(target, request.path) ??
          this.workspaceGit.read(target, request.path)
        );
      }
      case "watch_git_status": {
        const { watchId } = request;
        return this.gitWatches.watch(
          watchId,
          hostTarget(request.target),
          request.path,
          (status, revision) => {
            if (!this.serverCapabilities.has("workspace-git-watch-v1")) return;
            this.emit({ type: "workspace_git_status", watchId, revision, status });
          },
        );
      }
      case "unwatch_git_status":
        this.gitWatches.unwatch(request.watchId);
        return { watching: false };
      case "list_git_branches":
        return listAgentWorkspaceGitBranches(
          hostTarget(request.target),
          request.path,
        );
      case "switch_git_branch":
        return switchAgentWorkspaceGitBranch(
          hostTarget(request.target),
          request.path,
          {
            branch: request.branch,
            stash: request.stash,
            busyPaths: this.busySessionPaths(request.target),
          },
        );
      case "create_git_worktree":
        return createAgentWorkspaceGitWorktree(
          hostTarget(request.target),
          request.path,
          { base: request.base, branch: request.branch },
        );
      case "inspect_git_worktree":
        return inspectAgentWorkspaceGitWorktree(
          hostTarget(request.target),
          request.path,
        );
      case "remove_git_worktree":
        return removeAgentWorkspaceGitWorktree(
          hostTarget(request.target),
          request.path,
        );
      case "list_workspace_directory":
        return workspaceFilesService.listDirectory(
          hostTarget(request.target),
          request.root,
          request.path,
        );
      case "read_workspace_file":
        return request.images
          ? workspaceFilesService.readFile(
              hostTarget(request.target),
              request.root,
              request.path,
              { images: true },
            )
          : workspaceFilesService.readFile(
              hostTarget(request.target),
              request.root,
              request.path,
            );
      case "read_workspace_file_diff":
        return workspaceFilesService.readFileDiff(
          hostTarget(request.target),
          request.root,
          request.path,
          request.originalPath,
          ...(request.compare && request.compare !== "uncommitted"
            ? [request.compare]
            : []),
        );
      case "list_workspace_changes":
        return workspaceFilesService.listChanges(
          hostTarget(request.target),
          request.root,
          request.compare,
        );
      case "create_session": {
        const workspace = workspaceDescriptor(request.workspace);
        const created = await this.serializeSession(request.sessionId, async () => {
          let result;
          try {
            result = await this.registry.create(
              request.sessionId,
              workspace,
              request.launchConfig,
            );
          } catch (error) {
            this.providerCatalogs.invalidate(workspace);
            throw error;
          }
          await this.assertRuntimeAccepted(request.sessionId);
          await this.journal.recordSession({
            ...request.workspace,
            sessionId: request.sessionId,
            providerSessionId: result.session.providerSessionId,
            providerSessionPath: result.session.providerSessionPath,
            launchConfig: result.launchConfig,
          });
          await this.assertRuntimeAccepted(request.sessionId);
          await this.attachTimeline(
            result.runtime,
            result.session.providerSessionId,
            result.session.providerSessionPath,
          );
          await this.assertRuntimeAccepted(request.sessionId);
          return result;
        });
        this.assertAccepting();
        const sync = await this.timelines.sync(request.sessionId);
        return {
          session: created.session,
          launchConfig: created.launchConfig,
          snapshot: sync.reset ? sync.snapshot : created.runtime.snapshot(),
        };
      }
      case "open_session": {
        const stored = await this.storedSessionSync(
          request.session,
          request.after,
          request.stateEvents === true,
        );
        if (stored) return { sync: stored };
        await this.open(request.session);
        this.assertAccepting();
        const sync = await this.timelines.sync(
          request.session.sessionId,
          request.after,
          request.stateEvents === true,
        );
        return { sync };
      }
      case "session_history": {
        await this.open(request.session);
        return this.timelines.history(request.session.sessionId, request.before);
      }
      case "session_search": {
        await this.open(request.session);
        return this.timelines.searchHistory(
          request.session.sessionId,
          request.before,
          request.query,
        );
      }
      case "session_command":
        if (request.command.type === "show_usage") {
          const runtime =
            this.registry.get(request.session.sessionId) ??
            (await this.open(request.session));
          return {
            commandResult: await runtime.command({ type: "show_usage" }),
          };
        }
        return this.runCommand(request);
      case "subscribe_session": {
        const previous = this.subscriptions.get(request.subscriptionId);
        if (previous) {
          this.closeSubscription(previous);
          this.subscriptions.delete(request.subscriptionId);
        }
        const runtime = await this.open(request.session);
        this.assertAccepting();
        const subscriber = (envelope: AgentRuntimeEnvelope) => {
          this.emit({
            type: "session_event",
            subscriptionId: request.subscriptionId,
            sessionId: request.session.sessionId,
            envelope,
          });
        };
        const { sync, unsubscribe } = await this.timelines.subscribe(
          request.session.sessionId,
          request.after,
          subscriber,
          request.stateEvents === true,
        );
        if (!this.accepting) {
          unsubscribe();
          throw new Error("The Host Connector is shutting down.");
        }
        const releaseRuntime = runtime.acquireLease();
        this.subscriptions.set(request.subscriptionId, {
          sessionId: request.session.sessionId,
          unsubscribeTimeline: unsubscribe,
          releaseRuntime,
        });
        if (this.serverCapabilities.has("session-sync-v1")) {
          return { subscribed: true, sync };
        }
        this.emitLegacySync(request.subscriptionId, request.session.sessionId, sync);
        return { subscribed: true };
      }
      case "unsubscribe_session":
        {
          const subscription = this.subscriptions.get(request.subscriptionId);
          if (subscription) this.closeSubscription(subscription);
        }
        this.subscriptions.delete(request.subscriptionId);
        return { subscribed: false };
      case "stop_session": {
        const snapshots = this.turnSnapshotOwners([request.sessionId]);
        await this.registry.stopSession(request.sessionId);
        this.assertAccepting();
        await this.finishCapture(request.sessionId, true);
        this.assertAccepting();
        await this.journal.deleteSession(request.sessionId);
        await this.removeTurnSnapshots(snapshots);
        return { stopped: true };
      }
      case "stop_workspace": {
        this.terminals.stopWorkspace(request.workspaceId);
        const removed = this.journal.sessionIdsForWorkspace(request.workspaceId);
        const snapshots = this.turnSnapshotOwners(removed);
        await this.registry.stopWorkspace(request.workspaceId);
        this.assertAccepting();
        await Promise.all(
          removed.map((sessionId) => this.finishCapture(sessionId, true)),
        );
        this.assertAccepting();
        await this.journal.deleteWorkspace(request.workspaceId);
        // A worktree's snapshots live in its parent repository, so they go
        // before the caller removes the worktree itself.
        await this.removeTurnSnapshots(snapshots);
        return { stopped: true };
      }
      case "stop_connection": {
        this.terminals.stopConnection(request.connectionId);
        const removed = this.journal.sessionIdsForConnection(request.connectionId);
        const snapshots = this.turnSnapshotOwners(removed);
        await this.registry.stopConnection(request.connectionId);
        this.assertAccepting();
        await Promise.all(
          removed.map((sessionId) => this.finishCapture(sessionId, true)),
        );
        this.assertAccepting();
        await this.journal.deleteConnection(request.connectionId);
        void this.removeTurnSnapshots(snapshots);
        return { stopped: true };
      }
      case "stop_all": {
        this.terminals.stopAll();
        const removed = this.journal.sessionIds();
        const snapshots = this.turnSnapshotOwners(removed);
        await this.registry.stopAll();
        this.assertAccepting();
        await Promise.all(
          removed.map((sessionId) => this.finishCapture(sessionId, true)),
        );
        this.assertAccepting();
        await this.journal.deleteAllSessions();
        void this.removeTurnSnapshots(snapshots);
        return { stopped: true };
      }
    }
  }

  /** Working directories on `target` where an agent turn is in progress or about to start. */
  private busySessionPaths(target: AgentDaemonTarget): string[] {
    const paths = new Set<string>();
    for (const sessionId of this.journal.sessionIds()) {
      const snapshot = this.registry.get(sessionId)?.snapshot();
      if (
        !snapshot ||
        (snapshot.status !== "running" &&
          snapshot.state.isCompacting !== true &&
          !snapshot.pendingInteraction &&
          !snapshot.queuedMessages.length)
      ) {
        continue;
      }
      const descriptor = this.journal.sessionDescriptor(sessionId);
      if (descriptor && sameHost(descriptor.target, target)) {
        paths.add(descriptor.cwd);
      }
    }
    return [...paths];
  }

  private async open(
    descriptor: AgentDaemonSessionDescriptor,
  ): Promise<AgentSessionRuntime> {
    return this.serializeSession(descriptor.sessionId, () =>
      this.openRuntime(descriptor),
    );
  }

  /**
   * Answers an open from the saved timeline when the session's provider is
   * not running, so the transcript does not wait for a process to start. The
   * subscription that follows an open starts the provider. Null when the
   * session has to be opened first.
   */
  private async storedSessionSync(
    descriptor: AgentDaemonSessionDescriptor,
    after: AgentRuntimeCursor | undefined,
    stateEvents: boolean,
  ): Promise<AgentSessionSync | null> {
    const { sessionId } = descriptor;
    // A provider that could not start reports why through the open itself.
    if (this.failedStarts.has(sessionId) || this.registry.get(sessionId)) {
      return null;
    }
    const sync = await this.timelines.storedSync(
      sessionId,
      descriptor.providerSessionId,
      after,
      stateEvents,
    );
    // A provider that started meanwhile has newer state than the one read.
    if (!sync || this.registry.get(sessionId)) return null;
    // Nothing else holds the timeline in memory until a provider attaches.
    if (!this.captures.has(sessionId) && !this.hasSubscription(sessionId)) {
      await this.timelines.releaseSession(sessionId);
    }
    return sync;
  }

  private hasSubscription(sessionId: string): boolean {
    for (const subscription of this.subscriptions.values()) {
      if (subscription.sessionId === sessionId) return true;
    }
    return false;
  }

  private async openRuntime(
    descriptor: AgentDaemonSessionDescriptor,
  ): Promise<AgentSessionRuntime> {
    let runtime: AgentSessionRuntime;
    try {
      runtime = await this.registry.getOrStart(sessionDescriptor(descriptor));
    } catch (error) {
      this.failedStarts.add(descriptor.sessionId);
      throw error;
    }
    this.failedStarts.delete(descriptor.sessionId);
    const capture = this.captures.get(descriptor.sessionId);
    // A runtime attached here knows its session best; one that just started
    // may have resumed the copy its provider carried the conversation on in.
    const attached =
      capture?.runtime === runtime ? capture : runtime.movedSession();
    const attachedDescriptor = attached
      ? {
          ...descriptor,
          providerSessionId: attached.providerSessionId,
          providerSessionPath: attached.providerSessionPath,
        }
      : descriptor;
    await this.assertRuntimeAccepted(descriptor.sessionId);
    await this.journal.recordSession(attachedDescriptor);
    await this.assertRuntimeAccepted(descriptor.sessionId);
    await this.attachTimeline(
      runtime,
      attachedDescriptor.providerSessionId,
      attachedDescriptor.providerSessionPath,
    );
    await this.assertRuntimeAccepted(descriptor.sessionId);
    // Repeated on every open until the server asks for the session we hold.
    if (attachedDescriptor.providerSessionId !== descriptor.providerSessionId) {
      this.publishMovedSession(attachedDescriptor);
    }
    return runtime;
  }

  /** A live session's provider moved it to a new id and file mid-run. */
  private async followMovedSession(
    sessionId: string,
    runtime: AgentSessionRuntime,
  ): Promise<void> {
    await this.serializeSession(sessionId, async () => {
      const moved = runtime.movedSession();
      const recorded = this.journal.sessionDescriptor(sessionId);
      const capture = this.captures.get(sessionId);
      // A runtime that is not attached yet reports its move when it attaches.
      if (!moved || !recorded || capture?.runtime !== runtime) return;
      if (capture.providerSessionId === moved.providerSessionId) return;
      const descriptor = { ...recorded, ...moved };
      this.assertStoresAvailable();
      await this.journal.recordSession(descriptor);
      this.assertStoresAvailable();
      // Same conversation and often mid-turn: re-key the timeline in place.
      await this.flushCapture(sessionId);
      await this.timelines.moveSession(sessionId, descriptor.providerSessionId);
      capture.providerSessionId = descriptor.providerSessionId;
      capture.providerSessionPath = descriptor.providerSessionPath;
      this.publishMovedSession(descriptor);
    });
  }

  private publishMovedSession(
    descriptor: Pick<
      AgentDaemonSessionDescriptor,
      "sessionId" | "providerSessionId" | "providerSessionPath"
    >,
  ): void {
    if (!this.serverCapabilities.has("session-move-v1")) return;
    this.emit({
      type: "session_metadata",
      sessionId: descriptor.sessionId,
      patch: {
        providerSessionId: descriptor.providerSessionId,
        providerSessionPath: descriptor.providerSessionPath,
      },
    });
  }

  private async runCommand(
    request: Extract<AgentDaemonRequest, { type: "session_command" }>,
  ): Promise<unknown> {
    return this.serializeSession(request.session.sessionId, async () => {
      const fingerprint = commandFingerprint(request);
      const begun = await this.journal.beginCommand(
        request.commandId,
        request.session.sessionId,
        fingerprint,
      );
      if (begun.status === "completed") {
        if (begun.result.success) return begun.result.data;
        throw new Error(begun.result.error);
      }
      if (begun.status === "pending") {
        throw unknownCommandOutcome();
      }
      let attemptedProviderAction = false;
      try {
        let runtime = await this.openRuntime(request.session);
        const normalized = runtime.normalizeCommand(request.command);
        if (normalized.type === "reload_history") {
          const snapshot = runtime.snapshot();
          if (
            snapshot.status === "running" ||
            snapshot.state.isCompacting === true ||
            snapshot.pendingInteraction ||
            snapshot.queuedMessages.length
          ) {
            throw new Error(
              "Finish or stop the current turn and clear queued messages before reloading history.",
            );
          }
          attemptedProviderAction = true;
          runtime = await this.restartRuntime(request.session, true);
        }
        attemptedProviderAction = true;
        if (normalized.type === "abort") {
          try {
            await this.awaitProviderAction(runtime.command(normalized));
          } catch (error) {
            // A provider that cannot complete an abort would otherwise leave
            // the turn running, so restart it on the same native session.
            if (runtime.snapshot().status !== "running") throw error;
            runtime = await this.restartRuntime(request.session, false);
          }
        }
        const data =
          normalized.type === "rewind" || normalized.type === "edit_message"
            ? {
                sessionChange: await this.awaitProviderAction(
                  this.registry.changeSessionHistory(runtime, normalized),
                ),
              }
            : await this.awaitProviderAction(
                normalized.type === "reload_history" || normalized.type === "abort"
                  ? Promise.resolve()
                  : runtime.command(normalized, request.clientMessageId),
              ).then((commandResult) => ({
                ...(normalized.type === "fork_message" ||
                normalized.type === "show_usage" ||
                isAgentProviderNotice(commandResult)
                  ? { commandResult }
                  : {}),
                snapshot: {
                  queuedMessages: runtime.snapshot().queuedMessages,
                },
              }));
        if ("sessionChange" in data && data.sessionChange.replacesCurrentSession) {
          const descriptor = {
            ...request.session,
            providerSessionId: data.sessionChange.session.providerSessionId,
            providerSessionPath: data.sessionChange.session.providerSessionPath,
          };
          this.assertStoresAvailable();
          await this.journal.recordSession(descriptor);
          this.assertStoresAvailable();
          await this.attachTimeline(
            runtime,
            descriptor.providerSessionId,
            descriptor.providerSessionPath,
            normalized.type === "rewind" && normalized.mode !== "files",
          );
        }
        this.assertStoresAvailable();
        await this.flushCapture(request.session.sessionId);
        this.assertStoresAvailable();
        await this.journal.flush();
        this.assertStoresAvailable();
        await this.journal.completeCommand(
          request.commandId,
          request.session.sessionId,
          fingerprint,
          { success: true, data: data ?? null },
        );
        return data;
      } catch (error) {
        if (this.storesClosing) {
          if (!attemptedProviderAction) throw error;
          throw unknownCommandOutcome(error);
        }
        await this.flushCapture(request.session.sessionId).catch(() => {});
        if (this.storesClosing) {
          if (!attemptedProviderAction) throw error;
          throw unknownCommandOutcome(error);
        }
        await this.journal.flush().catch(() => {});
        if (this.storesClosing) {
          if (!attemptedProviderAction) throw error;
          throw unknownCommandOutcome(error);
        }
        if (!attemptedProviderAction) {
          const result = { success: false, error: errorMessage(error) } as const;
          await this.journal.completeCommand(
            request.commandId,
            request.session.sessionId,
            fingerprint,
            result,
          );
          throw error;
        }
        throw unknownCommandOutcome(error);
      }
    });
  }

  private awaitProviderAction<T>(operation: Promise<T>): Promise<T> {
    const signal = this.shutdownAbort.signal;
    if (signal.aborted) return Promise.reject(new Error("Connector shutdown."));
    return new Promise<T>((resolve, reject) => {
      const aborted = () => {
        cleanup();
        reject(new Error("Connector shutdown interrupted the command."));
      };
      const cleanup = () => signal.removeEventListener("abort", aborted);
      signal.addEventListener("abort", aborted, { once: true });
      void operation.then(
        (value) => {
          cleanup();
          resolve(value);
        },
        (error) => {
          cleanup();
          reject(error);
        },
      );
    });
  }

  private assertAccepting(): void {
    if (!this.accepting) {
      throw new Error("The Host Connector is shutting down.");
    }
  }

  private assertStoresAvailable(): void {
    if (this.storesClosing) {
      throw new Error("The Host Connector stores are shutting down.");
    }
  }

  /** Replace a session's provider process, resuming its native session. */
  private async restartRuntime(
    session: AgentDaemonSessionDescriptor,
    reloadHistory: boolean,
  ): Promise<AgentSessionRuntime> {
    const capture = this.captures.get(session.sessionId)!;
    const descriptor = {
      ...session,
      providerSessionId: capture.providerSessionId,
      providerSessionPath: capture.providerSessionPath,
    };
    await this.finishCapture(descriptor.sessionId, false);
    this.assertAccepting();
    await this.awaitProviderAction(this.registry.stopSession(descriptor.sessionId));
    this.assertAccepting();
    const runtime = await this.registry.getOrStart(sessionDescriptor(descriptor), {
      hydrateHistory: reloadHistory,
    });
    await this.assertRuntimeAccepted(descriptor.sessionId);
    // The new process may itself have resumed a copy the provider moved to.
    const attached = { ...descriptor, ...runtime.movedSession() };
    if (attached.providerSessionId !== descriptor.providerSessionId) {
      await this.journal.recordSession(attached);
    }
    await this.attachTimeline(
      runtime,
      attached.providerSessionId,
      attached.providerSessionPath,
      reloadHistory,
    );
    if (attached.providerSessionId !== session.providerSessionId) {
      this.publishMovedSession(attached);
    }
    return runtime;
  }

  private async assertRuntimeAccepted(sessionId: string): Promise<void> {
    if (this.accepting) return;
    await this.registry.stopSession(sessionId);
    throw new Error("The Host Connector is shutting down.");
  }

  private async attachTimeline(
    runtime: AgentSessionRuntime,
    providerSessionId: string,
    providerSessionPath: string,
    replaceHistory = false,
  ): Promise<void> {
    const sessionId = runtime.dbSessionId;
    const existing = this.captures.get(sessionId);
    if (existing?.runtime === runtime) {
      await this.flushCapture(sessionId);
      if (replaceHistory || existing.providerSessionId !== providerSessionId) {
        await this.timelines.openSession(
          sessionId,
          providerSessionId,
          runtime.snapshot(),
          replaceHistory,
        );
        existing.providerSessionId = providerSessionId;
        existing.providerSessionPath = providerSessionPath;
      }
      return;
    }
    if (existing) await this.finishCapture(sessionId, false);

    const capture: TimelineCapture = {
      runtime,
      providerSessionId,
      providerSessionPath,
      ready: Promise.resolve(),
      initialized: false,
      buffered: [],
      pending: new Set(),
      unsubscribe: () => {},
    };
    capture.unsubscribe = runtime.observe((envelope) => {
      if (!capture.initialized) {
        capture.buffered.push(envelope);
        return;
      }
      this.commitCapturedEnvelope(sessionId, capture, envelope);
    });
    this.captures.set(sessionId, capture);
    capture.ready = this.timelines
      .openSession(sessionId, providerSessionId, runtime.snapshot(), replaceHistory)
      .then(() => undefined);
    try {
      await capture.ready;
      this.assertAccepting();
      capture.initialized = true;
      this.publishSessionStatus(sessionId, runtime);
      for (const envelope of capture.buffered.splice(0)) {
        this.commitCapturedEnvelope(sessionId, capture, envelope);
      }
      await this.flushCapture(sessionId);
      this.assertAccepting();
      for (const subscription of this.subscriptions.values()) {
        if (subscription.sessionId !== sessionId) continue;
        subscription.releaseRuntime();
        subscription.releaseRuntime = runtime.acquireLease();
      }
    } catch (error) {
      capture.unsubscribe();
      if (this.captures.get(sessionId) === capture) {
        this.captures.delete(sessionId);
      }
      throw error;
    }
  }

  private async flushCapture(sessionId: string): Promise<void> {
    const capture = this.captures.get(sessionId);
    if (!capture) return;
    await capture.ready;
    await this.timelines.flush(sessionId);
    await Promise.all(capture.pending);
    if (capture.failure) throw capture.failure;
  }

  private commitCapturedEnvelope(
    sessionId: string,
    capture: TimelineCapture,
    envelope: AgentRuntimeEnvelope,
  ): void {
    let operation: Promise<AgentRuntimeEnvelope | null>;
    try {
      operation = this.timelines.commit(sessionId, envelope).then((committed) => {
        // A state change that adds nothing to the timeline commits nothing,
        // and can still change what the session list shows.
        this.publishSessionStatus(sessionId, capture.runtime);
        return committed;
      });
    } catch (error) {
      this.recordCaptureFailure(sessionId, capture, error);
      return;
    }
    capture.pending.add(operation);
    void operation
      .catch((error) => {
        this.recordCaptureFailure(sessionId, capture, error);
        return null;
      })
      .finally(() => capture.pending.delete(operation));
  }

  /** Publishes list-visible status changes, deduplicated across envelopes. */
  private publishSessionStatus(
    sessionId: string,
    runtime: AgentSessionRuntime,
  ): void {
    const session = { sessionId, ...runtime.directoryStatus() };
    if (sameAgentSessionDirectoryEntry(this.publishedSessions.get(sessionId), session)) {
      return;
    }
    this.publishedSessions.set(sessionId, session);
    this.emit({
      type: "session_update",
      session,
    });
  }

  private publishSessionDirectory(sessionIds: ReadonlySet<string>): void {
    const sessions: AgentSessionDirectoryEntry[] = [...sessionIds].map(
      (sessionId) => {
        const runtime = this.captures.get(sessionId)?.runtime;
        return runtime
          ? { sessionId, ...runtime.directoryStatus() }
          : { sessionId, runtimeStatus: "idle" };
      },
    );
    this.publishedSessions.clear();
    for (const session of sessions) {
      this.publishedSessions.set(session.sessionId, session);
    }
    this.emit({ type: "session_directory", sessions });
  }

  private recordCaptureFailure(
    sessionId: string,
    capture: TimelineCapture,
    error: unknown,
  ): void {
    const failure = error instanceof Error ? error : new Error(String(error));
    if (capture.failure) return;
    capture.failure = failure;
    // A failed fsync means the canonical timeline can no longer advance. Close
    // every affected browser lease immediately instead of leaving a healthy-
    // looking SSE stream parked forever on stale state.
    for (const [subscriptionId, subscription] of this.subscriptions) {
      if (subscription.sessionId !== sessionId) continue;
      this.closeSubscription(subscription);
      this.subscriptions.delete(subscriptionId);
    }
    this.fail(failure);
    console.error(
      `Unable to persist the ${sessionId} session timeline: ${failure.message}`,
    );
  }

  private async finishCapture(
    sessionId: string,
    deleteTimeline: boolean,
  ): Promise<void> {
    const capture = this.captures.get(sessionId);
    let failure: unknown;
    if (capture) {
      // Stop accepting new envelopes before taking the set of pending commits.
      // Otherwise an event can land between flushCapture and unsubscribe.
      capture.unsubscribe();
      try {
        await this.flushCapture(sessionId);
      } catch (error) {
        failure = error;
      }
      if (this.captures.get(sessionId) === capture) {
        this.captures.delete(sessionId);
      }
    }
    if (deleteTimeline) {
      for (const [subscriptionId, subscription] of this.subscriptions) {
        if (subscription.sessionId !== sessionId) continue;
        this.closeSubscription(subscription);
        this.subscriptions.delete(subscriptionId);
      }
    }
    if (deleteTimeline) await this.timelines.deleteSession(sessionId);
    if (failure) throw failure;
  }

  private async retireRuntime(
    sessionId: string,
    runtime: AgentSessionRuntime,
  ): Promise<void> {
    const capture = this.captures.get(sessionId);
    if (!capture || capture.runtime !== runtime) return;
    capture.unsubscribe();
    await this.flushCapture(sessionId);
    if (this.captures.get(sessionId) === capture) {
      this.captures.delete(sessionId);
    }
    await this.timelines.releaseSession(sessionId);
  }

  private closeSubscription(subscription: SessionSubscription): void {
    subscription.unsubscribeTimeline();
    subscription.releaseRuntime();
    if (!this.captures.has(subscription.sessionId)) {
      void this.timelines.releaseSession(subscription.sessionId).catch((error) => {
        const failure = error instanceof Error ? error : new Error(String(error));
        this.fail(failure);
        console.error(
          `Unable to release the ${subscription.sessionId} session timeline: ${failure.message}`,
        );
      });
    }
  }

  private emitLegacySync(
    subscriptionId: string,
    sessionId: string,
    sync: Awaited<ReturnType<ConnectorTimelineStore["sync"]>>,
  ): void {
    if (sync.reset) {
      if (sync.cursor.sequence === 0) return;
      this.emit({
        type: "session_event",
        subscriptionId,
        sessionId,
        envelope: {
          ...sync.cursor,
          type: "snapshot",
          data: sync.snapshot,
        },
      });
      return;
    }
    for (const envelope of sync.events) {
      this.emit({
        type: "session_event",
        subscriptionId,
        sessionId,
        envelope,
      });
    }
  }

  private serializeSession<T>(
    sessionId: string,
    operation: () => Promise<T>,
  ): Promise<T> {
    const previous = this.sessionTails.get(sessionId) ?? Promise.resolve();
    const result = previous.catch(() => {}).then(operation);
    const tail = result.then(
      () => {},
      () => {},
    );
    this.sessionTails.set(sessionId, tail);
    void tail.finally(() => {
      if (this.sessionTails.get(sessionId) === tail) {
        this.sessionTails.delete(sessionId);
      }
    });
    return result;
  }
}
