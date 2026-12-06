"use client";

import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Folder, Server, Wifi } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  agentProviderMetadata,
  type AgentConnectionListItem,
  type AgentDiscoveryTarget,
  type AgentProviderId,
} from "@overtchat/agent-bridge";
import { AddAgentWorkspaceDialog } from "@/components/settings/connections/AddAgentWorkspaceDialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  agentSetupAgentsForWorkspace,
  agentSetupForWorkspace,
  agentSetupHosts,
  agentSetupWorkspaces,
  recentAgentSetups,
  type AgentSetup,
  type AgentSetupAgent,
} from "@/lib/agents/setups";
import { agentTargetKey } from "@/lib/agents/workspaces";
import {
  agentConnectionListQuery,
  useAgentProviderSnapshot,
} from "@/lib/queries/agentConnections";
import { AgentProviderLogo } from "./AgentSessionStatus";

/** A borderless pill, so the pickers read as settings rather than form fields. */
const PILL =
  "min-w-0 shrink gap-1 border-0 px-2 py-0 text-muted-foreground hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground data-[size=sm]:rounded-full dark:bg-transparent dark:hover:bg-muted/50 [&>svg]:size-3.5 [&>svg]:text-muted-foreground/60";

const POPUP = "w-auto max-w-[min(28rem,calc(100vw-2rem))]";

/** The folder list's last row. Every folder's value is an absolute path. */
const ADD_WORKSPACE = "add-workspace";

/**
 * Switches a new session to another machine, a folder on it, then any agent
 * the machine has. The machine is only offered when there is more than one.
 * Every list is ordered by last use. The folder list ends with adding one.
 */
