import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { resetE2eDatabase, setupUrl } from "./helpers/database";

// Two MCP servers with one tool each, and a model that only records which
// tools each request offered it.
let server: Server;
let baseUrl: string;
let offered: string[][];

const SERVER_TOOLS: Record<string, string> = {
  "/mcp/notes": "read_notes",
  "/mcp/home": "set_lights",
};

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
    const toolName = SERVER_TOOLS[req.url ?? ""];
    if (toolName) {
      if (body.id === undefined) {
        res.writeHead(202).end();
        return;
      }
      const result =
        body.method === "initialize"
          ? {
              protocolVersion: body.params.protocolVersion,
              capabilities: { tools: {} },
              serverInfo: { name: "chat-servers-fixture", version: "1" },
            }
          : body.method === "tools/list"
            ? {
                tools: [
                  {
                    name: toolName,
                    description: `Fixture tool ${toolName}`,
                    inputSchema: {
                      type: "object",
                      properties: {},
                      additionalProperties: false,
                    },
                  },
                ],
              }
            : {};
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
              message: { role: "assistant", content: "Server check" },
              finish_reason: "stop",
            },
          ],
        }),
      );
      return;
    }
    const names: string[] = (body.tools ?? [])
      .map((tool: { function: { name: string } }) => tool.function.name)
      .filter((name: string) => name.startsWith("mcp__"))
      .sort();
    offered.push(names);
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

/** Signs up the first account and removes servers an earlier spec left. */
async function signUp(page: Page) {
  resetE2eDatabase();
  offered = [];
  await page.goto(await setupUrl());
  await page.locator("#name").fill("Servers Tester");
  await page.locator("#email").fill("servers@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/");
  await removeServers(page);
}

async function removeServers(page: Page) {
  const { mcpServers } = (await (
    await page.request.get("/api/mcp-servers")
  ).json()) as { mcpServers: { id: string }[] };
  for (const { id } of mcpServers) {
    await page.request.delete(`/api/mcp-servers/${id}`);
  }
}

const NOTES = "mcp__Notes__read_notes";
const HOME = "mcp__Home__set_lights";

async function send(page: Page, text: string) {
  const replies = offered.length;
  await page.getByPlaceholder("Message…").fill(text);
  await page.getByLabel("Send message").click();
  await expect(
    page.getByText(`Reply ${replies + 1}.`, { exact: true }),
  ).toBeVisible({ timeout: 30000 });
}

function serversRow(page: Page) {
  return page.getByRole("menuitem", { name: /MCP servers/ });
}

