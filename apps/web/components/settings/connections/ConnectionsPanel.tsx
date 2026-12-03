"use client";

import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Trans, useTranslation } from "react-i18next";
import { AlertDialog } from "@base-ui/react/alert-dialog";
import { Popover } from "@base-ui/react/popover";
import {
  Check,
  Clipboard,
  ExternalLink,
  Folder,
  Info,
  Link2,
  Loader2,
  Plus,
  RefreshCw,
  Server,
  TerminalSquare,
  Trash2,
  Wifi,
} from "lucide-react";
import { BetaBadge } from "@/components/BetaBadge";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import type {
  AgentConnectionListItem,
  HostConnectorListItem,
  HostConnectorPairing,
  HostConnectorPairingRequest,
} from "@overtchat/agent-bridge";
import {
  AGENT_PROVIDERS,
  agentProviderMetadata,
  isWindowsAgentPath,
} from "@overtchat/agent-bridge";
import {
  agentConnectionTarget,
  agentHostLabel,
  groupAgentWorkspaces,
  projectAgentWorkspaceProviders,
  type AgentWorkspaceGroup,
} from "@/lib/agents/workspaces";
import { AGENT_PROVIDER_VISUALS } from "@/lib/agents/providerVisuals";
import {
  useAgentConnections,
  useAgentProviderSnapshot,
  useDeleteHostConnector,
  useUpdateHostConnector,
  useDeleteAgentWorkspaceGroup,
  useCreateHostConnectorPairing,
  useHostConnectorInstalls,
  useHostConnectors,
  useTestAgentConnection,
} from "@/lib/queries/agentConnections";
import { agentConnectionKeys } from "@/lib/queries/keys";
import { motionClasses } from "@/lib/motion";
import { cn } from "@/lib/utils";
import {
  SettingsNotice,
  SettingsPage,
  SettingsPageHeader,
  SettingsSection,
} from "../SettingsRows";
import { AgentWorktreeRemovalDetails } from "@/components/agents/AgentWorktreeRemovalDetails";
import { useAgentWorktreeInspection } from "@/lib/queries/agentWorkspaces";
import { AddAgentWorkspaceDialog } from "./AddAgentWorkspaceDialog";

type PendingDetach =
  | { type: "connector"; connector: HostConnectorListItem }
  | { type: "workspace-group"; group: AgentWorkspaceGroup };

/** A machine a connector reaches over SSH, which has no connector of its own. */
type SshMachine = {
  connectorId: string;
  sshAlias: string;
  /** Runs Windows, going by its workspaces: it cannot have a connector. */
  windows: boolean;
};

/** A pairing command on screen, until the connector it is for connects. */
type ActivePairing = {
  request: HostConnectorPairingRequest;
  /** The machine's name, for the text around the command. */
  name: string | null;
  pairing: HostConnectorPairing;
  /** Connectors that existed when the command was made. */
  knownConnectorIds: string[];
};

const NEW_MACHINE_PAIRING: HostConnectorPairingRequest = { target: "new" };

function connectorPairing(connectorId: string): HostConnectorPairingRequest {
  return { target: "connector", connectorId };
}

/** Asks the connector that reaches the machine to install one there. */
function machinePairing(machine: SshMachine): HostConnectorPairingRequest {
  return {
    target: "machine",
    connectorId: machine.connectorId,
    sshAlias: machine.sshAlias,
    install: true,
  };
}

function pairingKey(request: HostConnectorPairingRequest): string {
  return JSON.stringify([
    request.target,
    request.target === "new" ? "" : request.connectorId,
    request.target === "machine" ? request.sshAlias : "",
  ]);
}

/**
 * The connector a pairing command produced, once it is connected. Pairing
 * comes before the service starts, so a connector can be listed a moment
 * before it is online.
 */
function pairedConnector(
  active: ActivePairing,
  connectors: HostConnectorListItem[],
): HostConnectorListItem | undefined {
  const { request } = active;
  return connectors.find(
    (connector) =>
      connector.online &&
      (request.target === "connector"
        ? connector.id === request.connectorId
        : !active.knownConnectorIds.includes(connector.id)),
  );
}

