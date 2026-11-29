import {
  HOST_CONNECTOR_INSECURE_HTTP_FLAG,
  HOST_CONNECTOR_RELEASE_VERSION,
  HostConnectorServerUrlError,
  isInsecureHostConnectorServerUrl,
  normalizeHostConnectorServerUrl,
} from "@overtchat/agent-bridge";
import { z } from "zod";
import { auth } from "@/lib/auth/server";
import { hostConnectorBroker } from "@/lib/agents/connector/broker";
import { hostConnectorInstalls } from "@/lib/agents/connector/installs";
import {
  createHostConnectorPairing,
  deleteHostConnector,
  getAvailableHostConnector,
  getManagedHostConnector,
  getOwnedHostConnector,
  hasSshAgentMachine,
  listAvailableHostConnectors,
  listHostConnectors,
  type HostConnectorPairingTarget,
} from "@/lib/db/hostConnectors";

const pairingRequestSchema = z.discriminatedUnion("target", [
  z.object({ target: z.literal("new") }),
  z.object({
    target: z.literal("connector"),
    connectorId: z.string().min(1).max(64),
  }),
  z.object({
    target: z.literal("machine"),
    connectorId: z.string().min(1).max(64),
    sshAlias: z.string().min(1).max(255),
    install: z.boolean().optional(),
  }),
]);

/** Past the connector's own limit, so its report of a timeout arrives. */
const INSTALL_REQUEST_TIMEOUT_MS = 11 * 60_000;

