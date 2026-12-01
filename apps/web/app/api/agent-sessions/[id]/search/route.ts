import { auth } from "@/lib/auth/server";
import {
  connectionErrorMessage,
  storedConnectionAccessError,
} from "@/lib/agents/access";
import { daemonSession } from "@/lib/agents/connector/descriptors";
import { hostConnectorBroker } from "@/lib/agents/connector/broker";
import {
  AGENT_HISTORY_SEARCH_QUERY_LENGTH,
  isAgentHistorySearch,
  isAgentProviderId,
} from "@overtchat/agent-bridge";
import { getOwnedAgentSession } from "@/lib/db/agentConnections";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Where a query occurs in the session's older messages, the ones the client
 * has not loaded. `search` is null when the session's connector predates
 * transcript search; the client then finds only in what it has loaded.
 */
export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) return new Response("Unauthorized", { status: 401 });
  const accessError = storedConnectionAccessError(session.user.role);
  if (accessError) {
    return Response.json({ error: accessError }, { status: 403 });
  }
  const { id } = await params;
  const owned = await getOwnedAgentSession(id, session.user.id);
  if (!owned) return new Response("Not found", { status: 404 });

  const search = new URL(req.url).searchParams;
  const query = search.get("q") ?? "";
  const before = search.get("before") ?? "";
  if (!query.trim() || query.length > AGENT_HISTORY_SEARCH_QUERY_LENGTH) {
    return Response.json({ error: "Invalid search query." }, { status: 400 });
  }
  if (!before || before.length > 2048) {
    return Response.json({ error: "Invalid history cursor." }, { status: 400 });
  }
  const connectorId = owned.host.connectorId;
  // An offline connector fails the request below with why; only one that is
  // connected can be known to predate search.
  if (
    hostConnectorBroker.isOnline(connectorId) &&
    !hostConnectorBroker.supports(connectorId, "session-search-v1")
  ) {
    return Response.json({ search: null });
  }
  try {
    const result = await hostConnectorBroker.request(connectorId, {
      type: "session_search",
      session: daemonSession(owned),
      before,
      query,
    });
    if (
      !isAgentHistorySearch(result) ||
      result.sessionId !== id ||
      result.anchor !== before
    ) {
      throw new Error("The Host Connector returned an invalid search result.");
    }
    return Response.json({ search: result });
  } catch (error) {
    return Response.json(
      {
        error: connectionErrorMessage(
          error,
          isAgentProviderId(owned.connection.provider)
            ? owned.connection.provider
            : "pi",
        ),
      },
      { status: 400 },
    );
  }
}
