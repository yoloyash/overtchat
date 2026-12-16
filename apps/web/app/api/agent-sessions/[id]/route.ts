import { auth } from "@/lib/auth/server";
import {
  connectionErrorMessage,
  storedConnectionAccessError,
} from "@/lib/agents/access";
import {
  agentSessionCommandSchema,
  isAgentProviderNotice,
  isAgentSessionHeldElsewhereMessage,
  isAgentSessionSync,
  isAgentHistoryPage,
  type AgentRuntimeSnapshot,
  type AgentSessionSync,
} from "@overtchat/agent-bridge";
import { hostConnectorBroker } from "@/lib/agents/connector/broker";
import { parseAgentRuntimeCursor } from "@/lib/agents/sessionReplica";
import {
  daemonSession,
  daemonWorkspace,
  parseProviderSessionMetadata,
} from "@/lib/agents/connector/descriptors";
import {
  getOwnedAgentSession,
  renameAgentSession,
  replaceAgentSessionProviderSession,
  type OwnedAgentSession,
  updateAgentSessionMetadata,
  upsertAgentSession,
} from "@/lib/db/agentConnections";
import { isAgentProviderId } from "@overtchat/agent-bridge";

export const maxDuration = 300;

async function authorize(
  req: Request,
  id: string,
): Promise<
  { error: Response } | { owned: OwnedAgentSession }
