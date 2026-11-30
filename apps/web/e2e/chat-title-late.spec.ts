import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test } from "@playwright/test";
import { openE2eDatabase, resetE2eDatabase, setupUrl } from "./helpers/database";

let modelServer: Server;
let modelBaseUrl: string;
let releaseTitle = () => {};
let titleRequests = 0;

test.beforeEach(() => {
  resetE2eDatabase();
  titleRequests = 0;
});

test.beforeAll(async () => {
  modelServer = createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.from(chunk));
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
      stream?: boolean;
    };
    const created = Math.floor(Date.now() / 1_000);

    // The title request is the only one that does not stream. It is held
    // until the test releases it, long after the reply has finished.
    if (!body.stream) {
      titleRequests += 1;
      await new Promise<void>((resolve) => {
        releaseTitle = resolve;
      });
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(
        JSON.stringify({
          id: "late-title",
          object: "chat.completion",
          created,
          model: "late-title-model",
          choices: [
            {
              index: 0,
              message: { role: "assistant", content: "Late Arriving Title" },
              finish_reason: "stop",
            },
          ],
          usage: { prompt_tokens: 5, completion_tokens: 3, total_tokens: 8 },
        }),
      );
      return;
    }

    response.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    });
    const event = (content: string, finishReason: string | null = null) => ({
      id: "late-title-response",
      object: "chat.completion.chunk",
      created,
      model: "late-title-model",
      choices: [
        {
          index: 0,
          delta: content ? { role: "assistant", content } : {},
          finish_reason: finishReason,
        },
      ],
    });
    response.write(`data: ${JSON.stringify(event("Reply is done."))}\n\n`);
    response.write(`data: ${JSON.stringify(event("", "stop"))}\n\n`);
    response.write(
      `data: ${JSON.stringify({
        id: "late-title-response",
        object: "chat.completion.chunk",
        created,
        model: "late-title-model",
        choices: [],
        usage: { prompt_tokens: 10, completion_tokens: 4, total_tokens: 14 },
      })}\n\n`,
    );
    response.end("data: [DONE]\n\n");
  });
  await new Promise<void>((resolve) => {
    modelServer.listen(0, "127.0.0.1", resolve);
  });
  const { port } = modelServer.address() as AddressInfo;
  modelBaseUrl = `http://127.0.0.1:${port}/v1`;
});

test.afterAll(async () => {
  releaseTitle();
  await new Promise<void>((resolve, reject) => {
    modelServer.close((error) => (error ? reject(error) : resolve()));
  });
});

function seedModel() {
  const database = openE2eDatabase();
  const now = Date.now();
  try {
    database
      .prepare(
        `INSERT INTO model_configs (
          id, label, provider_id, api_format, base_url, api_key, model,
          tool_calling_enabled, enabled, sort_order, created_at, updated_at
        ) VALUES (
          'late-title-model', 'Late Title Model', 'custom', 'openai-chat',
          ?, 'test-key', 'late-title-model', 1, 1, 0, ?, ?
        )`,
      )
      .run(modelBaseUrl, now, now);
  } finally {
    database.close();
  }
}

test("a slow title does not hold the reply open and still reaches the sidebar", async ({
  page,
}) => {
  await page.goto(await setupUrl());
  await page.locator("#name").fill("Late Title Tester");
  await page.locator("#email").fill("late-title@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/");
  seedModel();
  await page.reload();

  await page.getByPlaceholder("Message…").fill("Why is the sky blue?");
  await page.getByLabel("Send message").click();
  await expect(page.getByText("Reply is done.", { exact: true })).toBeVisible();

  // The title is still being generated, yet the reply is over: the composer
  // offers Send again and a second message can be typed and sent.
  await expect.poll(() => titleRequests).toBe(1);
  await expect(page.getByLabel("Send message")).toBeVisible();
  await expect(page.getByLabel("Stop generating")).toHaveCount(0);
  const sidebar = page.locator("[data-desktop-sidebar]");
  await expect(sidebar.getByText("Late Arriving Title")).toHaveCount(0);

  // Once the title lands, the sidebar picks it up with no further action.
  releaseTitle();
  await expect(sidebar.getByText("Late Arriving Title")).toBeVisible();
  expect(titleRequests).toBe(1);
});
