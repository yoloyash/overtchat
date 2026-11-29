import "server-only";
import { hostConnectorBroker } from "@/lib/agents/connector/broker";
import { listLinkedSshAliases } from "@/lib/db/hostConnectors";

/**
 * Tells a connector which SSH machines to keep a link open to: the ones whose
 * own connectors reach this server through it. Sent whenever it connects and
 * whenever the set changes; a connector that is away gets it on its return.
 */
export async function syncMachineLinks(connectorId: string): Promise<void> {
  if (!hostConnectorBroker.supports(connectorId, "machine-links-v1")) return;
  await hostConnectorBroker
    .request(connectorId, {
      type: "set_machine_links",
      sshAliases: listLinkedSshAliases(connectorId),
    })
    .catch(() => {});
}