> {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) {
    return { error: new Response("Unauthorized", { status: 401 }) } as const;
  }
  const accessError = storedConnectionAccessError(session.user.role);
  if (accessError) {
    return {
      error: Response.json({ error: accessError }, { status: 403 }),
    } as const;
  }
  const owned = await getOwnedAgentSession(id, session.user.id);
  if (!owned) {
    return { error: new Response("Not found", { status: 404 }) } as const;
  }
  return { owned };
}

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  const authorized = await authorize(req, id);
  if ("error" in authorized) return authorized.error;
  try {
    const before = new URL(req.url).searchParams.get("before");
    if (before !== null) {
      if (!before || before.length > 2048)
        return Response.json(
          { error: "Invalid history cursor." },
          { status: 400 },
        );
      const page = await hostConnectorBroker.request(
        authorized.owned.host.connectorId,
        {
          type: "session_history",
          session: daemonSession(authorized.owned),
          before,
        },
      );
      if (
        !isAgentHistoryPage(page) ||
        page.sessionId !== id ||
        page.anchor !== before
      )
        throw new Error("The Host Connector returned an invalid history page.");
      return Response.json(page);
    }
    const after = parseAgentRuntimeCursor(
      new URL(req.url).searchParams.get("after"),
    );
    const result = await hostConnectorBroker.request<{
      snapshot?: AgentRuntimeSnapshot;
      sync?: unknown;
    }>(authorized.owned.host.connectorId, {
      type: "open_session",
      session: daemonSession(authorized.owned),
      ...(after ? { after } : {}),
      ...(new URL(req.url).searchParams.get("state") === "1"
        ? { stateEvents: true }
        : {}),
    });
    if (result.snapshot && result.snapshot.sessionId !== id) {
      throw new Error("The Host Connector opened a different session.");
    }
    let sync: AgentSessionSync | undefined;
    if (result.sync !== undefined) {
      if (!isAgentSessionSync(result.sync)) {
        throw new Error("The Host Connector returned an invalid session sync.");
      }
      if (
        (result.sync.reset && result.sync.snapshot.sessionId !== id) ||
        (!result.sync.reset &&
          result.sync.events.some(
            (event) =>
              event.type === "snapshot" && event.data.sessionId !== id,
          ))
      ) {
        throw new Error("The Host Connector synchronized a different session.");
      }
      sync = result.sync;
    }
    if (!sync && !result.snapshot)
      throw new Error("The Host Connector omitted its session sync.");
    return Response.json(sync ? { sync } : { snapshot: result.snapshot });
  } catch (error) {
    const message = connectionErrorMessage(
      error,
      isAgentProviderId(authorized.owned.connection.provider)
        ? authorized.owned.connection.provider
        : "pi",
    );
    // Another provider process owns the session: retrying only starts more
    // stray copies, so answer Locked, which the open query does not retry.
    return Response.json(
      { error: message },
      { status: isAgentSessionHeldElsewhereMessage(message) ? 423 : 400 },
    );
  }
}

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  const authorized = await authorize(req, id);
  if ("error" in authorized) return authorized.error;
  const parsed = agentSessionCommandSchema.safeParse(
    await req.json().catch(() => null),
  );
  if (!parsed.success) {
    return Response.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid command." },
      { status: 400 },
    );
  }

  try {
    const command = parsed.data;
    if (command.type === "new_session") {
      const launchConfig = daemonSession(authorized.owned).launchConfig;
      const sessionId = crypto.randomUUID();
      const created = await hostConnectorBroker.request<{
        session: unknown;
        launchConfig: unknown;
        snapshot: unknown;
      }>(authorized.owned.host.connectorId, {
        type: "create_session",
        sessionId,
        workspace: daemonWorkspace(authorized.owned),
        launchConfig,
      });
      const row = await upsertAgentSession(
        authorized.owned.workspace.id,
        parseProviderSessionMetadata(created.session),
        sessionId,
        launchConfig,
      );
      return Response.json({
        accepted: true,
        sessionId: row.id,
      });
    }
    const clientMessageId =
      "clientMessageId" in command ? command.clientMessageId : undefined;
    const result = await hostConnectorBroker.request<{
      commandResult?: unknown;
      snapshot?: { queuedMessages?: unknown[] };
      sessionChange?: {
        session: unknown;
        draft?: string;
        replacesCurrentSession?: boolean;
      };
    }>(authorized.owned.host.connectorId, {
      type: "session_command",
      commandId: clientMessageId ?? crypto.randomUUID(),
      ...(clientMessageId ? { clientMessageId } : {}),
      session: daemonSession(authorized.owned),
      command,
    });
    if (command.type === "fork_message") {
      return Response.json(result.commandResult);
    }
    if (result.sessionChange) {
      const providerSession = parseProviderSessionMetadata(
        result.sessionChange.session,
      );
      if (result.sessionChange.replacesCurrentSession) {
        hostConnectorBroker.replaceSessionProviderSession(
          authorized.owned.host.connectorId,
          id,
          providerSession,
        );
        await replaceAgentSessionProviderSession(id, providerSession);
        return Response.json({
          accepted: true,
          sessionId: id,
          ...(result.sessionChange.draft !== undefined
            ? { draft: result.sessionChange.draft }
            : {}),
        });
      }
      const row = await upsertAgentSession(
        authorized.owned.workspace.id,
        providerSession,
      );
      return Response.json({
        accepted: true,
        sessionId: row.id,
        ...(result.sessionChange.draft !== undefined
          ? { draft: result.sessionChange.draft }
          : {}),
      });
    }
    if (
      command.type === "prompt" ||
      command.type === "implement_plan" ||
      command.type === "steer_queued_message"
    ) {
      await updateAgentSessionMetadata(id, {
        ...(
          command.type === "prompt" &&
          !authorized.owned.agentSession.firstMessage
          ? {
              firstMessage:
                command.message ||
                command.images?.[0]?.filename ||
                "Image attachment",
            }
          : {}),
        providerModifiedAt: new Date(),
      });
    } else if (command.type === "set_session_name") {
      await renameAgentSession(id, command.name);
    }
    return Response.json({
      accepted: true,
      queuedMessages: result.snapshot?.queuedMessages,
      ...(isAgentProviderNotice(result.commandResult)
        ? { notice: result.commandResult }
        : {}),
      ...(command.type === "show_usage"
        ? { usage: result.commandResult }
        : {}),
    });
  } catch (error) {
    return Response.json(
      {
        error: connectionErrorMessage(
          error,
          isAgentProviderId(authorized.owned.connection.provider)
            ? authorized.owned.connection.provider
            : "pi",
        ),
      },
      { status: 400 },
    );
  }
}
