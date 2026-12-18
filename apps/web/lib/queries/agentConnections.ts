"use client";

import { apiError } from "@overtchat/shared";
import { i18n } from "@overtchat/shared/i18n";
import { useEffect, useSyncExternalStore } from "react";
import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import type {
  AgentConnectionListItem,
  AgentDiscoveryTarget,
  AgentDirectoryListing,
  AgentReadyConnectionProbe,
  AgentProviderCatalog,
  AgentProviderId,
  AgentProviderSnapshot,
  AgentSessionDirectoryEntry,
  AgentSessionLaunchConfig,
  AgentSshHostCandidate,
  AgentWorkspaceGitBaseRef,
  AgentWorkspaceGitWorktree,
  DetectedAgentInstallation,
  HostConnectorInstallStatus,
  HostConnectorListItem,
  HostConnectorPairing,
  HostConnectorPairingRequest,
} from "@overtchat/agent-bridge";
import {
  isAgentSessionDirectoryEntry,
  isAgentWorkspaceGitStatus,
} from "@overtchat/agent-bridge";
import { agentConnectionKeys, agentWorkspaceKeys } from "@/lib/queries/keys";
import {
  agentWorkspaceGitWatchKey,
  clearAgentWorkspaceGitLive,
  setAgentWorkspaceGitLive,
  subscribeAgentWorkspaceGitWatches,
} from "@/lib/queries/agentWorkspaceGitWatch";
import {
  agentConnectionHasRunningSession,
  withAgentSessionDirectory,
} from "@/lib/agents/sidebar";
import { apiUrl } from "@/lib/api-url";
import type { AgentWorkspaceGroup } from "@/lib/agents/workspaces";
import { isAgentNotification } from "@/lib/notifications/agentNotification";
import {
  agentClientId,
  emitAgentStream,
} from "@/lib/notifications/agentStream";

async function responseError(response: Response): Promise<Error> {
  const data = (await response.json().catch(() => null)) as {
    error?: string;
  } | null;
  return apiError(response.status, data, i18n.t("common.errors.requestFailed"));
}

async function fetchAgentConnections(): Promise<AgentConnectionListItem[]> {
  const response = await fetch(apiUrl("/api/agent-connections?includeArchived=1"));
  if (!response.ok) throw await responseError(response);
  const data = (await response.json()) as {
    connections: AgentConnectionListItem[];
  };
  return data.connections;
}

export const agentConnectionListQuery = queryOptions({
  queryKey: agentConnectionKeys.list(),
  queryFn: fetchAgentConnections,
});

export function useAgentConnections() {
  return useQuery({
    ...agentConnectionListQuery,
    refetchInterval: (query) =>
      query.state.data?.some(agentConnectionHasRunningSession)
        ? 2_000
        : false,
  });
}

