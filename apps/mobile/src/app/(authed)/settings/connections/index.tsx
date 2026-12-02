import { useTranslation } from "react-i18next";
import { useEffect, useState } from "react";
import { Alert } from "react-native";
import { router } from "expo-router";
import * as Clipboard from "expo-clipboard";
import {
  agentProviderMetadata,
  isWindowsAgentPath,
  type HostConnectorInstallStatus,
  type HostConnectorListItem,
  type HostConnectorPairing,
  type HostConnectorPairingRequest,
  type AgentConnectionListItem,
} from "@overtchat/agent-bridge";
import { useFormatLocale } from "@/components/I18nProvider";
import { AgentProviderIcon } from "@/components/agents/AgentProviderIcon";
import { AdminGate } from "@/components/settings/AdminGate";
import { SettingsStatus } from "@/components/settings/SettingsStatus";
import {
  SettingsPage,
  Section,
  Row,
  Label,
  QueryState,
  WebRow,
  useAction,
  useRefreshOnFocus,
} from "@/components/settings/SettingsUI";
import {
  agentConnectionTarget,
  agentTargetKey,
} from "@/lib/agents/workspaces";
import { useSettingsQuery, settingsRequest } from "@/lib/queries/settings";
import { toastSuccess } from "@/lib/toast";

export default function Connections() {
  return (
    <AdminGate>
      <ConnectionList />
    </AdminGate>
  );
}
/** A machine a connector reaches over SSH, which has no connector of its own. */
type SshMachine = {
  connectorId: string;
  sshAlias: string;
  /** Runs Windows, going by its workspaces: it cannot have a connector. */
  windows: boolean;
};

const NEW_MACHINE: HostConnectorPairingRequest = { target: "new" };

