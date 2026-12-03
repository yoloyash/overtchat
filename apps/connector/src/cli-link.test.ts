import { execFile } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, it } from "vitest";

const cli = fileURLToPath(new URL("./cli.ts", import.meta.url));
const workspace = path.dirname(path.dirname(cli));

let directory: string;
const servers: http.Server[] = [];

beforeEach(async () => {
  directory = await mkdtemp(path.join(os.tmpdir(), "connector-cli-"));
});

afterEach(async () => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
  await rm(directory, { recursive: true, force: true });
});

/** Runs the real command line against a configuration of its own. */
function run(...args: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      ["--import", "tsx", cli, ...args],
      {
        cwd: workspace,
        timeout: 30_000,
        env: {
          ...process.env,
          HOME: directory,
          OVERTCHAT_CONNECTOR_CONFIG: path.join(directory, "connector.json"),
        },
      },
      (error, stdout, stderr) =>
        resolve({
          code: error ? (typeof error.code === "number" ? error.code : 1) : 0,
          stdout,
          stderr,
        }),
    );
  });
}

/** An OvertChat server that accepts one pairing code. */
async function pairingServer() {
  const requests: Array<{ host: string | undefined; url: string | undefined; body: unknown }> = [];
  const server = http.createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => (body += String(chunk)));
    request.on("end", () => {
      requests.push({ host: request.headers.host, url: request.url, body: JSON.parse(body) });
      response.setHeader("Content-Type", "application/json");
      response.end(JSON.stringify({ connectorId: "connector-laptop", token: "oct_connector-laptop.secret" }));
    });
  });
  servers.push(server);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return { port: (server.address() as AddressInfo).port, requests };
}

const linkFile = () => path.join(directory, "connector.link");
const config = async () =>
  JSON.parse(await readFile(path.join(directory, "connector.json"), "utf8")) as unknown;

it("reports no pairing and no link on a machine that was never set up", async () => {
  const status = await run("link-status");

  expect(status.code).toBe(0);
  expect(JSON.parse(status.stdout)).toEqual({
    version: expect.stringMatching(/^\d+\.\d+\.\d+/u),
    connectorId: null,
    serverUrl: null,
    linked: false,
    linkPort: null,
  });
}, 60_000);

it("changes the link port only for a real port", async () => {
  expect((await run("link-port", "--port", "23456")).code).toBe(0);
  expect(await readFile(linkFile(), "utf8")).toBe("23456\n");

  const refused = await run("link-port", "--port", "80");
  expect(refused.code).toBe(1);
  expect(refused.stderr).toContain("link-port requires --port.");
  // A refused port leaves the one in use alone.
  expect(await readFile(linkFile(), "utf8")).toBe("23456\n");
}, 120_000);

it("pairs through the forwarded port and remembers that it is linked", async () => {
  const forwarded = await pairingServer();

  // The address is the server as the installing connector knows it; from this
  // machine nothing answers there, and it is cleartext off loopback.
  const paired = await run(
    "pair",
    "--server", "http://overtchat.test:4718",
    "--pair-code", "ocp_pair.secret",
    "--name", "laptop",
    "--link-port", String(forwarded.port),
  );

  expect(paired.stderr).toBe("");
  expect(paired.code).toBe(0);
  expect(forwarded.requests).toEqual([
    {
      host: "overtchat.test:4718",
      url: "/api/host-connectors/pair",
      body: {
        pairCode: "ocp_pair.secret",
        name: "laptop",
        version: expect.stringMatching(/^\d+\.\d+\.\d+/u),
        // The server records a link only for a connector that says so.
        linked: true,
      },
    },
  ]);
  expect(await config()).toEqual({
    serverUrl: "http://overtchat.test:4718",
    connectorId: "connector-laptop",
    token: "oct_connector-laptop.secret",
    linked: true,
  });
  expect(JSON.parse((await run("link-status")).stdout)).toMatchObject({
    connectorId: "connector-laptop",
    linked: true,
    linkPort: forwarded.port,
  });

  // Pairing again by hand drops the link along with the old pairing.
  const direct = await pairingServer();
  const again = await run(
    "pair",
    "--server", `http://127.0.0.1:${direct.port}`,
    "--pair-code", "ocp_pair.second",
  );
  expect(again.code).toBe(0);
  expect(direct.requests).toHaveLength(1);
  expect(direct.requests[0]!.body).not.toHaveProperty("linked");
  expect(await config()).toEqual({
    serverUrl: `http://127.0.0.1:${direct.port}`,
    connectorId: "connector-laptop",
    token: "oct_connector-laptop.secret",
  });
  expect(existsSync(linkFile())).toBe(false);
}, 120_000);

it("refuses a link port that is not a port before contacting anything", async () => {
  const forwarded = await pairingServer();

  const refused = await run(
    "pair",
    "--server", "http://overtchat.test:4718",
    "--pair-code", "ocp_pair.secret",
    "--link-port", "ssh",
  );

  expect(refused.code).toBe(1);
  expect(refused.stderr).toContain("--link-port must be a port number.");
  expect(forwarded.requests).toEqual([]);
  expect(existsSync(path.join(directory, "connector.json"))).toBe(false);
  expect(existsSync(linkFile())).toBe(false);
}, 60_000);
