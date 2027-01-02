import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test, type Page } from "@playwright/test";
import {
  openE2eDatabase,
  resetE2eDatabase,
  setupUrl,
} from "./helpers/database";

let server: Server;
let origin: string;
/** Whether the server also lists its models without the `/v1` prefix. */
let listsAtRoot = true;
const requests: string[] = [];

/**
 * A model server that, like some model-swapping proxies, lists its models with
 * or without the `/v1` prefix but serves chat only under it. Under `/plain` it
 * is a gateway whose API has no version path.
 */
test.beforeAll(async () => {
  server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const text = Buffer.concat(chunks).toString("utf8");
    const path = req.url ?? "";
    requests.push(`${req.method} ${path}`);
    if (
      req.method === "GET" &&
      (path === "/v1/models" ||
        path === "/plain/models" ||
        (listsAtRoot && path === "/models"))
    ) {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ object: "list", data: [{ id: "swap-model" }] }));
      return;
    }
    if (req.method !== "POST" || path !== "/v1/chat/completions") {
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("404 page not found\n");
      return;
    }
    const created = Math.floor(Date.now() / 1_000);
    if (!(JSON.parse(text) as { stream?: boolean }).stream) {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          id: "reply",
          object: "chat.completion",
          created,
          model: "swap-model",
          choices: [
            { index: 0, message: { role: "assistant", content: "Test reply" }, finish_reason: "stop" },
          ],
        }),
      );
      return;
    }
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" });
    for (const event of [
      { id: "c", object: "chat.completion.chunk", created, model: "swap-model",
        choices: [{ index: 0, delta: { role: "assistant", content: "Served under v1" }, finish_reason: null }] },
      { id: "c", object: "chat.completion.chunk", created, model: "swap-model",
        choices: [{ index: 0, delta: {}, finish_reason: "stop" }] },
    ]) {
      res.write(`data: ${JSON.stringify(event)}\n\n`);
    }
    res.end("data: [DONE]\n\n");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

test.afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

test.beforeEach(async ({ page }) => {
  resetE2eDatabase();
  listsAtRoot = true;
  requests.length = 0;
  await page.goto(await setupUrl());
  await page.locator("#name").fill("Endpoint Admin");
  await page.locator("#email").fill("endpoint@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/");
});

function savedModel() {
  const db = openE2eDatabase();
  try {
    return db
      .prepare(
        `SELECT base_url AS baseUrl, context_window AS contextWindow,
                system_prompt AS systemPrompt
         FROM model_configs WHERE model = 'swap-model'`,
      )
      .get() as
      | { baseUrl: string; contextWindow: number | null; systemPrompt: string | null }
      | undefined;
  } finally {
    db.close();
  }
}

async function chooseCustomProvider(page: Page) {
  await page.locator("#p-provider").click();
  await page.getByRole("option", { name: "Custom", exact: true }).click();
}

for (const atRoot of [true, false]) {
  test(`an endpoint entered without /v1 is saved with it (${atRoot ? "models also listed" : "nothing served"} without it)`, async ({
    page,
  }) => {
    listsAtRoot = atRoot;
    await page.goto("/settings/models/new");
    await chooseCustomProvider(page);
    await page.locator("#p-base-url").fill(origin);

    // The models load on their own, and the field takes the path chat is under.
    await expect(page.getByText("1 model fetched")).toBeVisible();
    await expect(page.locator("#p-base-url")).toHaveValue(`${origin}/v1`);
    // The corrected endpoint is not fetched a second time.
    await page.waitForTimeout(1_000);
    expect(requests).toEqual(["GET /v1/models"]);

    await page.locator("#p-model").click();
    await page.getByRole("option", { name: "swap-model" }).click();
    await page.keyboard.press("Escape");
    await page.getByRole("switch", { name: "Disable tool calling" }).click();
    await page.getByRole("button", { name: "Test connection" }).click();
    await expect(page.getByText("Test reply")).toBeVisible();
    await page.getByRole("button", { name: "Add model", exact: true }).click();
    await page.waitForURL("**/settings/models");
    expect(savedModel()?.baseUrl).toBe(`${origin}/v1`);

    await page.goto("/");
    const composer = page.getByPlaceholder("Message… or / for commands");
    await composer.fill("Hello");
    await composer.press("Enter");
    await expect(page.getByText("Served under v1")).toBeVisible();
  });
}

test("fetching models for a saved model corrects its endpoint and keeps its settings", async ({
  page,
}) => {
  const created = await page.request.post("/api/model-configs", {
    data: {
      label: "Swap",
      providerId: "custom",
      apiFormat: "openai-chat",
      baseUrl: origin,
      apiKey: null,
      model: "swap-model",
      contextWindow: 16_384,
      systemPrompt: "Answer briefly.",
      toolCallingEnabled: false,
    },
  });
  expect(created.ok()).toBe(true);
  const { modelConfig } = (await created.json()) as { modelConfig: { id: string } };

  await page.goto(`/settings/models/${modelConfig.id}`);
  await expect(page.locator("#p-base-url")).toHaveValue(origin);
  await page.getByRole("button", { name: "Fetch", exact: true }).click();
  await expect(page.getByText("1 model fetched")).toBeVisible();
  await expect(page.locator("#p-base-url")).toHaveValue(`${origin}/v1`);

  await page.getByRole("button", { name: "Save changes" }).click();
  await page.waitForURL("**/settings/models");
  expect(savedModel()).toEqual({
    baseUrl: `${origin}/v1`,
    contextWindow: 16_384,
    systemPrompt: "Answer briefly.",
  });
});

test("an endpoint entered with a path is used as entered", async ({ page }) => {
  await page.goto("/settings/models/new");
  await chooseCustomProvider(page);
  await page.locator("#p-base-url").fill(`${origin}/plain`);
  await expect(page.getByText("1 model fetched")).toBeVisible();
  expect(requests).toEqual(["GET /plain/models"]);
  await expect(page.locator("#p-base-url")).toHaveValue(`${origin}/plain`);
});
