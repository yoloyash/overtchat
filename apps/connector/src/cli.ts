#!/usr/bin/env node
import os from "node:os";
import {
  HOST_CONNECTOR_INSECURE_HTTP_FLAG,
  isInsecureHostConnectorServerUrl,
} from "@overtchat/agent-bridge";
import {
  normalizeServerUrl,
  connectorLockPath,
  connectorStatePath,
  readConnectorConfig,
  writeConnectorConfig,
} from "./config.js";
import { ConnectorClient } from "./client.js";
import {
  assertUserServiceAvailable,
  installUserService,
  uninstallConnector,
} from "./service.js";
import {
  ServerRoute,
  isLinkPort,
  readLinkPort,
  removeLinkPort,
  writeLinkPort,
} from "./server-link.js";
import { CONNECTOR_VERSION } from "./version.js";
import { runConnectorTerminalSmoke } from "./terminal.js";
import { configureServiceLogging } from "./service-logging.js";
import { ConnectorInstanceLock } from "./lock.js";
import { backupConnectorJournal } from "./journal-backup.js";
import { stopWindowsService, uninstallWindowsService, watchWindowsServiceStop } from "./windows-service.js";

type ParsedArgs = {
  command: string;
  values: Map<string, string>;
};

async function readStdinJson(): Promise<unknown> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of process.stdin) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += bytes.length;
    if (total > 16 * 1024) {
      throw new Error("Managed connector configuration is too large.");
    }
    chunks.push(bytes);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new Error("Managed connector configuration must be valid JSON.");
  }
}

function managedConfig(value: unknown): {
  serverUrl: string;
  connectorId: string;
  token: string;
} {
  if (!value || typeof value !== "object") {
    throw new Error("Managed connector configuration is invalid.");
  }
  const server = Reflect.get(value, "serverUrl");
  const connectorId = Reflect.get(value, "connectorId");
  const token = Reflect.get(value, "token");
  if (
    typeof server !== "string" ||
    typeof connectorId !== "string" ||
    !/^[A-Za-z0-9_-]{1,128}$/u.test(connectorId) ||
    typeof token !== "string" ||
    !token.startsWith(`oct_${connectorId}.`)
  ) {
    throw new Error("Managed connector configuration is invalid.");
  }
  return {
    serverUrl: normalizeServerUrl(server),
    connectorId,
    token,
  };
}

async function installManaged(): Promise<void> {
  await assertUserServiceAvailable();
  const config = managedConfig(await readStdinJson());
  await writeConnectorConfig(config);
  const unitPath = await installUserService();
  console.log(`Managed service installed at ${unitPath}`);
}

function parseArgs(argv: string[]): ParsedArgs {
  const command =
    argv[0] === "--version" || argv[0] === "-v"
      ? "version"
      : argv[0] && !argv[0].startsWith("-")
        ? argv[0]
        : "run";
  const rest = command === "run" && argv[0]?.startsWith("-") ? argv : argv.slice(1);
  const values = new Map<string, string>();
  for (let index = 0; index < rest.length; index++) {
    const key = rest[index];
    if (!key?.startsWith("--")) throw new Error(`Unexpected argument: ${key}`);
    if (key === HOST_CONNECTOR_INSECURE_HTTP_FLAG) {
      values.set(key.slice(2), "true");
      continue;
    }
    const value = rest[++index];
    if (!value || value.startsWith("--")) {
      throw new Error(`Missing value for ${key}.`);
    }
    values.set(key.slice(2), value);
  }
  return { command, values };
}

function insecureHttpWarning(serverUrl: string): string {
  return `${serverUrl} is reached over cleartext HTTP (${HOST_CONNECTOR_INSECURE_HTTP_FLAG}). Anyone on that network path can read the connector token and run processes on this computer.`;
}

async function pair(values: Map<string, string>): Promise<void> {
  const pairCode = values.get("pair-code");
  if (!pairCode) throw new Error("--pair-code is required.");
  const server = values.get("server");
  if (!server) throw new Error("--server is required.");
  // Given by the Host Connector that installs this one over SSH: the loopback
  // port it forwards to the server. Everything then travels inside SSH.
  const linkPortValue = values.get("link-port");
  const linkPort = linkPortValue === undefined ? null : Number(linkPortValue);
  if (linkPort !== null && !isLinkPort(linkPort)) {
    throw new Error("--link-port must be a port number.");
  }
  const linked = linkPort !== null;
  const allowInsecureHttp =
    linked || values.has(HOST_CONNECTOR_INSECURE_HTTP_FLAG.slice(2));
  const serverUrl = normalizeServerUrl(server, { allowInsecureHttp });
  const insecure = !linked && isInsecureHostConnectorServerUrl(serverUrl);
  if (insecure) console.warn(insecureHttpWarning(serverUrl));
  if (linkPort === null) await removeLinkPort();
  else await writeLinkPort(linkPort);
  const route = new ServerRoute(linked);
  let response: Response;
  try {
    response = await route.fetch(`${serverUrl}/api/host-connectors/pair`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        pairCode,
        name: values.get("name") ?? os.hostname(),
        version: CONNECTOR_VERSION,
        // The same code run by hand pairs a connector that dials on its own.
        ...(linked ? { linked: true } : {}),
      }),
    });
  } finally {
    await route.close();
  }
  const data = (await response.json().catch(() => null)) as
    | { connectorId: string; token: string; error?: never }
    | { error: string }
    | null;
  if (!response.ok || !data || "error" in data) {
    throw new Error(data?.error ?? `OvertChat returned HTTP ${response.status}.`);
  }
  await writeConnectorConfig({
    serverUrl,
    connectorId: data.connectorId,
    token: data.token,
    ...(insecure ? { allowInsecureHttp: true as const } : {}),
    ...(linked ? { linked: true as const } : {}),
  });
  console.log(`Paired with ${serverUrl}`);
}