export function ConnectionsPanel({
  initialAddOpen = false,
}: {
  initialAddOpen?: boolean;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: connections = [], error: listError } = useAgentConnections();
  const { data: connectors = [], error: connectorError } = useHostConnectors();
  const { data: installs = [] } = useHostConnectorInstalls();
  const workspaceGroups = useMemo(
    () => groupAgentWorkspaces(connections),
    [connections],
  );
  const sshMachines = useMemo(() => {
    const machines = new Map<string, SshMachine>();
    for (const { host, workspaces } of connections) {
      if (host.transport !== "ssh" || !host.sshAlias) continue;
      const key = JSON.stringify([host.connectorId, host.sshAlias]);
      machines.set(key, {
        connectorId: host.connectorId,
        sshAlias: host.sshAlias,
        windows:
          machines.get(key)?.windows === true ||
          workspaces.some(({ path }) => isWindowsAgentPath(path)),
      });
    }
    return [...machines.values()];
  }, [connections]);
  const testMutation = useTestAgentConnection();
  const deleteWorkspaceGroupMutation = useDeleteAgentWorkspaceGroup();
  const pairingMutation = useCreateHostConnectorPairing();
  const deleteConnectorMutation = useDeleteHostConnector();
  const updateConnectorMutation = useUpdateHostConnector();
  const [pendingUpdate, setPendingUpdate] =
    useState<HostConnectorListItem | null>(null);
  const [updateError, setUpdateError] = useState("");
  const [addOpen, setAddOpen] = useState(initialAddOpen);
  const [addConnectorId, setAddConnectorId] = useState<string | null>(null);
  const [activePairing, setActivePairing] = useState<ActivePairing | null>(
    null,
  );
  const [lastConnected, setLastConnected] = useState<{ name: string } | null>(
    null,
  );
  const [pairingError, setPairingError] = useState("");
  const [copied, setCopied] = useState<string | null>(null);
  const [pendingDetach, setPendingDetach] = useState<PendingDetach | null>(null);
  const [actionId, setActionId] = useState<string | null>(null);
  const [detachError, setDetachError] = useState("");

  const onlineConnectors = connectors.filter((connector) => connector.online);
  // Workspaces are added on the machine asked for, else the first one online.
  const addConnector =
    // An open dialog stays on its machine, even while that one is away: a
    // poll that finds it offline must not move the dialog to another.
    (addOpen
      ? connectors.find((connector) => connector.id === addConnectorId)
      : undefined) ??
    onlineConnectors.find((connector) => connector.id === addConnectorId) ??
    onlineConnectors[0];
  if (addOpen && addConnector && addConnector.id !== addConnectorId) {
    // An open dialog stays on its machine when one it sets up joins the list.
    setAddConnectorId(addConnector.id);
  }
  const pairing = activePairing;
  const connected = pairing ? pairedConnector(pairing, connectors) : undefined;
  if (connected) {
    // The command leaves the screen once its connector is there, and stays
    // gone if that connector later goes offline.
    setActivePairing(null);
    setLastConnected({ name: connected.name });
  }
  useEffect(() => {
    if (!lastConnected) return;
    toast.success({
      title: t("connections.machines.connected", { name: lastConnected.name }),
    });
    // A machine that got its own connector took its workspaces with it.
    void queryClient.invalidateQueries({ queryKey: agentConnectionKeys.all() });
  }, [lastConnected, queryClient, t]);

  async function testConnection(connection: AgentConnectionListItem) {
    const provider = agentProviderMetadata(connection.provider);
    setActionId(connection.id);
    try {
      const probe = await testMutation.mutateAsync(connection.id);
      toast.success({
        title: t("connections.toast.testSuccessTitle"),
        description: t("connections.toast.testSuccessDescription", {
          provider: provider.label,
          version: probe.version,
          count: probe.models.length,
        }),
      });
    } catch (cause) {
      toast.error({
        title: t("connections.toast.testErrorTitle"),
        description:
          cause instanceof Error
            ? cause.message
            : t("connections.toast.testErrorFallback"),
      });
    } finally {
      setActionId(null);
    }
  }

  async function confirmDetach() {
    if (!pendingDetach) return;
    setDetachError("");
    try {
      if (pendingDetach.type === "connector") {
        await deleteConnectorMutation.mutateAsync(
          pendingDetach.connector.id,
        );
        setActivePairing(null);
        toast.success({ title: t("connections.toast.connectorRemoved") });
      } else {
        await deleteWorkspaceGroupMutation.mutateAsync(pendingDetach.group);
        toast.success({
          title: t("connections.toast.workspaceRemoved"),
          description: pendingDetach.group.name,
        });
      }
      setPendingDetach(null);
    } catch (cause) {
      setDetachError(
        cause instanceof Error
          ? cause.message
          : t("connections.toast.detachErrorFallback"),
      );
    }
  }

  async function confirmUpdate() {
    if (!pendingUpdate) return;
    setUpdateError("");
    try {
      await updateConnectorMutation.mutateAsync(pendingUpdate.id);
      setPendingUpdate(null);
    } catch (cause) {
      setUpdateError(
        cause instanceof Error
          ? cause.message
          : t("connections.host.updateErrorFallback"),
      );
    }
  }

  const detaching =
    deleteWorkspaceGroupMutation.isPending ||
    deleteConnectorMutation.isPending;

  async function createPairing(
    request: HostConnectorPairingRequest,
    name: string | null,
  ) {
    setPairingError("");
    try {
      const created = await pairingMutation.mutateAsync(request);
      setActivePairing({
        request,
        name,
        pairing: created,
        knownConnectorIds: connectors.map((connector) => connector.id),
      });
      setCopied(null);
    } catch (cause) {
      // The usual cause is a server-side address problem, which the operator
      // needs to read in full rather than catch in a toast.
      setPairingError(
        cause instanceof Error
          ? cause.message
          : t("connections.host.pairingErrorFallback"),
      );
    }
  }

  async function copyCommand(id: string, command: string) {
    await navigator.clipboard.writeText(command);
    setCopied(id);
  }

  function openAddWorkspace(connectorId: string | null) {
    setAddConnectorId(connectorId);
    setAddOpen(true);
  }

  const pendingWorktree =
    pendingDetach?.type === "workspace-group"
      ? (pendingDetach.group.targets.find(
          ({ workspace }) => workspace.worktreeParentPath,
        )?.workspace ?? null)
      : null;
  // Removal waits until the dialog can say what would be lost.
  const worktreeInspection = useAgentWorktreeInspection(pendingWorktree?.id ?? "");

  function setAddDialogOpen(open: boolean) {
    setAddOpen(open);
    if (!open && initialAddOpen) {
      void navigate({ to: "/settings/connections", replace: true, resetScroll: false });
    }
  }

  return (
    <SettingsPage>
      <SettingsPageHeader
        title={
          <span className="inline-flex items-center gap-2">
            {t("connections.page.title")}
            <BetaBadge className="text-[10px]" />
          </span>
        }
        description={
          <span className="inline-flex flex-wrap items-center gap-2">
            <span>{t("connections.page.description")}</span>
            <span
              className="inline-flex items-center gap-1"
              aria-label={t("connections.page.supportedAgentsLabel", {
                providers: Object.values(AGENT_PROVIDERS)
                  .map((provider) => provider.label)
                  .join(", "),
              })}
            >
              {Object.values(AGENT_PROVIDERS).map((provider) => {
                const visual = AGENT_PROVIDER_VISUALS[provider.id];
                return (
                  <span
                    key={provider.id}
                    className={cn(
                      "flex size-6 items-center justify-center rounded-md border bg-background",
                      visual.darkSurface && "bg-zinc-950",
                    )}
                    title={provider.label}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={visual.icon}
                      alt=""
                      className="size-4 object-contain"
                    />
                  </span>
                );
              })}
            </span>
          </span>
        }
        action={
          onlineConnectors.length > 0 && workspaceGroups.length > 0 ? (
            <Button size="sm" onClick={() => openAddWorkspace(null)}>
              <Plus /> {t("connections.page.addWorkspace")}
            </Button>
          ) : undefined
        }
      />

      <SettingsSection
        title={
          connectors.length > 1 || sshMachines.length > 0
            ? t("connections.machines.title")
            : t("connections.host.title")
        }
        description={
          connectors.length > 1
            ? t("connections.machines.summary", {
                count: connectors.length,
                online: onlineConnectors.length,
              })
            : connectors[0]
              ? connectors[0].online
                ? t("connections.host.statusOnline", {
                    name: connectors[0].name,
                  })
                : t("connections.host.statusOffline", {
                    name: connectors[0].name,
                  })
              : t("connections.host.notSetUp")
        }
        action={
          connectors.length > 0 ? (
            <Button
              variant="outline"
              size="sm"
              disabled={pairingMutation.isPending}
              onClick={() => void createPairing(NEW_MACHINE_PAIRING, null)}
            >
              <Plus /> {t("connections.machines.addMachine")}
            </Button>
          ) : undefined
        }
      >
        {connectorError ? (
          <SettingsNotice tone="error" className="py-6">
            {connectorError instanceof Error
              ? connectorError.message
              : t("connections.host.loadError")}
          </SettingsNotice>
        ) : connectors.length > 0 ? (
          connectors.map((connector) => {
            const request = connectorPairing(connector.id);
            // The machine whose connector carries this one's traffic.
            const linkedThrough = connector.via
              ? (connectors.find(({ id }) => id === connector.via!.connectorId)
                  ?.name ?? t("connections.hosts.thisServer"))
              : null;
            const link = connector.via?.link ?? null;
            const updating = connector.update?.status === "running";
            return (
              <div key={connector.id}>
                <div className="flex flex-wrap items-center gap-3 px-4 py-4">
                  {/* As wide as the icon of a machine reached over SSH. */}
                  <span
                    className="flex size-3.5 shrink-0 items-center justify-center"
                    aria-hidden
                  >
                    <span
                      className={cn(
                        "size-2 rounded-full",
                        connector.online
                          ? "bg-emerald-500"
                          : "bg-muted-foreground",
                      )}
                    />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">
                      {connector.name}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {connector.version
                        ? t("connections.host.subtitleWithVersion", {
                            version: connector.version,
                          })
                        : t("connections.host.subtitle")}
                      {connector.managed && connectors.length > 1 && (
                        <> · {t("connections.machines.managed")}</>
                      )}
                      {linkedThrough && (
                        <>
                          {" · "}
                          {!connector.online && link?.state === "connecting"
                            ? t("connections.machines.linkConnecting", {
                                name: linkedThrough,
                              })
                            : t("connections.machines.linkedThrough", {
                                name: linkedThrough,
                              })}
                        </>
                      )}
                    </p>
                  </div>
                  {connector.online && connectors.length > 1 && (
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => openAddWorkspace(connector.id)}
                      aria-label={t("connections.machines.addWorkspaceOn", {
                        name: connector.name,
                      })}
                      title={t("connections.machines.addWorkspaceOn", {
                        name: connector.name,
                      })}
                    >
                      <Plus />
                    </Button>
                  )}
                  {/* A linked machine comes back with its link; it has no command to run. */}
                  {!connector.online && !connector.managed && !connector.via && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={pairingMutation.isPending}
                      onClick={() =>
                        void createPairing(request, connector.name)
                      }
                    >
                      {pairingMutation.isPending ? (
                        <Loader2 className="animate-spin motion-reduce:animate-none" />
                      ) : (
                        <Link2 />
                      )}
                      {t("connections.host.pairAgain")}
                    </Button>
                  )}
                  {!connector.managed && (
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      disabled={deleteConnectorMutation.isPending}
                      onClick={() => {
                        setDetachError("");
                        setPendingDetach({ type: "connector", connector });
                      }}
                      aria-label={t("connections.host.removeConnector")}
                      title={t("connections.host.removeConnector")}
                    >
                      <Trash2 />
                    </Button>
                  )}
                </div>
                {linkedThrough && link?.state === "down" && (
                  <div className="px-4 pb-3">
                    <SettingsNotice
                      tone="error"
                      className="whitespace-pre-wrap break-words text-xs"
                    >
                      {/* One string: an error notice shows nothing else. */}
                      {[
                        t("connections.machines.linkDown", {
                          via: linkedThrough,
                          name: connector.name,
                        }),
                        link.error,
                      ]
                        .filter(Boolean)
                        .join("\n")}
                    </SettingsNotice>
                  </div>
                )}
                {connector.upgrade && (
                  <div className="px-4 pb-4">
                    <div className="flex flex-wrap items-center gap-3">
                      <p className="min-w-0 flex-1 text-sm font-medium">
                        {t("connections.host.upgradeAvailable", {
                          version: connector.upgrade.version,
                        })}
                      </p>
                      {connector.update && (
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={updating || updateConnectorMutation.isPending}
                          onClick={() => {
                            setUpdateError("");
                            setPendingUpdate(connector);
                          }}
                        >
                          {updating && (
                            <Loader2 className="animate-spin motion-reduce:animate-none" />
                          )}
                          {updating
                            ? t("connections.host.updating")
                            : t("connections.host.update")}
                        </Button>
                      )}
                    </div>
                    {connector.update?.status === "failed" && (
                      <SettingsNotice
                        tone="error"
                        className="mt-3 whitespace-pre-wrap break-words text-xs"
                      >
                        {connector.update.error}
                      </SettingsNotice>
                    )}
                    {/* The command is for a connector that cannot update itself, or could not. */}
                    {(!connector.update ||
                      connector.update.status === "failed") && (
                      <>
                        <p className="mb-3 mt-1 text-xs text-muted-foreground">
                          {connector.update
                            ? t("connections.host.updateFailedManual", {
                                name: connector.name,
                              })
                            : t("connections.host.upgradeDescription")}
                        </p>
                        <CommandLine
                          command={connector.upgrade.command}
                          label={t("connections.host.upgradeCommandLabel")}
                          copyLabel={t("connections.host.copyUpgradeCommand")}
                          copied={copied === `upgrade:${connector.id}`}
                          onCopy={() =>
                            void copyCommand(
                              `upgrade:${connector.id}`,
                              connector.upgrade!.command,
                            )
                          }
                        />
                      </>
                    )}
                  </div>
                )}
                {pairing && pairingKey(pairing.request) === pairingKey(request) && (
                  <PairingCommand
                    active={pairing}
                    copied={copied === "pairing"}
                    onCopy={() =>
                      void copyCommand("pairing", pairing.pairing.command)
                    }
                  />
                )}
              </div>
            );
          })
        ) : (
          <div className="flex flex-wrap items-center gap-3 px-4 py-4">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-md border bg-muted/30">
                <Server className="size-4" />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-medium">
                  {t("connections.host.uninstalledTitle")}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {t("connections.host.uninstalledDescription")}
                </span>
              </span>
            </div>
            <Button
              variant="outline"
              size="sm"
              disabled={pairingMutation.isPending}
              onClick={() => void createPairing(NEW_MACHINE_PAIRING, null)}
            >
              {pairingMutation.isPending ? (
                <Loader2 className="animate-spin motion-reduce:animate-none" />
              ) : (
                <Link2 />
              )}
              {t("connections.host.pairConnector")}
            </Button>
          </div>
        )}
        {!connectorError &&
          sshMachines.map((machine) => {
            const request = machinePairing(machine);
            const via = connectors.find(
              (connector) => connector.id === machine.connectorId,
            );
            const command =
              pairing && pairingKey(pairing.request) === pairingKey(request)
                ? pairing
                : null;
            const install = installs.find(
              (candidate) =>
                candidate.connectorId === machine.connectorId &&
                candidate.sshAlias === machine.sshAlias,
            );
            const installing = install?.status === "running";
            // Known from its workspaces, or from the install it refused.
            const unsupported =
              machine.windows || install?.unsupported === true;
            return (
              <div key={pairingKey(request)}>
                <div className="flex flex-wrap items-center gap-3 px-4 py-4">
                  <Wifi
                    className="size-3.5 shrink-0 text-muted-foreground"
                    aria-hidden
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">
                      {machine.sshAlias}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {t("connections.machines.overSsh", {
                        name: via?.name ?? t("connections.hosts.thisServer"),
                      })}
                      {unsupported && (
                        <> · {t("connections.machines.windowsUnsupported")}</>
                      )}
                    </p>
                  </div>
                  {!unsupported && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={pairingMutation.isPending || installing}
                      onClick={() =>
                        void createPairing(request, machine.sshAlias)
                      }
                    >
                      {installing && (
                        <Loader2 className="animate-spin motion-reduce:animate-none" />
                      )}
                      {installing
                        ? t("connections.machines.installing")
                        : t("connections.machines.installConnector")}
                    </Button>
                  )}
                </div>
                {installing ? (
                  <div className="px-4 pb-4">
                    <p className="mb-2 text-sm font-medium">
                      {t("connections.machines.installingTitle", {
                        name: machine.sshAlias,
                      })}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {t("connections.machines.installingDescription", {
                        name: machine.sshAlias,
                      })}
                    </p>
                  </div>
                ) : (
                  <>
                    {/* The row already says why such a machine has none. */}
                    {install?.error && !unsupported && (
                      <div className="px-4 pb-3">
                        <SettingsNotice
                          tone="error"
                          className="whitespace-pre-wrap break-words text-xs"
                        >
                          {install.error}
                        </SettingsNotice>
                      </div>
                    )}
                    {/* No command when no address of the server suits the
                        machine, or the machine cannot have a connector. */}
                    {command &&
                      command.pairing.command &&
                      !unsupported && (
                      <PairingCommand
                        active={command}
                        installFailed={Boolean(install?.error)}
                        copied={copied === "pairing"}
                        onCopy={() =>
                          void copyCommand("pairing", command.pairing.command)
                        }
                      />
                    )}
                  </>
                )}
              </div>
            );
          })}
        {pairingError && (
          <SettingsNotice tone="error" className="px-4 py-3 text-xs">
            {pairingError}
          </SettingsNotice>
        )}
        {pairing?.request.target === "new" && (
          <PairingCommand
            active={pairing}
            copied={copied === "pairing"}
            onCopy={() => void copyCommand("pairing", pairing.pairing.command)}
          />
        )}
      </SettingsSection>

      {connectors.length > 0 && (
        <SettingsSection
          title={t("connections.workspaces.title")}
          description={
            workspaceGroups.length > 0
              ? t("connections.workspaces.available", {
                  count: workspaceGroups.length,
                })
              : undefined
          }
        >
          {listError ? (
            <SettingsNotice tone="error" className="py-6">
              {listError instanceof Error
                ? listError.message
                : t("connections.workspaces.loadError")}
            </SettingsNotice>
          ) : workspaceGroups.length === 0 ? (
            <div className="px-4 py-10 text-center">
              <Folder className="mx-auto size-5 text-muted-foreground" />
              <p className="mt-3 text-sm text-muted-foreground">
                {t("connections.workspaces.empty")}
              </p>
              {onlineConnectors.length > 0 && (
                <Button
                  size="sm"
                  className="mt-4"
                  onClick={() => openAddWorkspace(null)}
                >
                  <Plus /> {t("connections.page.addWorkspace")}
                </Button>
              )}
            </div>
          ) : (
            workspaceGroups.map((group) => (
              <WorkspaceGroupRow
                key={group.key}
                group={group}
                actionId={actionId}
                onTest={(connection) => void testConnection(connection)}
                onRemoveWorkspace={() => {
                  setDetachError("");
                  setPendingDetach({
                    type: "workspace-group",
                    group,
                  });
                }}
              />
            ))
          )}
        </SettingsSection>
      )}

      {addConnector && (
        <AddAgentWorkspaceDialog
          // Keyed by machine, so the dialog opens on the one asked for.
          key={addConnector.id}
          connectorId={addConnector.id}
          localName={addConnector.managed ? undefined : addConnector.name}
          connections={connections}
          open={addOpen}
          onOpenChange={setAddDialogOpen}
        />
      )}

      <AlertDialog.Root
        open={pendingDetach !== null}
        onOpenChange={(next) => {
          if (!next && !detaching) {
            setPendingDetach(null);
            setDetachError("");
          }
        }}
      >
        <AlertDialog.Portal>
          <AlertDialog.Backdrop
            className={cn("fixed inset-0 z-40 bg-black/40", motionClasses.overlay)}
          />
          <AlertDialog.Popup
            className={cn(
              "fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl border bg-card p-6 text-card-foreground shadow-lg outline-none",
              motionClasses.dialog,
            )}
          >
            <AlertDialog.Title className="text-base font-semibold tracking-tight">
              {pendingDetach?.type === "workspace-group"
                ? pendingWorktree
                  ? t("connections.detachDialog.removeWorktreeTitle")
                  : t("connections.detachDialog.removeWorkspaceTitle")
                : t("connections.detachDialog.removeConnectorTitle")}
            </AlertDialog.Title>
            <AlertDialog.Description className="mt-2 text-sm text-muted-foreground">
              {pendingDetach?.type === "connector" ? (
                <Trans
                  i18nKey={
                    // Only the connector that links the machine can take its
                    // connector off it, and only while it reaches it.
                    pendingDetach.connector.via &&
                    pendingDetach.connector.via.link?.state !== "down" &&
                    connectors.find(
                      ({ id }) =>
                        id === pendingDetach.connector.via?.connectorId,
                    )?.online
                      ? "connections.detachDialog.linkedConnectorDescription"
                      : "connections.detachDialog.connectorDescription"
                  }
                  values={{ name: pendingDetach.connector.name }}
                  components={{
                    name: <span className="font-medium text-foreground" />,
                  }}
                />
              ) : pendingWorktree && pendingDetach?.type === "workspace-group" ? (
                <AgentWorktreeRemovalDetails
                  workspaceId={pendingWorktree.id}
                  name={pendingDetach.group.name}
                />
              ) : pendingDetach?.type === "workspace-group" ? (
                <Trans
                  i18nKey="connections.detachDialog.workspaceDescription"
                  values={{ name: pendingDetach.group.name }}
                  components={{
                    name: <span className="font-medium text-foreground" />,
                  }}
                />
              ) : null}
            </AlertDialog.Description>
            {detachError && (
              <SettingsNotice tone="error" className="mt-3 text-xs">
                {detachError}
              </SettingsNotice>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <AlertDialog.Close
                render={
                  <Button variant="ghost" size="sm" disabled={detaching} />
                }
              >
                {t("common.actions.cancel")}
              </AlertDialog.Close>
              <Button
                variant="destructive"
                size="sm"
                disabled={detaching || worktreeInspection.isLoading}
                onClick={() => void confirmDetach()}
              >
                {detaching && (
                  <Loader2 className="animate-spin motion-reduce:animate-none" />
                )}
                {t("common.actions.remove")}
              </Button>
            </div>
          </AlertDialog.Popup>
        </AlertDialog.Portal>
      </AlertDialog.Root>

      <AlertDialog.Root
        open={pendingUpdate !== null}
        onOpenChange={(next) => {
          if (!next && !updateConnectorMutation.isPending) {
            setPendingUpdate(null);
            setUpdateError("");
          }
        }}
      >
        <AlertDialog.Portal>
          <AlertDialog.Backdrop
            className={cn("fixed inset-0 z-40 bg-black/40", motionClasses.overlay)}
          />
          <AlertDialog.Popup
            className={cn(
              "fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl border bg-card p-6 text-card-foreground shadow-lg outline-none",
              motionClasses.dialog,
            )}
          >
            <AlertDialog.Title className="text-base font-semibold tracking-tight">
              {t("connections.host.updateDialogTitle", {
                name: pendingUpdate?.name ?? "",
              })}
            </AlertDialog.Title>
            <AlertDialog.Description className="mt-2 text-sm text-muted-foreground">
              <Trans
                i18nKey="connections.host.updateDialogDescription"
                values={{
                  name: pendingUpdate?.name ?? "",
                  version: pendingUpdate?.upgrade?.version ?? "",
                }}
                components={{
                  name: <span className="font-medium text-foreground" />,
                }}
              />
            </AlertDialog.Description>
            {updateError && (
              <SettingsNotice tone="error" className="mt-3 text-xs">
                {updateError}
              </SettingsNotice>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <AlertDialog.Close
                render={
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={updateConnectorMutation.isPending}
                  />
                }
              >
                {t("common.actions.cancel")}
              </AlertDialog.Close>
              <Button
                size="sm"
                disabled={updateConnectorMutation.isPending}
                onClick={() => void confirmUpdate()}
              >
                {updateConnectorMutation.isPending && (
                  <Loader2 className="animate-spin motion-reduce:animate-none" />
                )}
                {t("connections.host.update")}
              </Button>
            </div>
          </AlertDialog.Popup>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    </SettingsPage>
  );
}

function CommandLine({
  command,
  label,
  copyLabel,
  copied,
  onCopy,
}: {
  command: string;
  label: string;
  copyLabel: string;
  copied: boolean;
  onCopy: () => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <code
        aria-label={label}
        className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap rounded-md bg-muted px-3 py-2 text-xs"
      >
        {command}
      </code>
      <Button
        variant="outline"
        size="icon"
        onClick={onCopy}
        aria-label={copyLabel}
        title={copyLabel}
      >
        {copied ? <Check /> : <Clipboard />}
      </Button>
    </div>
  );
}

/** The command that installs and pairs a connector, and what running it does. */
function PairingCommand({
  active,
  installFailed = false,
  copied,
  onCopy,
}: {
  active: ActivePairing;
  /** Whether the command is what is left after an install over SSH failed. */
  installFailed?: boolean;
  copied: boolean;
  onCopy: () => void;
}) {
  const { t } = useTranslation();
  const { request, name } = active;
  return (
    <div className="px-4 pb-4">
      {!installFailed && (
        <div className="mb-2 flex items-center gap-1">
          <p className="text-sm font-medium">
            {request.target === "machine"
              ? t("connections.machines.installOnMachineTitle", { name })
              : t("connections.host.installTitle")}
          </p>
          <HostConnectorInfo />
        </div>
      )}
      <p className="mb-3 text-xs text-muted-foreground">
        {installFailed
          ? t("connections.machines.installFailedManual", { name })
          : request.target === "machine"
            ? t("connections.machines.installOnMachineDescription", { name })
            : request.target === "connector"
              ? t("connections.machines.pairAgainDescription", { name })
              : t("connections.host.installDescription")}
      </p>
      <CommandLine
        command={active.pairing.command}
        label={t("connections.host.installCommandLabel")}
        copyLabel={t("connections.host.copyInstallCommand")}
        copied={copied}
        onCopy={onCopy}
      />
      <div className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
        <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" />
        {t("connections.host.waitingForConnection")}
      </div>
    </div>
  );
}

function HostConnectorInfo() {
  const { t } = useTranslation();
  return (
    <Popover.Root>
      <Popover.Trigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            className="size-7"
            aria-label={t("connections.host.infoLabel")}
            title={t("connections.host.infoLabel")}
          />
        }
      >
        <Info />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner
          side="bottom"
          align="start"
          sideOffset={6}
          collisionPadding={8}
          className="z-50"
        >
          <Popover.Popup
            className={cn(
              "w-72 max-w-[calc(100vw-1rem)] rounded-lg border bg-popover p-3 text-xs leading-5 text-popover-foreground shadow-md outline-none",
              motionClasses.popup,
            )}
          >
            <Popover.Title className="font-medium text-foreground">
              {t("connections.host.infoTitle")}
            </Popover.Title>
            <p className="mt-1 text-muted-foreground">
              {t("connections.host.infoDescription")}
            </p>
            <a
              href="https://github.com/yoloyash/overtchat/blob/main/scripts/install-connector.sh"
              target="_blank"
              rel="noopener noreferrer"
              className="mt-2 inline-flex items-center gap-1 font-medium text-foreground underline-offset-4 hover:underline"
            >
              {t("connections.host.viewInstallerSource")}
              <ExternalLink className="size-3" />
            </a>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

function WorkspaceGroupRow({
  group,
  actionId,
  onTest,
  onRemoveWorkspace,
}: {
  group: AgentWorkspaceGroup;
  actionId: string | null;
  onTest: (connection: AgentConnectionListItem) => void;
  onRemoveWorkspace: () => void;
}) {
  const { t } = useTranslation();
  const HostIcon = group.host.transport === "local" ? Server : Wifi;
  const hostDetail =
    group.host.transport === "local"
      ? agentHostLabel(group.host, t)
      : `ssh ${group.host.sshAlias}`;
  const sessionCount = group.sessions.length;
  const providerSnapshot = useAgentProviderSnapshot(
    agentConnectionTarget(group.targets[0]!.connection),
  );
  const providers = projectAgentWorkspaceProviders(
    group,
    providerSnapshot.data,
  );

  return (
    <div className="px-4 py-4">
      <div className="flex min-w-0 items-start gap-3">
        <div className="flex size-8 shrink-0 items-center justify-center rounded-md border bg-muted/30">
          <Folder className="size-4" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <span className="text-sm font-medium">{group.name}</span>
            <span className="text-xs text-muted-foreground">
              {t("connections.workspaces.agentCount", {
                count: providers.length,
              })}
            </span>
          </div>
          <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground" title={group.path}>
            {group.path}
          </p>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <HostIcon className="size-3" /> {hostDetail}
            </span>
            <span>
              {t("connections.workspaces.sessionCount", {
                count: sessionCount,
              })}
            </span>
          </p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={t("connections.workspaces.removeWorkspaceLabel", {
            name: group.name,
          })}
          title={t("connections.workspaces.removeWorkspace")}
          onClick={onRemoveWorkspace}
        >
          <Trash2 />
        </Button>
      </div>

      <div className="mt-4 ml-4 border-l pl-4">
        {providers.map(({ provider: providerId }) => {
          const backing = group.targets.find(
            ({ connection }) => connection.provider === providerId,
          );
          const installation = providerSnapshot.data?.providers.find(
            (entry) =>
              entry.provider === providerId && entry.status === "ready",
          );
          const provider = agentProviderMetadata(providerId);
          const executable =
            installation?.status === "ready"
              ? installation.executable
              : backing?.connection.executable;
          const version =
            installation?.status === "ready"
              ? installation.version
              : backing?.connection.detectedVersion;
          const providerSessionCount = group.sessions.filter(
            (session) => session.provider === providerId,
          ).length;
          return (
            <div
              key={providerId}
              className="flex flex-col gap-2 border-b py-3 first:pt-0 last:border-0 last:pb-0 @xl:flex-row @xl:items-center"
            >
              <TerminalSquare className="size-4 shrink-0 text-muted-foreground" />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <p className="text-sm font-medium">{provider.label}</p>
                  <span className="text-xs text-muted-foreground">
                    {version ?? t("connections.workspaces.notTested")}
                  </span>
                </div>
                <p className="truncate font-mono text-xs text-muted-foreground" title={executable}>
                  {executable}
                </p>
              </div>
              <span className="text-xs text-muted-foreground">
                {t("connections.workspaces.sessionCount", {
                  count: providerSessionCount,
                })}
              </span>
              {backing && (
                <div className="flex items-center gap-1 @xl:justify-end">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  disabled={actionId !== null}
                  aria-label={t("connections.workspaces.testAgentLabel", {
                    provider: provider.label,
                    workspace: group.name,
                  })}
                  title={t("connections.workspaces.testAgent")}
                  onClick={() => onTest(backing.connection)}
                >
                  <RefreshCw
                    className={cn(
                      actionId === backing.connection.id &&
                        "animate-spin motion-reduce:animate-none",
                    )}
                  />
                </Button>
              </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