export function useAgentConnectionSessionDirectory(
  connections: AgentConnectionListItem[],
) {
  const queryClient = useQueryClient();
  const sessionFingerprint = connections
    .flatMap((connection) =>
      connection.workspaces.flatMap((workspace) =>
        workspace.sessions.map((session) => session.id),
      ),
    )
    .sort()
    .join("\n");
  const gitWorkspaces = useSyncExternalStore(
    subscribeAgentWorkspaceGitWatches,
    agentWorkspaceGitWatchKey,
    () => "",
  );
  useEffect(() => {
    if (!sessionFingerprint && !gitWorkspaces) return;
    // The client id lets the server send this page its alerts.
    const source = new EventSource(
      apiUrl(
        `/api/agent-connections/events?client=${encodeURIComponent(agentClientId())}${
          gitWorkspaces ? `&git=${encodeURIComponent(gitWorkspaces)}` : ""
        }`,
      ),
    );
    const parseEvent = (event: Event): unknown => {
      try {
        return JSON.parse((event as MessageEvent<string>).data);
      } catch {
        return null;
      }
    };
    const applySessions = (sessions: AgentSessionDirectoryEntry[]) => {
      queryClient.setQueryData<AgentConnectionListItem[]>(
        agentConnectionKeys.list(),
        (current) =>
          current ? withAgentSessionDirectory(current, sessions) : current,
      );
    };
    const receiveSnapshot = (event: Event) => {
      const value = parseEvent(event);
      if (!value || typeof value !== "object" || Array.isArray(value)) return;
      const sessions = Reflect.get(value, "sessions");
      if (
        !Array.isArray(sessions) ||
        !sessions.every(isAgentSessionDirectoryEntry)
      ) {
        return;
      }
      applySessions(sessions);
    };
    const receiveUpdate = (event: Event) => {
      const value = parseEvent(event);
      if (!isAgentSessionDirectoryEntry(value)) return;
      applySessions([value]);
    };
    const receiveGit = (event: Event) => {
      const value = parseEvent(event);
      if (!value || typeof value !== "object" || Array.isArray(value)) return;
      const workspaceId = Reflect.get(value, "workspaceId");
      if (typeof workspaceId !== "string" || !workspaceId) return;
      const live = Reflect.get(value, "live");
      if (typeof live === "boolean") setAgentWorkspaceGitLive(workspaceId, live);
      const status = Reflect.get(value, "status");
      if (isAgentWorkspaceGitStatus(status)) {
        queryClient.setQueryData(agentWorkspaceKeys.gitStatus(workspaceId), status);
      }
    };
    const receiveNotification = (event: Event) => {
      const value = parseEvent(event);
      if (isAgentNotification(value)) {
        emitAgentStream({ type: "notification", notification: value });
      }
    };
    const opened = () => emitAgentStream({ type: "open" });
    // Pushes may be missed until the reconnected stream confirms them again.
    const interrupted = () => clearAgentWorkspaceGitLive();
    source.addEventListener("snapshot", receiveSnapshot);
    source.addEventListener("update", receiveUpdate);
    source.addEventListener("git", receiveGit);
    source.addEventListener("notification", receiveNotification);
    source.addEventListener("open", opened);
    source.addEventListener("error", interrupted);
    return () => {
      source.removeEventListener("snapshot", receiveSnapshot);
      source.removeEventListener("update", receiveUpdate);
      source.removeEventListener("git", receiveGit);
      source.removeEventListener("notification", receiveNotification);
      source.removeEventListener("open", opened);
      source.removeEventListener("error", interrupted);
      source.close();
      clearAgentWorkspaceGitLive();
    };
  }, [queryClient, sessionFingerprint, gitWorkspaces]);
}

type HostConnectorsResponse = {
  connectors: HostConnectorListItem[];
  installs?: HostConnectorInstallStatus[];
};

function hostConnectorsQuery() {
  return {
    queryKey: agentConnectionKeys.connectors(),
    queryFn: async (): Promise<HostConnectorsResponse> => {
      const response = await fetch(apiUrl("/api/host-connectors"));
      if (!response.ok) throw await responseError(response);
      return (await response.json()) as HostConnectorsResponse;
    },
    // Quicker while something on a machine is in progress.
    refetchInterval: (query: { state: { data?: HostConnectorsResponse } }) =>
      hostConnectorsBusy(query.state.data) ? 1_500 : 5_000,
  };
}

function hostConnectorsBusy(data: HostConnectorsResponse | undefined): boolean {
  if (!data) return false;
  return (
    (data.installs ?? []).some((install) => install.status === "running") ||
    data.connectors.some(
      (connector) =>
        connector.update?.status === "running" ||
        // A linked machine on its way online, reported as connecting or not yet.
        (connector.via != null &&
          !connector.online &&
          connector.via.link?.state !== "down"),
    )
  );
}

export function useUpdateHostConnector() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const response = await fetch(
        apiUrl(`/api/host-connectors/update?id=${encodeURIComponent(id)}`),
        { method: "POST" },
      );
      if (!response.ok) throw await responseError(response);
    },
    onSettled: () =>
      queryClient.invalidateQueries({
        queryKey: agentConnectionKeys.connectors(),
      }),
  });
}

export function useHostConnectors() {
  return useQuery({
    ...hostConnectorsQuery(),
    select: (data) => data.connectors,
  });
}

/** Installs connectors are running on machines they reach over SSH. */
export function useHostConnectorInstalls() {
  return useQuery({
    ...hostConnectorsQuery(),
    select: (data) => data.installs ?? [],
  });
}

export function useCreateHostConnectorPairing() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (
      request: HostConnectorPairingRequest,
    ): Promise<HostConnectorPairing> => {
      const response = await fetch(apiUrl("/api/host-connectors"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(request),
      });
      if (!response.ok) throw await responseError(response);
      return (await response.json()) as HostConnectorPairing;
    },
    // An install the request started shows from the first render.
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: agentConnectionKeys.connectors(),
      }),
  });
}