/** One line of JSON for the Host Connector that keeps this machine's link. */
async function linkStatus(): Promise<void> {
  const config = await readConnectorConfig().catch(() => null);
  console.log(
    JSON.stringify({
      version: CONNECTOR_VERSION,
      connectorId: config?.connectorId ?? null,
      serverUrl: config?.serverUrl ?? null,
      linked: config?.linked === true,
      linkPort: readLinkPort(),
    }),
  );
}

async function run(service = false): Promise<void> {
  const config = await readConnectorConfig();
  const client = await ConnectorClient.create(config);
  let cleanupService: (() => Promise<void>) | undefined;
  const stop = () => {
    void client.stop().catch((error) => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    });
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  console.log(`Connecting to ${config.serverUrl}`);
  if (config.allowInsecureHttp && !config.linked) console.warn(insecureHttpWarning(config.serverUrl));
  try {
    cleanupService = service ? await watchWindowsServiceStop(() => client.stop()) : undefined;
    await client.run();
  } finally {
    await client.stop();
    await cleanupService?.();
    process.removeListener("SIGINT", stop);
    process.removeListener("SIGTERM", stop);
  }
}

async function preflight(): Promise<void> {
  const config = await readConnectorConfig();
  const client = await ConnectorClient.create(config);
  await client.stop();
}

async function main(): Promise<void> {
  const parsed = parseArgs(process.argv.slice(2));
  if (parsed.command === "run" || parsed.command === "service-run") configureServiceLogging(parsed.command === "service-run");
  switch (parsed.command) {
    case "service-stop":
    case "service-uninstall":
      if (process.platform !== "win32" || parsed.values.size > 0) throw new Error(`${parsed.command} is a Windows service command and takes no arguments.`);
      if (parsed.command === "service-stop") await stopWindowsService();
      else await uninstallWindowsService();
      return;
    case "service-install":
      if (parsed.values.size > 0) throw new Error("service-install takes no arguments.");
      console.log(`Service installed at ${await installUserService()}`);
      return;
    case "pair":
      await pair(parsed.values);
      return;
    case "install": {
      await assertUserServiceAvailable();
      await pair(parsed.values);
      const unitPath = await installUserService();
      console.log(`Service installed at ${unitPath}`);
      return;
    }
    case "install-managed":
      if (parsed.values.size > 0) {
        throw new Error("The install-managed command reads configuration from stdin.");
      }
      await installManaged();
      return;
    case "service-run":
    case "run":
      if (parsed.values.size > 0) {
        throw new Error(
          "The run command does not accept options; it uses the provisioned connector configuration.",
        );
      }
      if (parsed.command === "service-run" && process.platform !== "win32") throw new Error("service-run is only used by the Windows scheduled task.");
      await run(parsed.command === "service-run");
      return;
    case "preflight":
      if (parsed.values.size > 0) {
        throw new Error("The preflight command does not accept arguments.");
      }
      await preflight();
      return;
    case "journal-backup": {
      const destination = parsed.values.get("destination");
      if (!destination || parsed.values.size !== 1) throw new Error("journal-backup requires --destination.");
      const config = await readConnectorConfig();
      const lock = await ConnectorInstanceLock.acquire(connectorLockPath(config.connectorId));
      try { await backupConnectorJournal(connectorStatePath(config.connectorId), destination); }
      finally { await lock.release(); }
      return;
    }
    case "link-status":
      if (parsed.values.size > 0) throw new Error("The link-status command does not accept arguments.");
      await linkStatus();
      return;
    case "link-port": {
      const port = Number(parsed.values.get("port"));
      if (parsed.values.size !== 1 || !isLinkPort(port)) throw new Error("link-port requires --port.");
      await writeLinkPort(port);
      return;
    }
    case "uninstall":
      if (parsed.values.size > 0) throw new Error("The uninstall command does not accept arguments.");
      await uninstallConnector();
      console.log("OvertChat Host Connector removed.");
      return;
    case "version":
      if (parsed.values.size > 0) {
        throw new Error("The version command does not accept arguments.");
      }
      console.log(CONNECTOR_VERSION);
      return;
    case "terminal-smoke":
      if ([...parsed.values.keys()].some((key) => key !== "output-bytes")) {
        throw new Error("The terminal-smoke command only accepts --output-bytes.");
      }
      await runConnectorTerminalSmoke(Number(parsed.values.get("output-bytes") ?? 0));
      console.log("Terminal PTY smoke test passed.");
      return;
    default:
      throw new Error(
        "Usage: overtchat-connector <install|install-managed|pair|preflight|journal-backup|run|terminal-smoke|uninstall|version>",
      );
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
