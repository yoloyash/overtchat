import { expect, test, type Page } from "@playwright/test";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { openE2eDatabase, resetE2eDatabase, setupUrl } from "./helpers/database";

test.beforeEach(resetE2eDatabase);

interface GatewayCall {
  model: string;
  kind: "chat" | "scoring" | "title";
}

let gateway: Server;
let gatewayOrigin: string;
const calls: GatewayCall[] = [];

interface ChatRequest {
  model?: string;
  stream?: boolean;
  messages?: Array<{ role: string; content: unknown }>;
}

function contentText(content: unknown): string {
  if (typeof content === "string") return content;
  return Array.isArray(content)
    ? content
        .map((part: { text?: string }) => part.text ?? "")
        .join("")
    : "";
}

/**
 * An endpoint without a key, like a model served on the same machine. It
 * answers a chat with its model's name, and scores a router's conditions from
 * the last user line it is shown, as JSON inside prose and a code fence.
 */
test.beforeAll(async () => {
  gateway = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const text = Buffer.concat(chunks).toString("utf8");
    const body = text ? (JSON.parse(text) as ChatRequest) : {};
    const model = body.model ?? "";
    const messages = (body.messages ?? []).map((message) => ({
      role: message.role,
      text: contentText(message.content),
    }));
    const scoring = messages.some((message) =>
      message.text.includes("estimate the probability from 0 to 1"),
    );
    const created = Math.floor(Date.now() / 1_000);
    const json = (status: number, value: unknown) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(value));
    };
    const completion = (content: string) =>
      json(200, {
        id: "reply",
        object: "chat.completion",
        created,
        model,
        choices: [
          { index: 0, message: { role: "assistant", content }, finish_reason: "stop" },
        ],
        usage: { prompt_tokens: 40, completion_tokens: 10, total_tokens: 50 },
      });

    if (body.stream) {
      calls.push({ model, kind: "chat" });
      res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" });
      for (const event of [
        { id: "c", object: "chat.completion.chunk", created, model,
          choices: [{ index: 0, delta: { role: "assistant", content: `Answer from ${model}` }, finish_reason: null }] },
        { id: "c", object: "chat.completion.chunk", created, model,
          choices: [{ index: 0, delta: {}, finish_reason: "stop" }] },
      ]) {
        res.write(`data: ${JSON.stringify(event)}\n\n`);
      }
      res.end("data: [DONE]\n\n");
      return;
    }
    if (!scoring) {
      calls.push({ model, kind: "title" });
      completion("A title");
      return;
    }

    calls.push({ model, kind: "scoring" });
    const prompt = messages.findLast((message) => message.role === "user")?.text ?? "";
    const { input } = JSON.parse(
      prompt.slice(0, prompt.lastIndexOf("\n\nAnswer with")),
    ) as { input: string };
    const lastUserLine =
      input.split("\n").findLast((line) => line.startsWith("USER: ")) ?? "";
    if (lastUserLine.includes("break the scoring")) {
      json(500, { error: { message: "The scoring model fell over." } });
      return;
    }
    const careful = lastUserLine.includes("theorem") ? 0.9 : 0.1;
    completion(
      `Here are the scores:\n\`\`\`json\n{"condition_1": ${careful}}\n\`\`\``,
    );
  });
  await new Promise<void>((resolve) => gateway.listen(0, "127.0.0.1", resolve));
  gatewayOrigin = `http://127.0.0.1:${(gateway.address() as AddressInfo).port}`;
});

test.afterAll(async () => {
  await new Promise<void>((resolve, reject) =>
    gateway.close((error) => (error ? reject(error) : resolve())),
  );
});

function seedModels() {
  const db = openE2eDatabase();
  const now = Date.now();
  try {
    const insert = db.prepare(`
      INSERT INTO model_configs (
        id, label, provider_id, api_format, base_url, model,
        tool_calling_enabled, enabled, sort_order, created_at, updated_at
      ) VALUES (?, ?, 'custom', 'openai-chat', ?, ?, 0, ?, ?, ?, ?)
    `);
    const baseUrl = `${gatewayOrigin}/v1`;
    insert.run("fast", "Fast", baseUrl, "fast-model", 1, 0, now, now);
    insert.run("smart", "Smart", baseUrl, "smart-model", 1, 1, now, now);
    // A model people cannot pick by hand can still be routed to.
    insert.run("coder", "Coder", baseUrl, "code-model", 0, 2, now, now);
  } finally {
    db.close();
  }
}

function rows<T>(sql: string, ...params: unknown[]): T[] {
  const db = openE2eDatabase();
  try {
    return db.prepare(sql).all(...params) as T[];
  } finally {
    db.close();
  }
}

