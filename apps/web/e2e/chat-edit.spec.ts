import { expect, test, type Page } from "@playwright/test";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { openE2eDatabase, resetE2eDatabase, setupUrl } from "./helpers/database";

test.beforeEach(resetE2eDatabase);

let modelServer: Server;
let modelBaseUrl: string;
let lastPrompt = "";

// Answers every request with one short reply and keeps the last user message.
test.beforeAll(async () => {
  modelServer = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    try {
      const request = JSON.parse(body) as {
        messages?: { role: string; content: unknown }[];
      };
      const user = request.messages?.filter((m) => m.role === "user").at(-1);
      lastPrompt = JSON.stringify(user?.content ?? "");
    } catch {
      lastPrompt = "";
    }
    const created = Math.floor(Date.now() / 1_000);
    const chunk = (delta: object, finish: string | null = null) =>
      `data: ${JSON.stringify({
        id: "edit-response",
        object: "chat.completion.chunk",
        created,
        model: "edit-test-model",
        choices: [{ index: 0, delta, finish_reason: finish }],
      })}\n\n`;
    res.writeHead(200, { "Content-Type": "text/event-stream", Connection: "keep-alive" });
    res.write(chunk({ role: "assistant", content: "Fresh answer." }));
    res.write(chunk({}, "stop"));
    res.end("data: [DONE]\n\n");
  });
  await new Promise<void>((resolve) => modelServer.listen(0, "127.0.0.1", resolve));
  const { port } = modelServer.address() as AddressInfo;
  modelBaseUrl = `http://127.0.0.1:${port}/v1`;
});

test.afterAll(async () => {
  await new Promise<void>((resolve, reject) =>
    modelServer.close((error) => (error ? reject(error) : resolve())),
  );
});

async function signUp(page: Page) {
  await page.goto(await setupUrl());
  await page.locator("#name").fill("Edit Admin");
  await page.locator("#email").fill("edit-admin@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/");
}

/** A model, and a chat of two exchanges. */
function seed() {
  const db = openE2eDatabase();
  const now = Date.now();
  try {
    const user = db.prepare("SELECT id FROM user LIMIT 1").get() as { id: string };
    db.prepare(
      `INSERT INTO model_configs (
        id, label, provider_id, api_format, base_url, api_key, model,
        tool_calling_enabled, enabled, sort_order, created_at, updated_at
      ) VALUES (
        'edit-model', 'Edit Model', 'custom', 'openai-chat',
        ?, 'test-key', 'edit-test-model', 1, 1, 0, ?, ?
      )`,
    ).run(modelBaseUrl, now, now);
    db.prepare(
      `INSERT INTO chats (id, user_id, title, created_at, updated_at)
       VALUES ('edit-chat', ?, 'Edit chat', 1, 1)`,
    ).run(user.id);
    const insert = db.prepare(
      `INSERT INTO messages (id, chat_id, role, parts, created_at)
       VALUES (?, 'edit-chat', ?, ?, ?)`,
    );
    const texts = ["First question", "First answer", "Second question", "Second answer"];
    texts.forEach((text, index) =>
      insert.run(
        `edit-${index}`,
        index % 2 === 0 ? "user" : "assistant",
        JSON.stringify([{ type: "text", text }]),
        index + 1,
      ),
    );
  } finally {
    db.close();
  }
}

async function startEditing(page: Page, text: string) {
  const bubble = page.getByText(text, { exact: true });
  await bubble.hover();
  const row = page.locator("div.group", { has: bubble }).last();
  await row.getByRole("button", { name: "Edit", exact: true }).click();
}

test("editing a message loads it into the composer and gives the draft back", async ({ page }) => {
  await signUp(page);
  seed();
  await page.goto("/chat/edit-chat");
  await expect(page.getByText("Second answer", { exact: true })).toBeVisible();
  const composer = page.getByPlaceholder(/^Message…/);
  await composer.fill("Unsent draft");

  // Cancelling leaves everything as it was.
  await startEditing(page, "First question");
  await expect(page.getByText("Editing message", { exact: true })).toBeVisible();
  await expect(composer).toHaveValue("First question");
  await expect(page.locator("[data-editing]")).toHaveCount(1);
  await composer.press("Escape");
  await expect(page.getByText("Editing message", { exact: true })).toHaveCount(0);
  await expect(composer).toHaveValue("Unsent draft");
  await expect(page.locator("[data-editing]")).toHaveCount(0);

  // Compacting waits for the edit, and a typed command does not turn the
  // message into it.
  await startEditing(page, "First question");
  await composer.fill("/compact");
  await expect(page.getByText("Send or cancel the edit first")).toBeVisible();
  await composer.press("Enter");
  await expect(page.getByText("Editing message", { exact: true })).toBeVisible();
  await composer.press("Escape");
  await composer.press("Enter");
  await expect(page.getByText("Editing message", { exact: true })).toBeVisible();
  await composer.press("Escape");
  await expect(page.getByText("Second answer", { exact: true })).toBeVisible();
  await expect(page.getByText("First question", { exact: true })).toBeVisible();
  await expect(composer).toHaveValue("Unsent draft");

  // Sending replaces the message and everything after it.
  await startEditing(page, "First question");
  await expect(composer).toHaveValue("First question");
  await composer.fill("Edited question");
  await composer.press("Enter");
  await expect(page.getByText("Fresh answer.", { exact: true })).toBeVisible();
  await expect(page.getByText("Edited question", { exact: true })).toBeVisible();
  for (const gone of ["First question", "First answer", "Second question", "Second answer"]) {
    await expect(page.getByText(gone, { exact: true })).toHaveCount(0);
  }
  expect(lastPrompt).toContain("Edited question");
  await expect(page.getByText("Editing message", { exact: true })).toHaveCount(0);
  await expect(composer).toHaveValue("Unsent draft");

  // The draft was never overwritten by the edit.
  await page.reload();
  await expect(page.getByPlaceholder(/^Message…/)).toHaveValue("Unsent draft");
});