function ConnectionList() {
  const { t } = useTranslation();
  const locale = useFormatLocale();
  const hosts = useSettingsQuery<{
    connectors: HostConnectorListItem[];
    installs?: HostConnectorInstallStatus[];
  }>("/host-connectors", true);
  const connections = useSettingsQuery<{
    connections: AgentConnectionListItem[];
  }>("/agent-connections", true);
  const action = useAction();
  const [pairing, setPairing] = useState<{
    command: HostConnectorPairing;
    /** The SSH machine the command is for; null for a new machine. */
    machine: string | null;
  } | null>(null);
  useRefreshOnFocus(hosts.refetch);
  useRefreshOnFocus(connections.refetch);
  const sshMachines = new Map<string, SshMachine>();
  for (const { host, workspaces } of connections.data?.connections ?? []) {
    if (host.transport !== "ssh" || !host.sshAlias) continue;
    const key = JSON.stringify([host.connectorId, host.sshAlias]);
    sshMachines.set(key, {
      connectorId: host.connectorId,
      sshAlias: host.sshAlias,
      windows:
        sshMachines.get(key)?.windows === true ||
        workspaces.some(({ path }) => isWindowsAgentPath(path)),
    });
  }
  // Only a server that reports installs knows a pairing can be for one
  // machine. An older one would answer with a command that pairs its only
  // connector again, so the rows stay hidden there.
  const canInstall = hosts.data?.installs !== undefined;
  const installs = hosts.data?.installs ?? [];
  const installFor = (machine: SshMachine) =>
    installs.find(
      (install) =>
        install.connectorId === machine.connectorId &&
        install.sshAlias === machine.sshAlias,
    );
  // A machine leaves this list when its own connector takes it over.
  const pairingMachine =
    pairing?.machine == null
      ? null
      : [...sshMachines.values()].find(
          (machine) => machine.sshAlias === pairing.machine,
        );
  // A machine that refused the install as one that cannot have a connector
  // has no use for the command either.
  const shownPairing =
    pairing &&
    (pairing.machine === null ||
      (pairingMachine && !installFor(pairingMachine)?.unsupported))
      ? pairing
      : null;
  // An install, the connector it produces, an update and a link on its way
  // up all arrive without a tap.
  const watching =
    installs.some((install) => install.status === "running") ||
    (hosts.data?.connectors ?? []).some(
      (connector) =>
        connector.update?.status === "running" ||
        (connector.via != null &&
          !connector.online &&
          connector.via.link?.state !== "down"),
    ) ||
    shownPairing !== null;
  const refetchHosts = hosts.refetch;
  const refetchConnections = connections.refetch;
  useEffect(() => {
    if (!watching) return;
    const timer = setInterval(() => {
      void refetchHosts();
      void refetchConnections();
    }, 3_000);
    return () => clearInterval(timer);
  }, [watching, refetchHosts, refetchConnections]);
  const createPairing = (
    request: HostConnectorPairingRequest,
    machine: string | null,
  ) =>
    action.run(async () => {
      const command = await settingsRequest<HostConnectorPairing>(
        "/host-connectors",
        "POST",
        request,
      );
      // A machine set up through its connector has no command to run by hand.
      setPairing(command.command ? { command, machine } : null);
      await refetchHosts();
    });
  const updateConnector = (connector: HostConnectorListItem) =>
    Alert.alert(
      t("connections.host.updateDialogTitle", { name: connector.name }),
      t("connections.mobile.update.confirmMessage", {
        name: connector.name,
        version: connector.upgrade?.version ?? "",
      }),
      [
        { text: t("common.actions.cancel"), style: "cancel" },
        {
          text: t("connections.host.update"),
          onPress: () =>
            void action.run(async () => {
              await settingsRequest(
                `/host-connectors/update?id=${encodeURIComponent(connector.id)}`,
                "POST",
              );
              await refetchHosts();
            }),
        },
      ],
    );
  /** What a machine's own connector adds below its row: its link and update. */
  const connectorRows = (connector: HostConnectorListItem) => {
    const through = connector.via
      ? (hosts.data?.connectors.find(
          (item) => item.id === connector.via?.connectorId,
        )?.name ?? connector.via.sshAlias)
      : null;
    const link = connector.via?.link ?? null;
    const updating = connector.update?.status === "running";
    return (
      <>
        {through !== null && (
          <Row
            title={
              !connector.online && link?.state === "connecting"
                ? t("connections.machines.linkConnecting", { name: through })
                : t("connections.machines.linkedThrough", { name: through })
            }
            icon="git-network-outline"
            detail={
              !connector.online && link?.state === "down"
                ? [
                    t("connections.machines.linkDown", {
                      via: through,
                      name: connector.name,
                    }),
                    link.error,
                  ]
                    .filter(Boolean)
                    .join("\n")
                : undefined
            }
          />
        )}
        {connector.update && (
          <Row
            title={
              updating
                ? t("connections.host.updating")
                : t("connections.mobile.update.title", {
                    version: connector.upgrade?.version ?? "",
                  })
            }
            icon="arrow-up-circle-outline"
            detail={
              updating
                ? t("connections.mobile.update.updatingDetail")
                : connector.update.status === "failed"
                  ? (connector.update.error ?? undefined)
                  : t("connections.mobile.update.detail")
            }
            disabled={action.busy || updating}
            onPress={() => updateConnector(connector)}
          />
        )}
      </>
    );
  };
  const groups = new Map<
    string,
    {
      host: AgentConnectionListItem["host"];
      connections: AgentConnectionListItem[];
    }
  >();
  for (const connection of connections.data?.connections ?? []) {
    // A machine has a host record per agent, so the machine is the key.
    const key = agentTargetKey(agentConnectionTarget(connection));
    const group = groups.get(key) ?? {
      host: connection.host,
      connections: [],
    };
    group.connections.push(connection);
    groups.set(key, group);
  }
  return (
    <SettingsPage
      title={t("settings.mobile.index.agentConnections")}
      action={{
        label: t("connections.mobile.list.refreshLabel"),
        icon: "refresh-outline",
        disabled: hosts.isFetching || connections.isFetching,
        onPress: () => {
          void hosts.refetch();
          void connections.refetch();
        },
      }}
    >
      <QueryState query={hosts} />
      <QueryState query={connections} />
      {Array.from(groups.values()).map(({ host, connections: items }) => {
        const connector = hosts.data?.connectors.find(
          (item) => item.id === host.connectorId,
        );
        return (
          <Section key={agentTargetKey(agentConnectionTarget(items[0]!))} title={host.name}>
            <Row
              title={
                host.transport === "ssh"
                  ? t("connections.hosts.sshHost")
                  : t("connections.host.infoTitle")
              }
              icon={
                host.transport === "ssh" ? "server-outline" : "desktop-outline"
              }
              detail={
                host.transport === "ssh"
                  ? (host.sshAlias ?? undefined)
                  : connector?.version
                    ? t("connections.mobile.list.connectorVersion", {
                        version: connector.version,
                      })
                    : undefined
              }
              status={
                <SettingsStatus
                  label={
                    connector
                      ? connector.online
                        ? t("connections.mobile.status.connectorOnline")
                        : t("connections.mobile.status.connectorOffline")
                      : t("connections.mobile.status.unavailable")
                  }
                  state={connector?.online ? "ready" : "neutral"}
                />
              }
            />
            {host.transport === "local" && connector && connectorRows(connector)}
            {items.map((connection) => (
              <Row
                key={connection.id}
                title={agentProviderMetadata(connection.provider).label}
                leading={
                  <AgentProviderIcon provider={connection.provider} size={28} />
                }
                detail={
                  connection.detectedVersion
                    ? t("connections.mobile.list.workspaceCountWithVersion", {
                        count: connection.workspaces.length,
                        version: connection.detectedVersion,
                      })
                    : t("connections.mobile.list.workspaceCount", {
                        count: connection.workspaces.length,
                      })
                }
                navigation
                onPress={() =>
                  router.push({
                    pathname: "/settings/connections/[id]",
                    params: { id: connection.id },
                  })
                }
              />
            ))}
          </Section>
        );
      })}
      {hosts.data?.connectors
        .filter(
          (connector) =>
            !Array.from(groups.values()).some(
              (group) => group.host.connectorId === connector.id,
            ),
        )
        .map((connector) => (
          <Section key={connector.id} title={connector.name}>
            <Row
              title={t("connections.host.infoTitle")}
              icon="desktop-outline"
              detail={
                connector.version
                  ? t("connections.mobile.common.version", {
                      version: connector.version,
                    })
                  : undefined
              }
              status={
                <SettingsStatus
                  label={
                    connector.online
                      ? t("connections.mobile.status.online")
                      : t("connections.mobile.status.offline")
                  }
                  state={connector.online ? "ready" : "neutral"}
                />
              }
            />
            {connectorRows(connector)}
            {connections.data && (
              <Row
                title={t("connections.mobile.list.noAgentsTitle")}
                detail={t("connections.mobile.list.noAgentsDetail")}
              />
            )}
          </Section>
        ))}
      {hosts.data?.connectors.length === 0 &&
        connections.data?.connections.length === 0 && (
          <Section>
            <Row
              title={t("connections.mobile.list.emptyTitle")}
              icon="desktop-outline"
              detail={t("connections.mobile.list.emptyDetail")}
            />
          </Section>
        )}
      <Section title={t("connections.mobile.setup.title")}>
        <Row
          title={
            action.busy
              ? t("connections.mobile.setup.creatingCommand")
              : t("connections.mobile.setup.pairComputer")
          }
          icon="add-circle-outline"
          detail={t("connections.mobile.setup.pairComputerDetail")}
          disabled={action.busy}
          onPress={() => void createPairing(NEW_MACHINE, null)}
        />
        {/* A Windows machine cannot have a connector, so it gets no row. */}
        {(canInstall ? [...sshMachines.values()] : [])
          .filter((machine) => !machine.windows)
          .map((machine) => {
          const install = installFor(machine);
          const installing = install?.status === "running";
          return (
            <Row
              key={JSON.stringify([machine.connectorId, machine.sshAlias])}
              title={
                installing
                  ? t("connections.mobile.setup.installing", {
                      name: machine.sshAlias,
                    })
                  : t("connections.mobile.setup.installConnector", {
                      name: machine.sshAlias,
                    })
              }
              icon="download-outline"
              detail={
                installing
                  ? t("connections.mobile.setup.installingDetail")
                  : (install?.error ??
                    t("connections.mobile.setup.installConnectorDetail"))
              }
              disabled={
                action.busy || installing || install?.unsupported === true
              }
              onPress={() =>
                void createPairing(
                  {
                    target: "machine",
                    connectorId: machine.connectorId,
                    sshAlias: machine.sshAlias,
                    install: true,
                  },
                  machine.sshAlias,
                )
              }
            />
          );
        })}
        <WebRow
          title={t("connections.mobile.setup.manageOnWebTitle")}
          path="/settings/connections"
          detail={t("connections.mobile.setup.manageOnWebDetail")}
        />
      </Section>
      {shownPairing &&
        !(pairingMachine && installFor(pairingMachine)?.status === "running") && (
          <Section
            title={t("connections.mobile.pairing.title")}
            description={
              shownPairing.machine === null
                ? t("connections.mobile.pairing.description", {
                    time: new Date(
                      shownPairing.command.expiresAt,
                    ).toLocaleTimeString(locale),
                  })
                : t("connections.mobile.pairing.machineDescription", {
                    name: shownPairing.machine,
                    time: new Date(
                      shownPairing.command.expiresAt,
                    ).toLocaleTimeString(locale),
                  })
            }
          >
            <Row
              title={t("connections.mobile.pairing.copy")}
              icon="copy-outline"
              onPress={() =>
                void action.run(async () => {
                  await Clipboard.setStringAsync(shownPairing.command.command);
                  toastSuccess(t("connections.mobile.pairing.copied"));
                })
              }
            />
          </Section>
        )}
      {action.error && <Label error>{action.error}</Label>}
    </SettingsPage>
  );
}
