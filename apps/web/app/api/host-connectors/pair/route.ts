import { hostConnectorBroker } from "@/lib/agents/connector/broker";
import { consumeHostConnectorPairing } from "@/lib/db/hostConnectors";

const MAX_NAME_LENGTH = 120;

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as {
    pairCode?: unknown;
    name?: unknown;
    version?: unknown;
    linked?: unknown;
  } | null;
  if (
    !body ||
    typeof body.pairCode !== "string" ||
    typeof body.name !== "string" ||
    !body.name.trim() ||
    body.name.length > MAX_NAME_LENGTH ||
    (body.version !== undefined && typeof body.version !== "string") ||
    (body.linked !== undefined && typeof body.linked !== "boolean")
  ) {
    return Response.json({ error: "Invalid pairing request." }, { status: 400 });
  }
  const paired = consumeHostConnectorPairing({
    pairCode: body.pairCode,
    name: body.name.trim(),
    version: typeof body.version === "string" ? body.version : null,
    linked: body.linked === true,
  });
  if (!paired) {
    return Response.json(
      { error: "That pairing code is invalid or expired." },
      { status: 401 },
    );
  }
  if (paired.adopted) {
    // The machine's sessions are the new connector's from here on. Whatever
    // the old one still runs for them over SSH is stopped; the transcripts
    // stay on the machine.
    await hostConnectorBroker.releaseWorkspaces(
      paired.adopted.fromConnectorId,
      paired.adopted,
    );
  }
  return Response.json({
    connectorId: paired.connector.id,
    token: paired.token,
  });
}