test("a chat keeps the MCP servers switched for it, and other chats follow the settings", async ({
  page,
}) => {
  await signUp(page);
  const api = page.request;
  const modelResponse = await api.post("/api/model-configs", {
    data: {
      label: "Servers fixture",
      providerId: "custom",
      apiFormat: "openai-chat",
      baseUrl: `${baseUrl}/v1`,
      model: "servers-fixture",
      apiKey: "test",
      contextWindow: 32000,
      toolCallingEnabled: true,
      enabled: true,
    },
  });
  expect(modelResponse.ok()).toBeTruthy();
  const model = (await modelResponse.json()).modelConfig;
  expect(
    (
      await api.put("/api/model-preferences", {
        data: { defaultModelId: model.id },
      })
    ).ok(),
  ).toBeTruthy();
  const ids: Record<string, string> = {};
  for (const [name, path] of [
    ["Notes", "/mcp/notes"],
    ["Home", "/mcp/home"],
  ]) {
    const response = await api.post("/api/mcp-servers", {
      data: {
        name,
        availability: "everyone",
        config: { transport: "http", url: `${baseUrl}${path}` },
      },
    });
    expect(response.ok()).toBeTruthy();
    ids[name] = (await response.json()).mcpServer.id;
  }
  // Home is off in the user's settings, so chats start without it.
  expect(
    (
      await api.patch(`/api/mcp-server-preferences/${ids.Home}`, {
        data: { enabled: false },
      })
    ).ok(),
  ).toBeTruthy();
  await page.goto("/");

  await test.step("a new chat is given the servers on in settings", async () => {
    await send(page, "First message");
    expect(offered.at(-1)).toEqual([NOTES]);
  });
  const chatUrl = page.url();
  const chatId = chatUrl.split("/chat/")[1];
  expect(chatId).toBeTruthy();

  await test.step("the + menu turns a server on for this chat", async () => {
    await page.getByLabel("Add to message").click();
    await expect(serversRow(page)).toContainText("1 of 2 on in this chat");
    await serversRow(page).click();
    const home = page.getByRole("menuitemcheckbox", { name: "Home" });
    await expect(home).toHaveAttribute("aria-checked", "false");
    await expect(
      page.getByRole("menuitemcheckbox", { name: "Notes" }),
    ).toHaveAttribute("aria-checked", "true");
    await home.click();
    // The list stays open, so several servers can be switched at once.
    await expect(home).toHaveAttribute("aria-checked", "true");
    await expect(serversRow(page)).toContainText("2 of 2 on in this chat");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await send(page, "Second message");
    expect(offered.at(-1)).toEqual([HOME, NOTES]);
  });

  await test.step("the chat still has its servers after a reload", async () => {
    await page.reload();
    await page.getByLabel("Add to message").click();
    await expect(serversRow(page)).toContainText("2 of 2 on in this chat");
    await page.keyboard.press("Escape");
  });

  await test.step("/mcp switches a server off from the keyboard", async () => {
    const input = page.getByPlaceholder("Message…");
    await input.pressSequentially("/mcp no");
    const list = page.getByRole("listbox", { name: "MCP servers" });
    await expect(list.getByRole("option")).toHaveCount(1);
    await expect(list.getByRole("option", { name: "Notes" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await input.press("Enter");
    await expect(list).toBeHidden();
    await expect(input).toHaveValue("");
    await send(page, "Third message");
    expect(offered.at(-1)).toEqual([HOME]);
  });

  await test.step("a client that says nothing leaves the chat its servers", async () => {
    const response = await api.post("/api/chat", {
      headers: { Accept: "application/json" },
      data: {
        modelConfigId: model.id,
        chatId,
        clientRequestId: randomUUID(),
        action: { type: "submit" },
        messages: [
          {
            id: randomUUID(),
            role: "user",
            parts: [{ type: "text", text: "From a client without the picker" }],
          },
        ],
      },
    });
    expect(response.status()).toBe(200);
    await expect.poll(() => offered.length).toBe(4);
    expect(offered.at(-1)).toEqual([HOME]);
    await expect
      .poll(async () =>
        (await (await api.get(`/api/chat/${chatId}/stream/status`)).json())
          .active,
      )
      .toBe(false);
  });

  await test.step("the chat's messages say which servers it has", async () => {
    const page_ = await (
      await api.get(`/api/chat/${chatId}/messages?limit=50`)
    ).json();
    expect(page_.mcpServerIds).toEqual([ids.Home]);
  });

  await test.step("another new chat follows the settings again", async () => {
    await page.goto("/");
    await page.getByLabel("Add to message").click();
    await expect(serversRow(page)).toContainText("1 of 2 on in this chat");
    await page.keyboard.press("Escape");
    await send(page, "Fresh chat");
    expect(offered.at(-1)).toEqual([NOTES]);
    const fresh = await (
      await api.get(`/api/chat/${page.url().split("/chat/")[1]}/messages?limit=50`)
    ).json();
    expect(fresh).not.toHaveProperty("mcpServerIds");
  });
  await removeServers(page);
});

test("MCP servers are not offered for a model without tool calling", async ({
  page,
}) => {
  await signUp(page);
  const api = page.request;
  const modelResponse = await api.post("/api/model-configs", {
    data: {
      label: "No tools fixture",
      providerId: "custom",
      apiFormat: "openai-chat",
      baseUrl: `${baseUrl}/v1`,
      model: "no-tools-fixture",
      apiKey: "test",
      contextWindow: 32000,
      toolCallingEnabled: false,
      enabled: true,
    },
  });
  expect(modelResponse.ok()).toBeTruthy();
  expect(
    (
      await api.post("/api/mcp-servers", {
        data: {
          name: "Notes",
          availability: "everyone",
          config: { transport: "http", url: `${baseUrl}/mcp/notes` },
        },
      })
    ).ok(),
  ).toBeTruthy();
  await page.goto("/");

  await page.getByLabel("Add to message").click();
  await expect(serversRow(page)).toContainText(
    "MCP servers are unavailable for this model",
  );
  await expect(serversRow(page)).toHaveAttribute("aria-disabled", "true");
  await page.keyboard.press("Escape");
  const input = page.getByPlaceholder("Message…");
  await input.pressSequentially("/mcp");
  await expect(page.getByRole("option", { name: /MCP servers/ })).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  await removeServers(page);
});
