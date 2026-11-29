import { once } from "node:events";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WebSocket, WebSocketServer } from "ws";
import {
  LINK_DOWN_MESSAGE,
  ServerRoute,
  connectorLinkPortPath,
  isLinkPort,
  readLinkPort,
  removeLinkPort,
  writeLinkPort,
} from "./server-link.js";

// An address nothing answers on: a request only succeeds through the link.
const SERVER = "http://overtchat.test:4718";

let directory: string;
const cleanups: Array<() => void | Promise<void>> = [];

beforeEach(async () => {
  directory = await mkdtemp(path.join(os.tmpdir(), "connector-link-"));
  vi.stubEnv("OVERTCHAT_CONNECTOR_CONFIG", path.join(directory, "connector.json"));
});

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  await rm(directory, { recursive: true, force: true });
});

/** Stands in for the loopback port the installing connector forwards. */
async function forwardedPort(name: string) {
  const requests: Array<{ host: string | undefined; url: string | undefined }> = [];
  const server = http.createServer((request, response) => {
    requests.push({ host: request.headers.host, url: request.url });
    response.end(name);
  });
  const sockets = new WebSocketServer({ server });
  const upgrades: Array<{ host: string | undefined; authorization: string | undefined }> = [];
  sockets.on("connection", (socket, request) => {
    upgrades.push({
      host: request.headers.host,
      authorization: request.headers.authorization,
    });
    socket.send(name);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  cleanups.push(
    () =>
      new Promise<void>((resolve) => {
        for (const client of sockets.clients) client.terminate();
        sockets.close();
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  );
  return { port: (server.address() as AddressInfo).port, requests, upgrades };
}

describe("the link port file", () => {
  it("sits beside the connector's configuration", () => {
    expect(connectorLinkPortPath()).toBe(path.join(directory, "connector.link"));
  });

  it("accepts only ports an unprivileged SSH forward can listen on", () => {
    expect(isLinkPort(1023)).toBe(false);
    expect(isLinkPort(1024)).toBe(true);
    expect(isLinkPort(65_535)).toBe(true);
    expect(isLinkPort(65_536)).toBe(false);
    expect(isLinkPort(23_456.5)).toBe(false);
    expect(isLinkPort(Number.NaN)).toBe(false);
  });

  it("writes, replaces and removes the port without leaving temporary files", async () => {
    expect(readLinkPort()).toBeNull();

    await writeLinkPort(23_456);
    expect(readLinkPort()).toBe(23_456);
    expect(await readFile(connectorLinkPortPath(), "utf8")).toBe("23456\n");

    await writeLinkPort(34_567);
    expect(readLinkPort()).toBe(34_567);
    expect(await readdir(directory)).toEqual(["connector.link"]);

    await removeLinkPort();
    expect(readLinkPort()).toBeNull();
    // Removing a port that is not there is not an error.
    await removeLinkPort();
  });

  it("refuses to write a port outside the range", async () => {
    await expect(writeLinkPort(80)).rejects.toThrow("Invalid link port.");
    await expect(writeLinkPort(70_000)).rejects.toThrow("Invalid link port.");
    expect(await readdir(directory)).toEqual([]);
  });

  it("reads a damaged or out-of-range file as no port", async () => {
    for (const content of ["", "abc", "80", "70000", "23456 extra", "-1", "2e4"]) {
      await writeFile(connectorLinkPortPath(), content);
      expect(readLinkPort()).toBeNull();
    }
    await writeFile(connectorLinkPortPath(), "  23456\n");
    expect(readLinkPort()).toBe(23_456);
  });
});

describe("a connector that reaches its server directly", () => {
  it("dials the server's own address and never reads a link port", async () => {
    // A stale file from an earlier linked pairing must not redirect anything.
    await writeLinkPort(23_456);
    const calls: Array<{ input: string; init?: RequestInit }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string, init?: RequestInit) => {
        calls.push({ input, init });
        return new Response("direct");
      }),
    );
    const route = new ServerRoute(false);

    expect(await (await route.fetch(`${SERVER}/api/x`, { method: "POST" })).text()).toBe(
      "direct",
    );
    expect(calls).toEqual([{ input: `${SERVER}/api/x`, init: { method: "POST" } }]);
    expect(route.socketOptions(false)).toEqual({});
    expect(route.socketOptions(true)).toEqual({});
  });
});

describe("a linked connector", () => {
  it("waits for its link instead of dialing the server when it has no port", async () => {
    const route = new ServerRoute(true);
    cleanups.push(() => route.close());

    await expect(route.fetch(`${SERVER}/api/x`)).rejects.toThrow(LINK_DOWN_MESSAGE);
    expect(() => route.socketOptions(false)).toThrow(LINK_DOWN_MESSAGE);
  });

  it("sends requests to the forwarded port while still naming the server", async () => {
    const link = await forwardedPort("first");
    await writeLinkPort(link.port);
    const route = new ServerRoute(true);
    cleanups.push(() => route.close());

    const response = await route.fetch(`${SERVER}/api/host-connectors/pair?x=1`, {
      method: "POST",
      body: "{}",
    });

    expect(await response.text()).toBe("first");
    expect(link.requests).toEqual([
      { host: "overtchat.test:4718", url: "/api/host-connectors/pair?x=1" },
    ]);
  });

  it("follows the port when the link moves to another one, without a restart", async () => {
    const first = await forwardedPort("first");
    const second = await forwardedPort("second");
    await writeLinkPort(first.port);
    const route = new ServerRoute(true);
    cleanups.push(() => route.close());

    expect(await (await route.fetch(`${SERVER}/a`)).text()).toBe("first");
    await writeLinkPort(second.port);
    expect(await (await route.fetch(`${SERVER}/b`)).text()).toBe("second");
    // The old port is used again as soon as the file names it.
    await writeLinkPort(first.port);
    expect(await (await route.fetch(`${SERVER}/c`)).text()).toBe("first");

    expect(first.requests.map((request) => request.url)).toEqual(["/a", "/c"]);
    expect(second.requests.map((request) => request.url)).toEqual(["/b"]);

    await removeLinkPort();
    await expect(route.fetch(`${SERVER}/d`)).rejects.toThrow(LINK_DOWN_MESSAGE);
  });

  it("opens its terminal socket through the forwarded port too", async () => {
    const link = await forwardedPort("terminal");
    await writeLinkPort(link.port);
    const route = new ServerRoute(true);
    cleanups.push(() => route.close());

    const socket = new WebSocket("ws://overtchat.test:4718/terminal?role=connector", {
      ...route.socketOptions(false),
      headers: { Authorization: "Bearer token" },
      handshakeTimeout: 5_000,
    });
    cleanups.push(() => socket.terminate());
    const [message] = (await once(socket, "message")) as [Buffer];

    expect(message.toString()).toBe("terminal");
    expect(link.upgrades).toEqual([
      { host: "overtchat.test:4718", authorization: "Bearer token" },
    ]);
  });
});