function shellQuote(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

function allowInsecureHttp(): boolean {
  return ["1", "true", "yes"].includes(
    (process.env.HOST_CONNECTOR_ALLOW_INSECURE_HTTP ?? "").trim().toLowerCase(),
  );
}

type ConnectorServerTarget = { url: string; insecure: boolean };

/** Why no address of this server suits a connector on another computer. */
class ConnectorServerUnreachableError extends Error {}

let warnedInsecure = false;

function serverTarget(url: string): ConnectorServerTarget {
  const insecure = isInsecureHostConnectorServerUrl(url);
  if (insecure && !warnedInsecure) {
    warnedInsecure = true;
    console.warn(
      `[host-connectors] HOST_CONNECTOR_ALLOW_INSECURE_HTTP is set: connectors pair with ${url} over cleartext HTTP. Anyone on that network path can read the connector token.`,
    );
  }
  return { url, insecure };
}

/** An `http://` address of the server's own computer: no other one can open it. */
function onlyThisComputer(url: string): boolean {
  return (
    new URL(url).protocol === "http:" && !isInsecureHostConnectorServerUrl(url)
  );
}

/**
 * The address a connector dials. HOST_CONNECTOR_URL serves a connector on the
 * server itself; when that is a loopback address, a connector on another
 * computer gets the first address this server is opened at that it can use.
 *
 * Throws HostConnectorServerUrlError when HOST_CONNECTOR_URL is unusable, and
 * ConnectorServerUnreachableError when no address reaches another computer.
 */
function connectorServerTarget(anotherComputer: boolean): ConnectorServerTarget {
  const configured = process.env.HOST_CONNECTOR_URL ?? "http://127.0.0.1:4718";
  const url = normalizeHostConnectorServerUrl(configured, {
    allowInsecureHttp: allowInsecureHttp(),
  });
  if (!anotherComputer || !onlyThisComputer(url)) return serverTarget(url);
  // The addresses this server is configured to be opened at.
  const opened = [
    process.env.BETTER_AUTH_URL ?? "",
    ...(process.env.EXTRA_TRUSTED_ORIGINS ?? "").split(","),
  ].map((value) => value.trim());
  for (const candidate of opened) {
    if (!/^https?:\/\//iu.test(candidate)) continue;
    try {
      const reachable = normalizeHostConnectorServerUrl(candidate, {
        allowInsecureHttp: allowInsecureHttp(),
      });
      if (!onlyThisComputer(reachable)) return serverTarget(reachable);
    } catch (error) {
      if (!(error instanceof HostConnectorServerUrlError)) throw error;
    }
  }
  throw new ConnectorServerUnreachableError(
    "This server has no address another computer can pair with. Open it at an HTTPS address, or set HOST_CONNECTOR_ALLOW_INSECURE_HTTP=true on the server if you open it over plain HTTP on a trusted private network.",
  );
}

function connectorUrlProblem(error: HostConnectorServerUrlError): string {
  const configured = process.env.HOST_CONNECTOR_URL ?? "";
  switch (error.code) {
    case "insecure_connector_url":
      return `HOST_CONNECTOR_URL (${configured}) uses plain HTTP to an address other than this machine. Use an HTTPS address, or set HOST_CONNECTOR_ALLOW_INSECURE_HTTP=true on the server if this is a trusted private network.`;
    case "unsupported_connector_url_protocol":
      return `HOST_CONNECTOR_URL (${configured}) must start with http:// or https://.`;
    case "invalid_connector_url":
      return `HOST_CONNECTOR_URL (${configured}) is not a valid URL.`;
  }
}

function connectorInstallerUrl(): string {
  return `https://overtchat.com/install/connector/${HOST_CONNECTOR_RELEASE_VERSION}`;
}

function installCommand(
  target: ConnectorServerTarget,
  pairCode: string,
  name: string | null,
): string {
  return [
    "curl --proto '=https' --tlsv1.2 -fsSL ",
    connectorInstallerUrl(),
    " | sh -s -- --server ",
    shellQuote(target.url),
    " --pair-code ",
    shellQuote(pairCode),
    name ? ` --name ${shellQuote(name)}` : "",
    target.insecure ? ` ${HOST_CONNECTOR_INSECURE_HTTP_FLAG}` : "",
  ].join("");
}

function upgradeCommand(): string {
  return [
    "curl --proto '=https' --tlsv1.2 -fsSL ",
    connectorInstallerUrl(),
    " | sh -s -- --upgrade",
  ].join("");
}

function connectorNeedsUpgrade(version: string | null): boolean {
  if (version === HOST_CONNECTOR_RELEASE_VERSION) return false;
  const current = /^(\d+)\.(\d+)\.(\d+)$/u.exec(
    HOST_CONNECTOR_RELEASE_VERSION,
  );
  const installed = version ? /^(\d+)\.(\d+)\.(\d+)$/u.exec(version) : null;
  if (!current || !installed) return true;
  for (let index = 1; index <= 3; index += 1) {
    const difference = Number(installed[index]) - Number(current[index]);
    if (difference !== 0) return difference < 0;
  }
  return false;
}

async function adminUser(request: Request) {
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session) {
    return {
      ok: false as const,
      error: new Response("Unauthorized", { status: 401 }),
    };
  }
  if (session.user.role !== "admin") {
    return {
      ok: false as const,
      error: new Response("Forbidden", { status: 403 }),
    };
  }
  return { ok: true as const, user: session.user };
}

export async function GET(request: Request) {
  const result = await adminUser(request);
  if (!result.ok) return result.error;
  const connectors = listAvailableHostConnectors(result.user.id).map((connector) => {
    const needsUpgrade = connectorNeedsUpgrade(connector.version);
    return {
      id: connector.id,
      name: connector.name,
      managed: connector.managed,
      version: connector.version,
      lastSeenAt: connector.lastSeenAt?.getTime() ?? null,
      online: hostConnectorBroker.isOnline(connector.id),
      upgrade: needsUpgrade && !connector.managed
        ? {
            version: HOST_CONNECTOR_RELEASE_VERSION,
            command: upgradeCommand(),
          }
        : null,
    };
  });
  return Response.json({
    connectors,
    installs: hostConnectorInstalls.list(result.user.id),
  });
}

const MANAGED_CONNECTOR = {
  error: "Agent Connections are managed by overtchat setup.",
  code: "managed_connector",
};

type PairingPlan =
  | {
      ok: true;
      target: HostConnectorPairingTarget;
      /** Whether the connector may run on a computer other than the server. */
      anotherComputer: boolean;
      /** Whether the connector that reaches the machine should install it. */
      install?: boolean;
    }
  | { ok: false; response: Response };

/**
 * A request without a body comes from a client that knows one connector per
 * administrator: it pairs that connector again, or the first one.
 */
function legacyPairingPlan(userId: string): PairingPlan {
  if (getManagedHostConnector()) {
    return {
      ok: false,
      response: Response.json(MANAGED_CONNECTOR, { status: 409 }),
    };
  }
  const owned = listHostConnectors(userId);
  return {
    ok: true,
    target:
      owned.length === 1
        ? { type: "connector", connectorId: owned[0]!.id }
        : { type: "new" },
    anotherComputer: false,
  };
}

function pairingPlan(
  userId: string,
  input: z.infer<typeof pairingRequestSchema>,
): PairingPlan {
  const others = listAvailableHostConnectors(userId).length;
  if (input.target === "new") {
    // The first connector may be the one on the server itself.
    return { ok: true, target: { type: "new" }, anotherComputer: others > 0 };
  }
  if (input.target === "connector") {
    const connector = getOwnedHostConnector(input.connectorId, userId);
    if (!connector) {
      return { ok: false, response: new Response("Not found", { status: 404 }) };
    }
    if (connector.managed) {
      return {
        ok: false,
        response: Response.json(MANAGED_CONNECTOR, { status: 409 }),
      };
    }
    return {
      ok: true,
      target: { type: "connector", connectorId: connector.id },
      anotherComputer: others > 1,
    };
  }
  if (
    !getAvailableHostConnector(input.connectorId, userId) ||
    !hasSshAgentMachine(userId, input.connectorId, input.sshAlias)
  ) {
    return { ok: false, response: new Response("Not found", { status: 404 }) };
  }
  return {
    ok: true,
    target: {
      type: "machine",
      connectorId: input.connectorId,
      sshAlias: input.sshAlias,
    },
    anotherComputer: true,
    install: input.install,
  };
}

export async function POST(request: Request) {
  const result = await adminUser(request);
  if (!result.ok) return result.error;
  const text = await request.text();
  let plan: PairingPlan;
  if (!text.trim()) {
    plan = legacyPairingPlan(result.user.id);
  } else {
    let json: unknown = null;
    try {
      json = JSON.parse(text);
    } catch {}
    const parsed = pairingRequestSchema.safeParse(json);
    if (!parsed.success) {
      return Response.json(
        { error: "Invalid pairing request." },
        { status: 400 },
      );
    }
    plan = pairingPlan(result.user.id, parsed.data);
  }
  if (!plan.ok) return plan.response;

  let target: ConnectorServerTarget;
  try {
    target = connectorServerTarget(plan.anotherComputer);
  } catch (error) {
    if (error instanceof ConnectorServerUnreachableError) {
      return Response.json(
        { error: error.message, code: "connector_url_local_only" },
        { status: 400 },
      );
    }
    if (!(error instanceof HostConnectorServerUrlError)) throw error;
    return Response.json(
      { error: connectorUrlProblem(error), code: error.code },
      { status: 400 },
    );
  }
  const pairing = createHostConnectorPairing(result.user.id, plan.target);
  // The connector that reaches the machine runs the command there when it
  // can; the command is still returned for the administrator to run instead.
  const installing =
    plan.install === true &&
    plan.target.type === "machine" &&
    hostConnectorBroker.supports(
      plan.target.connectorId,
      "connector-install-v1",
    );
  if (installing && plan.target.type === "machine") {
    hostConnectorInstalls.track(
      result.user.id,
      plan.target,
      hostConnectorBroker.request(
        plan.target.connectorId,
        {
          type: "install_connector",
          sshAlias: plan.target.sshAlias,
          version: HOST_CONNECTOR_RELEASE_VERSION,
          serverUrl: target.url,
          pairCode: pairing.pairCode,
          name: plan.target.sshAlias,
          allowInsecureHttp: target.insecure,
        },
        INSTALL_REQUEST_TIMEOUT_MS,
      ),
    );
  }
  return Response.json({
    pairCode: pairing.pairCode,
    expiresAt: pairing.expiresAt.getTime(),
    command: installCommand(
      target,
      pairing.pairCode,
      // The machine keeps the name it is known by.
      plan.target.type === "machine" ? plan.target.sshAlias : null,
    ),
    ...(installing ? { installing: true } : {}),
  });
}

export async function DELETE(request: Request) {
  const result = await adminUser(request);
  if (!result.ok) return result.error;
  const id = new URL(request.url).searchParams.get("id");
  if (!id) return new Response("Missing connector id", { status: 400 });
  const connector = getOwnedHostConnector(id, result.user.id);
  if (!connector) {
    return new Response("Not found", { status: 404 });
  }
  if (connector.managed) {
    return Response.json(MANAGED_CONNECTOR, { status: 409 });
  }
  await hostConnectorBroker.request(id, { type: "stop_all" }).catch(() => {});
  return deleteHostConnector(id, result.user.id)
    ? new Response(null, { status: 204 })
    : new Response("Not found", { status: 404 });
}