export function useDeleteHostConnector() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const response = await fetch(
        apiUrl(`/api/host-connectors?id=${encodeURIComponent(id)}`),
        { method: "DELETE" },
      );
      if (!response.ok) throw await responseError(response);
    },
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: agentConnectionKeys.all(),
      }),
  });
}

export function useAgentSshHosts(
  connectorId: string | undefined,
  enabled = true,
) {
  return useQuery({
    queryKey: agentConnectionKeys.sshHosts(connectorId ?? ""),
    queryFn: async (): Promise<AgentSshHostCandidate[]> => {
      const response = await fetch(
        apiUrl(`/api/agent-connections/ssh-hosts?connectorId=${encodeURIComponent(
          connectorId ?? "",
        )}`),
      );
      if (!response.ok) throw await responseError(response);
      return ((await response.json()) as {
        hosts: AgentSshHostCandidate[];
      }).hosts;
    },
    enabled: enabled && Boolean(connectorId),
    retry: false,
  });
}

export function useDetectedAgentInstallations(
  target: AgentDiscoveryTarget | null,
  enabled = true,
) {
  return useQuery({
    queryKey: agentConnectionKeys.discovery(
      target?.connectorId ?? "",
      target?.transport ?? "local",
      target?.transport === "ssh" ? target.sshAlias : "",
    ),
    queryFn: async (): Promise<DetectedAgentInstallation[]> => {
      if (!target) return [];
      const response = await fetch(apiUrl("/api/agent-connections/discover"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(target),
      });
      if (!response.ok) throw await responseError(response);
      return ((await response.json()) as {
        installations: DetectedAgentInstallation[];
      }).installations;
    },
    enabled: enabled && target !== null,
    retry: false,
    staleTime: 30_000,
  });
}

export function useAgentProviderSnapshot(
  target: AgentDiscoveryTarget | null,
  enabled = true,
) {
  return useQuery({
    queryKey: agentConnectionKeys.providerSnapshot(
      target?.connectorId ?? "",
      target?.transport ?? "local",
      target?.transport === "ssh" ? target.sshAlias : "",
    ),
    queryFn: async (): Promise<AgentProviderSnapshot> => {
      if (!target) throw new Error(i18n.t("connections.dialog.validation.missingMachine"));
      const response = await fetch(apiUrl("/api/agent-connections/discover?refresh=0"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(target),
      });
      if (!response.ok) throw await responseError(response);
      return ((await response.json()) as {
        snapshot: AgentProviderSnapshot;
      }).snapshot;
    },
    enabled: enabled && target !== null,
    retry: false,
  });
}

export function useAgentTargetDirectories(
  target: AgentDiscoveryTarget | null,
  path: string,
  enabled = true,
) {
  return useQuery({
    queryKey: agentConnectionKeys.targetDirectories(
      target?.connectorId ?? "",
      target?.transport ?? "local",
      target?.transport === "ssh" ? target.sshAlias : "",
      path,
    ),
    queryFn: async (): Promise<AgentDirectoryListing> => {
      if (!target) throw new Error(i18n.t("connections.dialog.validation.missingMachine"));
      const response = await fetch(apiUrl("/api/agent-connections/directories"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target, ...(path ? { path } : {}) }),
      });
      if (!response.ok) throw await responseError(response);
      return ((await response.json()) as {
        directory: AgentDirectoryListing;
      }).directory;
    },
    enabled: enabled && target !== null,
    retry: false,
  });
}

export type ReconcileAgentWorkspaceInput = {
  target: AgentDiscoveryTarget;
  path: string;
  installations?: DetectedAgentInstallation[];
};

export type AgentWorkspaceReconcileResult = {
  providers: number;
  refreshed: number;
  created: number;
  failures: Array<{ provider: string; message: string }>;
};

export async function reconcileAgentWorkspace({
  target,
  path,
  installations,
}: ReconcileAgentWorkspaceInput): Promise<
  // The folder as the machine resolved it; an older server leaves it out.
  AgentWorkspaceReconcileResult & { path?: string }
> {
  const response = await fetch(apiUrl("/api/agent-workspaces"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      target,
      path,
      ...(installations ? { installations } : {}),
    }),
  });
  if (!response.ok) throw await responseError(response);
  return (
    (await response.json()) as {
      result: AgentWorkspaceReconcileResult & { path?: string };
    }
  ).result;
}

export function useCreateAgentWorkspaceGroup() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: reconcileAgentWorkspace,
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: agentConnectionKeys.list() }),
  });
}

