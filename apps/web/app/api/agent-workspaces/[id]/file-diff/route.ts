import { isAgentWorkspaceChangesCompare } from "@overtchat/agent-bridge";
import { auth } from "@/lib/auth/server";
import { storedConnectionAccessError } from "@/lib/agents/access";
import { hostConnectorBroker } from "@/lib/agents/connector/broker";
import { daemonTarget } from "@/lib/agents/connector/descriptors";
import { getOwnedAgentWorkspace } from "@/lib/db/agentConnections";

export const maxDuration = 30;

/**
 * One workspace file's changes: uncommitted ones against the last commit, or
 * those of another comparison named by `compare`.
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
  const owned = await getOwnedAgentWorkspace(id, session.user.id);
  if (!owned) return new Response("Not found", { status: 404 });
  if (
    hostConnectorBroker.isOnline(owned.host.connectorId) &&
    !hostConnectorBroker.supports(owned.host.connectorId, "workspace-files-v2")
  ) {
    return Response.json(
      { error: "Update the OvertChat Host Connector to view file changes." },
      { status: 426 },
    );
  }

  const query = new URL(req.url).searchParams;
  const filePath = query.get("path");
  if (!filePath) {
    return Response.json({ error: "File path is required." }, { status: 400 });
  }
  const originalPath = query.get("originalPath");
  const compare = query.get("compare") ?? "uncommitted";
  if (!isAgentWorkspaceChangesCompare(compare)) {
    return Response.json({ error: "Unknown comparison." }, { status: 400 });
  }
  // An older connector would ignore the comparison and answer with the
  // uncommitted changes.
  if (
    compare !== "uncommitted" &&
    hostConnectorBroker.isOnline(owned.host.connectorId) &&
    !hostConnectorBroker.supports(owned.host.connectorId, "workspace-changes-v1")
  ) {
    return Response.json(
      { error: "Update the OvertChat Host Connector to compare changes." },
      { status: 426 },
    );
  }
  try {
    const diff = await hostConnectorBroker.request(owned.host.connectorId, {
      type: "read_workspace_file_diff",
      target: daemonTarget(owned.host, owned.connection.shellMode),
      root: owned.workspace.path,
      path: filePath,
      ...(originalPath ? { originalPath } : {}),
      ...(compare === "uncommitted" ? {} : { compare }),
    });
    return Response.json(
      { diff },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : String(error) },
      { status: 400 },
    );
  }
}