async function createAdmin(page: Page) {
  await page.goto(await setupUrl());
  await page.locator("#name").fill("Router Admin");
  await page.locator("#email").fill("router-admin@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/", { timeout: 15_000 });
}

async function chooseModel(page: Page, select: string, model: RegExp) {
  await page.getByRole("combobox", { name: select, exact: true }).click();
  await page.getByRole("option", { name: model }).click();
}

async function sendMessage(page: Page, text: string) {
  const composer = page.getByPlaceholder("Message… or / for commands");
  await composer.fill(text);
  await composer.press("Enter");
}

const routedLabels = (page: Page) =>
  page.locator('[data-slot="message-routed-model"]');

test("an administrator adds a router and chats are answered by the model it picks", async ({
  page,
}) => {
  test.setTimeout(120_000);
  calls.length = 0;
  await createAdmin(page);
  seedModels();

  // The router is built in settings from the models already there.
  await page.goto("/settings/models");
  await page.getByRole("button", { name: "Add router" }).click();
  await page.waitForURL("**/settings/models/new-router");
  await page.locator("#router-label").fill("Auto");

  await page.getByRole("button", { name: "Add pattern" }).click();
  await page.getByLabel("Pattern 1", { exact: true }).fill("^/code(");
  await chooseModel(page, "Model for Pattern 1", /Coder/);
  await page.getByRole("button", { name: "Add condition" }).click();
  await page
    .getByLabel("Condition 1", { exact: true })
    .fill("the request needs careful, multi-step reasoning");
  await chooseModel(page, "Model for Condition 1", /Smart/);

  // What is missing or malformed is named before anything is saved.
  const save = page.getByRole("button", { name: "Add router" });
  await save.click();
  await expect(
    page.getByText("^/code( is not a valid regular expression."),
  ).toBeVisible();
  await page.getByLabel("Pattern 1", { exact: true }).fill("^/code\\b");
  await save.click();
  await expect(page.getByText("Choose a default model.")).toBeVisible();
  await chooseModel(page, "Default model", /Fast/);
  await save.click();
  await expect(
    page.getByText("Choose a scoring model for the conditions."),
  ).toBeVisible();
  await chooseModel(page, "Scoring model", /Fast/);
  await expect(page.locator("#router-threshold")).toHaveValue("0.5");
  await save.click();

  await page.waitForURL("**/settings/models");
  const [router] = rows<{ id: string; router: string; enabled: number }>(
    "SELECT id, router, enabled FROM model_configs WHERE router IS NOT NULL",
  );
  expect(router.enabled).toBe(1);
  expect(JSON.parse(router.router)).toEqual({
    patterns: [{ pattern: "^/code\\b", modelConfigId: "coder" }],
    conditions: [
      {
        condition: "the request needs careful, multi-step reasoning",
        modelConfigId: "smart",
      },
    ],
    defaultModelConfigId: "fast",
    scoring: { modelConfigId: "fast", threshold: 0.5 },
  });
  await expect(page.getByLabel("Edit Auto")).toBeVisible();

  // A settings screen that does not know routers is not shown one, and the
  // order it saves leaves the router where it is.
  const older = await (await page.request.get("/api/model-configs?admin=1")).json();
  expect(older.modelConfigs.map((model: { id: string }) => model.id)).toEqual([
    "fast",
    "smart",
    "coder",
  ]);
  expect(
    (
      await page.request.put("/api/model-configs/order", {
        data: { modelIds: ["fast", "smart", "coder"] },
      })
    ).status(),
  ).toBe(200);

  // Everyone picks it in a chat like a model, by its ordinary ID.
  const listed = await (await page.request.get("/api/model-configs")).json();
  expect(listed.modelConfigs.map((model: { label: string }) => model.label)).toEqual([
    "Fast",
    "Smart",
    "Auto",
  ]);

  await page.goto("/");
  await page.getByRole("button", { name: "Fast", exact: true }).click();
  await page.getByRole("menuitem", { name: "Auto", exact: true }).click();
  await expect(page.getByRole("button", { name: "Auto", exact: true })).toBeVisible();

  // A pattern match is answered without a scoring call.
  await sendMessage(page, "/code a parser for dates");
  await expect(page.getByText("Answer from code-model")).toBeVisible();
  await page.waitForURL(/\/chat\//);
  await expect(routedLabels(page)).toHaveText(["Coder"]);
  expect(calls.filter((call) => call.kind === "scoring")).toEqual([]);
  expect(calls.find((call) => call.kind === "chat")).toEqual({
    model: "code-model",
    kind: "chat",
  });
  // The title is written by the model that answered.
  await expect
    .poll(() => calls.filter((call) => call.kind === "title"))
    .toEqual([{ model: "code-model", kind: "title" }]);

  // A router can be someone's default model like any other.
  await page.getByRole("button", { name: "Auto", exact: true }).click();
  await page.getByRole("menuitem", { name: "Set as default", exact: true }).click();
  await expect(
    page.getByRole("menuitem", { name: "Clear default", exact: true }),
  ).toBeEnabled();
  await page.keyboard.press("Escape");

  // Without a match the conditions are scored once, and the likeliest wins.
  calls.length = 0;
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Auto", exact: true })).toBeVisible();
  await sendMessage(page, "Prove this theorem step by step");
  await expect(page.getByText("Answer from smart-model")).toBeVisible();
  await page.waitForURL(/\/chat\//);
  await expect(routedLabels(page)).toHaveText(["Smart"]);
  expect(calls.filter((call) => call.kind !== "title")).toEqual([
    { model: "fast-model", kind: "scoring" },
    { model: "smart-model", kind: "chat" },
  ]);

  // The chat stays on the router: its next message is routed again, and one
  // that no condition fits goes to the default model.
  await sendMessage(page, "thanks, that is all");
  await expect(page.getByText("Answer from fast-model")).toBeVisible();
  await expect(routedLabels(page)).toHaveText(["Smart", "Fast"]);

  // Scoring that fails does not fail the reply.
  await sendMessage(page, "please break the scoring");
  await expect(page.getByText("Answer from fast-model")).toHaveCount(2);
  await expect(routedLabels(page)).toHaveText(["Smart", "Fast", "Fast"]);

  // What was picked is saved with each reply, and scoring is on the record.
  const chatId = new URL(page.url()).pathname.split("/").pop() ?? "";
  await page.reload();
  await expect(routedLabels(page)).toHaveText(["Smart", "Fast", "Fast"]);
  await expect(page.getByRole("button", { name: "Auto", exact: true })).toBeVisible();
  expect(
    rows<{ model_config_id: string }>(
      "SELECT model_config_id FROM chats WHERE id = ?",
      chatId,
    ),
  ).toEqual([{ model_config_id: router.id }]);
  expect(
    rows<{ metadata: string }>(
      "SELECT metadata FROM messages WHERE chat_id = ? AND role = 'assistant' ORDER BY created_at",
      chatId,
    ).map(({ metadata }) => JSON.parse(metadata).routing),
  ).toEqual([
    { modelConfigId: "smart", modelLabel: "Smart", rule: "condition" },
    { modelConfigId: "fast", modelLabel: "Fast", rule: "default" },
    { modelConfigId: "fast", modelLabel: "Fast", rule: "default" },
  ]);
  expect(
    rows<{ context: string; model: string; total_tokens: number }>(
      "SELECT context, model, total_tokens FROM generation_usage WHERE chat_id = ? AND context = 'routing'",
      chatId,
    ),
  ).toEqual([
    { context: "routing", model: "fast-model", total_tokens: 50 },
    { context: "routing", model: "fast-model", total_tokens: 50 },
  ]);

  // Deleting the default model says what it does to routers and switches the
  // router off; the chat picker no longer offers it.
  await page.goto("/settings/models");
  await page.getByLabel("Delete Fast").click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText(
    "one that has it as its default model is switched off.",
  );
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByRole("switch", { name: "Enable Auto" })).toBeVisible();
  const afterDelete = await (await page.request.get("/api/model-configs")).json();
  expect(
    afterDelete.modelConfigs.map((model: { label: string }) => model.label),
  ).toEqual(["Smart"]);

  // The editor shows what is gone and saves once it is replaced. The
  // condition outlived the model that scored it.
  await page.getByLabel("Edit Auto").click();
  for (const select of ["Default model", "Scoring model"]) {
    await expect(
      page.getByRole("combobox", { name: select, exact: true }),
    ).toContainText("Deleted model");
  }
  await expect(page.getByLabel("Condition 1", { exact: true })).toHaveValue(
    "the request needs careful, multi-step reasoning",
  );
  await chooseModel(page, "Default model", /Smart/);
  await page.getByRole("switch", { name: "Available in chat" }).click();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(
    page.getByText("A model this router uses no longer exists"),
  ).toBeVisible();
  await chooseModel(page, "Scoring model", /Smart/);
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.waitForURL("**/settings/models");
  await expect(page.getByRole("switch", { name: "Disable Auto" })).toBeVisible();
  expect(
    JSON.parse(
      rows<{ router: string }>(
        "SELECT router FROM model_configs WHERE id = ?",
        router.id,
      )[0].router,
    ),
  ).toEqual({
    patterns: [{ pattern: "^/code\\b", modelConfigId: "coder" }],
    conditions: [
      {
        condition: "the request needs careful, multi-step reasoning",
        modelConfigId: "smart",
      },
    ],
    defaultModelConfigId: "smart",
    scoring: { modelConfigId: "smart", threshold: 0.5 },
  });
});
