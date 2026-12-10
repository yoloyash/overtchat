import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { resetE2eDatabase, setupUrl } from "./helpers/database";

// One MCP server with three tools, and a model that only records which
// tools each request offered it.
let server: Server;
let baseUrl: string;
let offered: string[][];

const TOOLS = [
  { name: "read_notes", description: "Read the notes in a folder" },
  { name: "create_note", description: "Create a note" },
  { name: "delete_note", description: "" },
];

test.beforeAll(async () => {
  server = createServer(async (req, res) => {
    if (req.method !== "POST") {
      res.writeHead(405).end();
      return;
    }
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const body = JSON.parse(Buffer.concat(chunks).toString());
    res.setHeader("Content-Type", "application/json");
    if (req.url === "/mcp") {
      if (body.id === undefined) {
        res.writeHead(202).end();
        return;
      }
      let result: unknown = {};
      if (body.method === "initialize") {
        result = {
          protocolVersion: body.params.protocolVersion,
          capabilities: { tools: {} },
          serverInfo: { name: "tool-switches-fixture", version: "1" },
        };
      } else if (body.method === "tools/list") {
        result = {
          tools: TOOLS.map((tool) => ({
            ...tool,
            inputSchema: {
              type: "object",
              properties: {},
              additionalProperties: false,
            },
          })),
        };
      }
      res.end(JSON.stringify({ jsonrpc: "2.0", id: body.id, result }));
      return;
    }
    if (!body.stream) {
      res.end(
        JSON.stringify({
          id: randomUUID(),
          object: "chat.completion",
          created: 1,
          model: "fixture",
          choices: [
            {
              index: 0,
              message: { role: "assistant", content: "Tool check" },
              finish_reason: "stop",
            },
          ],
        }),
      );
      return;
    }
    offered.push(
      (body.tools ?? [])
        .map((tool: { function: { name: string } }) => tool.function.name)
        .filter((name: string) => name.startsWith("mcp__"))
        .sort(),
    );
    res.setHeader("Content-Type", "text/event-stream");
    const send = (delta: unknown, finish: string | null) =>
      res.write(
        `data: ${JSON.stringify({
          id: randomUUID(),
          object: "chat.completion.chunk",
          created: 1,
          model: "fixture",
          choices: [{ index: 0, delta, finish_reason: finish }],
        })}\n\n`,
      );
    send({ role: "assistant", content: `Reply ${offered.length}.` }, null);
    send({}, "stop");
    res.end("data: [DONE]\n\n");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

test.afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

async function removeServers(page: Page) {
  const { mcpServers } = (await (
    await page.request.get("/api/mcp-servers")
  ).json()) as { mcpServers: { id: string }[] };
  for (const { id } of mcpServers) {
    await page.request.delete(`/api/mcp-servers/${id}`);
  }
}

async function ask(page: Page, text: string) {
  const replies = offered.length;
  await page.goto("/");
  await page.getByPlaceholder("Message…").fill(text);
  await page.getByLabel("Send message").click();
  await expect(
    page.getByText(`Reply ${replies + 1}.`, { exact: true }),
  ).toBeVisible({ timeout: 30000 });
  return offered.at(-1);
}

const toolSwitch = (page: Page, name: string) =>
  page.getByRole("switch", { name: `Give models ${name}` });

test("an administrator switches off a server's tools, and no chat is given them", async ({
  page,
}) => {
  resetE2eDatabase();
  offered = [];
  await page.goto(await setupUrl());
  await page.locator("#name").fill("Tools Admin");
  await page.locator("#email").fill("tools-admin@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/");
  await removeServers(page);
  const api = page.request;
  const modelResponse = await api.post("/api/model-configs", {
    data: {
      label: "Tools fixture",
      providerId: "custom",
      apiFormat: "openai-chat",
      baseUrl: `${baseUrl}/v1`,
      model: "tools-fixture",
      apiKey: "test",
      contextWindow: 32000,
      toolCallingEnabled: true,
      enabled: true,
    },
  });
  expect(modelResponse.ok()).toBeTruthy();
  const created = await api.post("/api/mcp-servers", {
    data: {
      name: "Notes",
      availability: "everyone",
      config: { transport: "http", url: `${baseUrl}/mcp` },
    },
  });
  expect(created.ok()).toBeTruthy();
  const { id } = (await created.json()).mcpServer;

  await test.step("every tool is on to begin with", async () => {
    expect(await ask(page, "First message")).toEqual([
      "mcp__Notes__create_note",
      "mcp__Notes__delete_note",
      "mcp__Notes__read_notes",
    ]);
  });

  await test.step("the editor lists the server's tools with a switch each", async () => {
    await page.goto(`/settings/tools/mcp/${id}`);
    await expect(page.getByRole("heading", { name: "Tools" })).toBeVisible();
    for (const tool of TOOLS) {
      await expect(toolSwitch(page, tool.name)).toBeChecked();
    }
    await expect(page.getByText("Read the notes in a folder")).toBeVisible();
    await toolSwitch(page, "create_note").click();
    await toolSwitch(page, "delete_note").click();
    await expect(toolSwitch(page, "delete_note")).not.toBeChecked();
    await page.getByRole("button", { name: "Save changes" }).click();
    await page.waitForURL("**/settings/tools");
  });

  await test.step("the server's count says how many are on", async () => {
    // The editor already asked the server for its tools, so the count shows.
    await expect(page.getByText("1 of 3 tools on")).toBeVisible();
  });

  await test.step("chats are given only the tools left on", async () => {
    expect(await ask(page, "Second message")).toEqual([
      "mcp__Notes__read_notes",
    ]);
  });

  await test.step("changing who may use the server keeps its tools off", async () => {
    const response = await api.patch(`/api/mcp-servers/${id}`, {
      data: {
        name: "Notes",
        availability: "admins",
        config: { transport: "http", url: `${baseUrl}/mcp` },
      },
    });
    expect(response.ok()).toBeTruthy();
    expect((await response.json()).mcpServer.disabledTools).toEqual([
      "create_note",
      "delete_note",
    ]);
  });

  await test.step("a tool switched back on returns", async () => {
    await page.goto(`/settings/tools/mcp/${id}`);
    await expect(toolSwitch(page, "create_note")).not.toBeChecked();
    await expect(toolSwitch(page, "read_notes")).toBeChecked();
    await toolSwitch(page, "create_note").click();
    await page.getByRole("button", { name: "Save changes" }).click();
    await page.waitForURL("**/settings/tools");
    expect(await ask(page, "Third message")).toEqual([
      "mcp__Notes__create_note",
      "mcp__Notes__read_notes",
    ]);
  });

  await test.step("a server that cannot be reached keeps its switches as saved", async () => {
    const unreachable = await api.post("/api/mcp-servers", {
      data: {
        name: "Unreachable",
        availability: "everyone",
        config: { transport: "http", url: "http://127.0.0.1:1/mcp" },
        disabledTools: ["old_tool"],
      },
    });
    expect(unreachable.ok()).toBeTruthy();
    const other = (await unreachable.json()).mcpServer;
    await page.goto(`/settings/tools/mcp/${other.id}`);
    await expect(
      page.getByText(/Could not list this server’s tools/),
    ).toBeVisible({ timeout: 30000 });
    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
    await page.getByRole("button", { name: "Save changes" }).click();
    await page.waitForURL("**/settings/tools");
    const saved = (await (await api.get("/api/mcp-servers")).json()).mcpServers.find(
      (item: { id: string }) => item.id === other.id,
    );
    expect(saved.disabledTools).toEqual(["old_tool"]);
  });

  await removeServers(page);
});
