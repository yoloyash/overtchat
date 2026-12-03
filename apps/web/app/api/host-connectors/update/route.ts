import {
  HOST_CONNECTOR_RELEASE_VERSION,
  type ConnectorUpdateResult,
} from "@overtchat/agent-bridge";
import { auth } from "@/lib/auth/server";
import { hostConnectorBroker } from "@/lib/agents/connector/broker";
import { hostConnectorUpdates } from "@/lib/agents/connector/updates";
import { getOwnedHostConnector } from "@/lib/db/hostConnectors";

/** Past the connector's own limit, so its report of a timeout arrives. */
const UPDATE_REQUEST_TIMEOUT_MS = 11 * 60_000;

/**
 * Asks a connector the administrator installed by hand to upgrade itself to
 * the release this server expects. It restarts, which interrupts its agents.
 */
export async function POST(request: Request) {
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session) return new Response("Unauthorized", { status: 401 });
  if (session.user.role !== "admin") {
    return new Response("Forbidden", { status: 403 });
  }
  const id = new URL(request.url).searchParams.get("id");
  if (!id) return new Response("Missing connector id", { status: 400 });
  const connector = getOwnedHostConnector(id, session.user.id);
  if (!connector) return new Response("Not found", { status: 404 });
  if (
    connector.managed ||
    connector.viaConnectorId ||
    !hostConnectorBroker.supports(id, "connector-update-v1")
  ) {
    return Response.json(
      {
        error: "This Host Connector cannot update itself.",
        code: "connector_update_unavailable",
      },
      { status: 409 },
    );
  }
  if (hostConnectorUpdates.get(id)?.status === "running") {
    return Response.json(
      { error: "An update is already running.", code: "already_updating" },
      { status: 409 },
    );
  }
  hostConnectorUpdates.start(
    id,
    hostConnectorBroker.request<ConnectorUpdateResult>(
      id,
      { type: "update_connector", version: HOST_CONNECTOR_RELEASE_VERSION },
      UPDATE_REQUEST_TIMEOUT_MS,
    ),
  );
  return new Response(null, { status: 202 });
}
