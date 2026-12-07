import { z } from "zod";
import { auth } from "@/lib/auth/server";
import { storedConnectionAccessError } from "@/lib/agents/access";
import {
  getOwnedAgentSession,
  setAgentSessionPin,
} from "@/lib/db/agentConnections";

const pinSchema = z.union([
  z.strictObject({ pinned: z.literal(false) }),
  z.strictObject({
    pinned: z.literal(true),
    /** The pinned session this one goes ahead of; null for the end. */
    before: z.string().min(1).nullable().optional(),
  }),
]);

/** Pins or unpins the session, or moves it among its owner's pinned sessions. */
export async function PUT(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) return new Response("Unauthorized", { status: 401 });
  const accessError = storedConnectionAccessError(session.user.role);
  if (accessError) {
    return Response.json({ error: accessError }, { status: 403 });
  }
  const parsed = pinSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: "Invalid pin." }, { status: 400 });
  }
  const { id } = await params;
  const owned = await getOwnedAgentSession(id, session.user.id);
  if (!owned) {
    return new Response("Not found", { status: 404 });
  }
  if (parsed.data.pinned && owned.agentSession.archivedAt != null) {
    return Response.json({ error: "Restore the session before pinning it." }, { status: 409 });
  }
  setAgentSessionPin(session.user.id, id, parsed.data);
  return new Response(null, { status: 204 });
}
