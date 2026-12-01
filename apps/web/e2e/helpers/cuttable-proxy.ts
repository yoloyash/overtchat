import {
  createServer,
  request as httpRequest,
  type IncomingMessage,
  type Server,
} from "node:http";
import type { AddressInfo, Socket } from "node:net";

/**
 * An HTTP proxy between the browser and the app that a test can cut, to lose
 * a connection the way a network does: every open socket is destroyed, and
 * nothing gets through until the proxy is restored. The browser's own offline
 * switch does not do this; it leaves an open response stream alone.
 */
export async function startCuttableProxy() {
  const sockets = new Set<Socket>();
  const upstreams = new Set<IncomingMessage>();
  let down = false;
  let forgetful = false;
  const server: Server = createServer((request, response) => {
    if (
      forgetful &&
      request.method === "GET" &&
      /\/api\/chat\/[^/]+\/stream$/u.test(new URL(request.url!).pathname)
    ) {
      response.writeHead(204).end();
      return;
    }
    const upstream = httpRequest(
      request.url!,
      { method: request.method, headers: request.headers },
      (answer) => {
        upstreams.add(answer);
        answer.on("close", () => upstreams.delete(answer));
        response.writeHead(answer.statusCode ?? 502, answer.headers);
        response.flushHeaders();
        answer.pipe(response);
      },
    );
    upstream.on("error", () => response.destroy());
    response.on("close", () => upstream.destroy());
    request.pipe(upstream);
  });
  server.on("connection", (socket) => {
    if (down) {
      socket.destroy();
      return;
    }
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;

  return {
    /** For Playwright's `proxy` option; loopback is proxied too. */
    options: { server: `http://127.0.0.1:${port}`, bypass: "<-loopback>" },
    /** Breaks every connection and refuses new ones. */
    cut() {
      down = true;
      for (const socket of sockets) socket.destroy();
      for (const answer of upstreams) answer.destroy();
    },
    restore() {
      down = false;
      forgetful = false;
    },
    /**
     * Answers every read of a reply the way the app does once it has dropped
     * the reply's events: there is nothing to read.
     */
    forgetReplies() {
      forgetful = true;
    },
    async close() {
      for (const socket of sockets) socket.destroy();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
