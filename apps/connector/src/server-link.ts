import { readFileSync } from "node:fs";
import { mkdir, open, rm } from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import tls from "node:tls";
import { randomUUID } from "node:crypto";
import { Agent, buildConnector } from "undici";
import type { ClientOptions } from "ws";
import { connectorConfigPath, renameWithRetry } from "./config.js";

/**
 * A linked connector has no route of its own to the server. The connector
 * that installed it forwards a loopback port on this machine over SSH, and
 * every request goes to that port while still naming the server, so TLS and
 * virtual hosts see the address the operator configured.
 *
 * The port lives in its own file because it can change while the connector
 * runs: a link that drops without closing can keep its old port busy.
 */
export function connectorLinkPortPath(): string {
  return path.join(path.dirname(connectorConfigPath()), "connector.link");
}

export function isLinkPort(port: number): boolean {
  return Number.isInteger(port) && port >= 1024 && port <= 65_535;
}

export function readLinkPort(): number | null {
  let text: string;
  try {
    text = readFileSync(connectorLinkPortPath(), "utf8").trim();
  } catch {
    return null;
  }
  const port = /^\d{1,5}$/u.test(text) ? Number(text) : Number.NaN;
  return isLinkPort(port) ? port : null;
}

export async function writeLinkPort(port: number): Promise<void> {
  if (!isLinkPort(port)) throw new Error("Invalid link port.");
  const file = connectorLinkPortPath();
  await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    const handle = await open(temporary, "wx", 0o600);
    try {
      await handle.writeFile(`${port}\n`, "utf8");
    } finally {
      await handle.close();
    }
    await renameWithRetry(temporary, file);
  } finally {
    await rm(temporary, { force: true });
  }
}

export async function removeLinkPort(): Promise<void> {
  await rm(connectorLinkPortPath(), { force: true });
}

export const LINK_DOWN_MESSAGE =
  "Waiting for the link from the Host Connector that installed this one.";

type SocketOptions = Pick<ClientOptions, "createConnection">;

/** How this connector reaches its server: directly, or through its link. */
export class ServerRoute {
  private dispatcher: { port: number; agent: Agent } | undefined;

  constructor(private readonly linked: boolean) {}

  private port(): number | null {
    if (!this.linked) return null;
    const port = readLinkPort();
    if (port === null) throw new Error(LINK_DOWN_MESSAGE);
    return port;
  }

  private agent(port: number): Agent {
    if (this.dispatcher?.port === port) return this.dispatcher.agent;
    void this.dispatcher?.agent.close().catch(() => {});
    const connect = buildConnector({});
    const agent = new Agent({
      connect: (options, callback) =>
        connect(
          {
            ...options,
            hostname: "127.0.0.1",
            port: String(port),
            // The certificate is still checked against the server's name.
            servername: options.servername ?? options.hostname,
          },
          callback,
        ),
    });
    this.dispatcher = { port, agent };
    return agent;
  }

  fetch = async (input: string, init: RequestInit = {}): Promise<Response> => {
    const port = this.port();
    if (port === null) return fetch(input, init);
    return fetch(input, {
      ...init,
      dispatcher: this.agent(port),
    } as RequestInit);
  };

  /** Options for a `ws` client that dials the same way `fetch` does. */
  socketOptions(secure: boolean): SocketOptions {
    const port = this.port();
    if (port === null) return {};
    return {
      createConnection: (options) => {
        if (!secure) return net.connect({ host: "127.0.0.1", port });
        const request = options as tls.ConnectionOptions;
        return tls.connect({
          ...request,
          host: "127.0.0.1",
          port,
          path: undefined,
          // The certificate is still checked against the server's name.
          servername: request.servername || request.host || undefined,
        });
      },
    };
  }

  async close(): Promise<void> {
    await this.dispatcher?.agent.close().catch(() => {});
    this.dispatcher = undefined;
  }
}