export function useRefreshAllAgentWorkspaces() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (): Promise<AgentWorkspaceReconcileResult> => {
      const response = await fetch(apiUrl("/api/agent-workspaces/sync"), {
        method: "POST",
      });
      if (!response.ok) throw await responseError(response);
      return ((await response.json()) as {
        result: AgentWorkspaceReconcileResult;
      }).result;
    },
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: agentConnectionKeys.list() }),
  });
}

export function useTestAgentConnection() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string): Promise<AgentReadyConnectionProbe> => {
      const response = await fetch(apiUrl(`/api/agent-connections/${id}`), {
        method: "POST",
      });
      if (!response.ok) throw await responseError(response);
      return ((await response.json()) as {
        probe: AgentReadyConnectionProbe;
      }).probe;
    },
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: agentConnectionKeys.list() }),
  });
}

export function useDeleteAgentConnection() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const response = await fetch(apiUrl(`/api/agent-connections/${id}`), {
        method: "DELETE",
      });
      if (!response.ok) throw await responseError(response);
    },
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: agentConnectionKeys.list() }),
  });
}

export function useDeleteAgentWorkspace() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const response = await fetch(apiUrl(`/api/agent-workspaces/${id}`), {
        method: "DELETE",
      });
      if (!response.ok) throw await responseError(response);
    },
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: agentConnectionKeys.list() }),
  });
}

// A sidebar row can represent the same workspace attached to several providers.
export function useDeleteAgentWorkspaceGroup() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (group: AgentWorkspaceGroup) => {
      // Removing an OvertChat worktree deletes it from the host and removes
      // the folder for every agent at once.
      const worktree = group.targets.find(
        ({ workspace }) => workspace.worktreeParentPath,
      );
      if (worktree) {
        const response = await fetch(
          apiUrl(
            `/api/agent-workspaces/${encodeURIComponent(worktree.workspace.id)}/worktree`,
          ),
          { method: "DELETE" },
        );
        if (!response.ok && response.status !== 404) {
          throw await responseError(response);
        }
        return;
      }
      for (const { workspace } of group.targets) {
        const response = await fetch(
          apiUrl(`/api/agent-workspaces/${workspace.id}`),
          {
            method: "DELETE",
          },
        );
        // A retry after a partial removal may encounter an already removed target.
        if (!response.ok && response.status !== 404) {
          throw await responseError(response);
        }
      }
    },
    // Refresh even when only some provider records were removed.
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: agentConnectionKeys.list() }),
  });
}

export function useCreateAgentWorktree(workspaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      base: AgentWorkspaceGitBaseRef;
      branch: string;
    }): Promise<{ worktree: AgentWorkspaceGitWorktree; workspaceId: string }> => {
      const response = await fetch(
        apiUrl(
          `/api/agent-workspaces/${encodeURIComponent(workspaceId)}/worktrees`,
        ),
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(input),
        },
      );
      if (!response.ok) throw await responseError(response);
      return (await response.json()) as {
        worktree: AgentWorkspaceGitWorktree;
        workspaceId: string;
      };
    },
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: agentConnectionKeys.list() }),
  });
}

export function useCreateAgentSession() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      workspaceId,
      provider,
      launchConfig,
    }: {
      workspaceId: string;
      provider: AgentProviderId;
      launchConfig: AgentSessionLaunchConfig;
    }): Promise<string> => {
      const response = await fetch(
        apiUrl(`/api/agent-workspaces/${workspaceId}/sessions`),
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ provider, launchConfig }),
        },
      );
      if (!response.ok) throw await responseError(response);
      const data = (await response.json()) as { session: { id: string } };
      return data.session.id;
    },
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: agentConnectionKeys.list() }),
  });
}

export function useAgentWorkspaceCatalog(
  workspaceId: string | null,
  provider: AgentProviderId | null,
  enabled = true,
) {
  return useQuery({
    queryKey: agentConnectionKeys.catalog(
      workspaceId ?? "",
      provider ?? "",
    ),
    queryFn: async (): Promise<AgentProviderCatalog> => {
      const response = await fetch(
        apiUrl(`/api/agent-workspaces/${workspaceId}/catalog?provider=${encodeURIComponent(provider ?? "")}`),
      );
      if (!response.ok) throw await responseError(response);
      return (await response.json()) as AgentProviderCatalog;
    },
    enabled: enabled && Boolean(workspaceId) && provider !== null,
    staleTime: 30_000,
  });
}