export function AgentSetupPicker({
  setups: allSetups,
  connections,
  workspaceId,
  provider,
  lockedProvider = null,
  fork = null,
  escalate = false,
  focusWorkspace = false,
  defaultOpenWorkspace = false,
}: {
  setups: AgentSetup[];
  /** What is already attached, for the dialog that adds a folder. */
  connections: AgentConnectionListItem[];
  workspaceId: string;
  provider: AgentProviderId;
  /** Keep this agent and offer only its machines and folders. */
  lockedProvider?: AgentProviderId | null;
  /** The forked conversation to carry along when the setup changes. */
  fork?: string | null;
  /** The draft is a chat escalation, whose agent stays open. */
  escalate?: boolean;
  /** Land on the folder pill, for moving a fork elsewhere. */
  focusWorkspace?: boolean;
  /** Open the folder list, for choosing where an escalation lands. */
  defaultOpenWorkspace?: boolean;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [addingWorkspace, setAddingWorkspace] = useState(false);
  const workspaceTrigger = useRef<HTMLButtonElement>(null);
  const setups = lockedProvider
    ? allSetups.filter((setup) => setup.provider === lockedProvider)
    : allSetups;
  const current = setups.find((setup) => setup.workspaceId === workspaceId);
  // A locked agent needs no detection: it only moves between its own folders.
  const snapshot = useAgentProviderSnapshot(
    lockedProvider ? null : (current?.target ?? null),
  ).data;
  if (!current) return null;
  const hosts = agentSetupHosts(setups);
  const workspaces = agentSetupWorkspaces(setups, current.hostKey);
  const agents = agentSetupAgentsForWorkspace(
    setups,
    current.hostKey,
    current.workspacePath,
    snapshot,
  );
  // The marks the connection settings use: this server, or a machine over SSH.
  const HostIcon = current.transport === "ssh" ? Wifi : Server;

  function open(agent: Pick<AgentSetupAgent, "workspaceId" | "provider"> | undefined) {
    if (
      !agent ||
      (agent.workspaceId === workspaceId && agent.provider === provider)
    ) {
      return;
    }
    void navigate({
      to: "/agents/new",
      search: {
        workspaceId: agent.workspaceId,
        provider: agent.provider,
        fork: fork ?? undefined,
        escalate: escalate ? "1" : undefined,
      },
      replace: true,
    });
  }

  /** Opens the folder just added, with the agent already chosen when it has it. */
  function openAdded(added: { target: AgentDiscoveryTarget; path: string }) {
    // The list reloads before this runs; this render's setups predate the folder.
    const latest = recentAgentSetups(
      queryClient.getQueryData(agentConnectionListQuery.queryKey) ?? [],
      t,
    );
    open(
      agentSetupForWorkspace(
        latest,
        agentTargetKey(added.target),
        added.path,
        provider,
        undefined,
      ),
    );
  }

  return (
    <>
      {hosts.length > 1 && (
        <Select
          value={current.hostKey}
          // A machine opens with the folder and agent last used on it.
          onValueChange={(hostKey) =>
            open(hostKey ? agentSetupWorkspaces(setups, hostKey)[0] : undefined)
          }
        >
          <SelectTrigger
            size="sm"
            aria-label={t("agents.setup.machine")}
            title={t("agents.setup.machine")}
            className={PILL}
          >
            <SelectValue className="min-w-0 gap-1.5">
              {() => (
                <>
                  <HostIcon aria-hidden="true" className="size-3.5 shrink-0" />
                  <span className="truncate">{current.hostLabel}</span>
                </>
              )}
            </SelectValue>
          </SelectTrigger>
          <SelectContent align="start" alignItemWithTrigger={false} className={POPUP}>
            {hosts.map((host) => (
              <SelectItem key={host.hostKey} value={host.hostKey}>
                {host.hostLabel}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      <Select
        value={current.workspacePath}
        defaultOpen={defaultOpenWorkspace}
        // The agent stays if the machine has it; otherwise the folder's last-used agent.
        onValueChange={(path) => {
          if (path === ADD_WORKSPACE) {
            setAddingWorkspace(true);
            return;
          }
          open(
            path
              ? agentSetupForWorkspace(
                  setups,
                  current.hostKey,
                  path,
                  provider,
                  snapshot,
                )
              : undefined,
          );
        }}
      >
        <SelectTrigger
          ref={workspaceTrigger}
          size="sm"
          aria-label={t("agents.setup.workspace")}
          title={t("agents.setup.workspace")}
          className={PILL}
          autoFocus={focusWorkspace}
        >
          <SelectValue className="min-w-0 gap-1.5">
            {() => (
              <>
                <Folder aria-hidden="true" className="size-3.5 shrink-0" />
                <span className="truncate">{current.workspaceName}</span>
              </>
            )}
          </SelectValue>
        </SelectTrigger>
        <SelectContent align="start" alignItemWithTrigger={false} className={POPUP}>
          {workspaces.map((workspace) => (
            <SelectItem key={workspace.workspacePath} value={workspace.workspacePath}>
              <span className="truncate">{workspace.workspaceName}</span>
              {/* Two folders with one name tell apart by path. */}
              {workspaces.some(
                (other) =>
                  other !== workspace && other.workspaceName === workspace.workspaceName,
              ) && (
                <span className="truncate text-muted-foreground">
                  {workspace.workspacePath}
                </span>
              )}
            </SelectItem>
          ))}
          {/* A fork moves only between the folders its agent already has. */}
          {!lockedProvider && (
            <>
              <SelectSeparator />
              {/* No icon: the folders above have none, and the names line up. */}
              <SelectItem value={ADD_WORKSPACE}>
                {t("agents.setup.addWorkspace")}
              </SelectItem>
            </>
          )}
        </SelectContent>
      </Select>
      {!lockedProvider && (
        // Keyed by machine, so the dialog opens on the one selected now.
        <AddAgentWorkspaceDialog
          key={current.hostKey}
          connectorId={current.target.connectorId}
          connections={connections}
          open={addingWorkspace}
          onOpenChange={setAddingWorkspace}
          initialTarget={current.target}
          onAdded={openAdded}
          // The row that opened it is gone by the time it closes.
          finalFocus={workspaceTrigger}
        />
      )}
      {!lockedProvider && (
        <Select
          value={provider}
          onValueChange={(id) => open(agents.find((agent) => agent.provider === id))}
        >
          <SelectTrigger
            size="sm"
            aria-label={t("agents.setup.agent")}
            title={t("agents.setup.agent")}
            className={PILL}
          >
            <SelectValue className="min-w-0 gap-1.5">
              {() => (
                <>
                  <AgentProviderLogo provider={provider} className="opacity-100" />
                  <span className="truncate">
                    {agentProviderMetadata(provider).label}
                  </span>
                </>
              )}
            </SelectValue>
          </SelectTrigger>
          <SelectContent align="start" alignItemWithTrigger={false} className={POPUP}>
            {agents.map((agent) => (
              <SelectItem
                key={agent.provider}
                value={agent.provider}
                disabled={!agent.detected}
              >
                <AgentProviderLogo provider={agent.provider} className="opacity-100" />
                <span className="truncate">
                  {agentProviderMetadata(agent.provider).label}
                </span>
                {!agent.detected && (
                  <span className="truncate text-muted-foreground">
                    {t("agents.setup.notDetected")}
                  </span>
                )}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </>
  );
}
