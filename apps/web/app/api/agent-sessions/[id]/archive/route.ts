import { z } from "zod";
import { agentSessionBusyForArchive } from "@overtchat/shared/agent-attention";
import { auth } from "@/lib/auth/server";
import { storedConnectionAccessError } from "@/lib/agents/access";
import { hostConnectorBroker } from "@/lib/agents/connector/broker";
import { getOwnedAgentSession, setAgentSessionArchived } from "@/lib/db/agentConnections";

const archiveChange = z.strictObject({ archived: z.boolean() });

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) return new Response("Unauthorized", { status: 401 });
  const denied = storedConnectionAccessError(session.user.role);
  if (denied) return Response.json({ error: denied }, { status: 403 });
  const change = archiveChange.safeParse(await req.json().catch(() => null));
  if (!change.success) return new Response("Invalid archive state", { status: 400 });
  const { id } = await params;
  const owned = await getOwnedAgentSession(id, session.user.id);
  if (!owned) return new Response("Not found", { status: 404 });
  if (change.data.archived && agentSessionBusyForArchive(hostConnectorBroker.sessionDirectoryEntry(id))) {
    return Response.json({ error: "The agent is working or waiting for input." }, { status: 409 });
  }
  setAgentSessionArchived(owned, change.data.archived);
  return new Response(null, { status: 204 });
}
