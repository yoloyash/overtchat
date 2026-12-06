import { expect, test, type Page } from "@playwright/test";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { openE2eDatabase, resetE2eDatabase, setupUrl } from "./helpers/database";

test.beforeEach(resetE2eDatabase);

let modelServer: Server;
let modelBaseUrl: string;

test.beforeAll(async () => {
  modelServer = createServer(async (req, res) => {
    for await (const chunk of req) {
      // Consume the request before responding.
      void chunk;
    }
    const chunk = (delta: object, finishReason: string | null) =>
      `data: ${JSON.stringify({
        id: "chat-fork-response",
        object: "chat.completion.chunk",
        created: Math.floor(Date.now() / 1_000),
        model: "chat-fork-test-model",
        choices: [{ index: 0, delta, finish_reason: finishReason }],
      })}\n\n`;
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    });
    res.write(chunk({ role: "assistant", content: "Model answer" }, null));
    res.write(chunk({}, "stop"));
    res.end("data: [DONE]\n\n");
  });
  await new Promise<void>((resolve) => {
    modelServer.listen(0, "127.0.0.1", resolve);
  });
  const { port } = modelServer.address() as AddressInfo;
  modelBaseUrl = `http://127.0.0.1:${port}/v1`;
});

test.afterAll(async () => {
  await new Promise<void>((resolve, reject) => {
    modelServer.close((error) => (error ? reject(error) : resolve()));
  });
});

const FORK_LABEL = "Fork from this response";

async function signUp(page: Page) {
  await page.goto(await setupUrl());
  await page.locator("#name").fill("Chat Fork Admin");
  await page.locator("#email").fill("chat-fork-admin@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/");
}

function seedModel() {
  const db = openE2eDatabase();
  const now = Date.now();
  try {
    db.prepare(
      `INSERT INTO model_configs (
        id, label, provider_id, api_format, base_url, api_key, model,
        tool_calling_enabled, enabled, sort_order, created_at, updated_at
      ) VALUES (
        'chat-fork-model', 'Chat Fork Model', 'custom', 'openai-chat', ?,
        'test-key', 'chat-fork-test-model', 1, 1, 0, ?, ?
      )`,
    ).run(modelBaseUrl, now, now);
  } finally {
    db.close();
  }
}

function seedChat() {
  const db = openE2eDatabase();
  const now = Date.now();
  try {
    const user = db.prepare("SELECT id FROM user LIMIT 1").get() as
      | { id: string }
      | undefined;
    if (!user) throw new Error("Signup user was not created");
    db.prepare(
      `INSERT INTO chats (id, user_id, title, model_config_id, created_at, updated_at)
       VALUES ('source-chat', ?, 'Trip plan', 'chat-fork-model', ?, ?)`,
    ).run(user.id, now, now);
    const insert = db.prepare(
      `INSERT INTO messages (id, chat_id, role, parts, created_at)
       VALUES (?, 'source-chat', ?, ?, ?)`,
    );
    for (const [id, role, text] of [
      ["question-1", "user", "First question"],
      ["answer-1", "assistant", "First answer"],
      ["question-2", "user", "Second question"],
      ["answer-2", "assistant", "Second answer"],
    ] as const) {
      insert.run(id, role, JSON.stringify([{ type: "text", text }]), now);
    }
  } finally {
    db.close();
  }
}

function texts(chatId: string): string[] {
  const db = openE2eDatabase();
  try {
    return (
      db
        .prepare("SELECT parts FROM messages WHERE chat_id = ? ORDER BY rowid")
        .all(chatId) as { parts: string }[]
    ).map(({ parts }) =>
      (JSON.parse(parts) as { type: string; text?: string }[])
        .filter((part) => part.type === "text")
        .map((part) => part.text)
        .join(""),
    );
  } finally {
    db.close();
  }
}

function turn(page: Page, text: string) {
  return page.locator("[data-transcript-item]").filter({ hasText: text });
}

test("forking from a reply opens a new chat with the conversation up to it", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await signUp(page);
  seedModel();
  seedChat();

  await page.goto("/chat/source-chat");
  await expect(turn(page, "Second answer")).toBeVisible();

  // Only replies fork.
  await turn(page, "First question").hover();
  await expect(
    turn(page, "First question").getByRole("button", { name: FORK_LABEL }),
  ).toHaveCount(0);

  await turn(page, "First answer").hover();
  await turn(page, "First answer")
    .getByRole("button", { name: FORK_LABEL })
    .click();

  // The fork opens, named after its chat, with the turns up to that reply.
  await expect(page).not.toHaveURL(/source-chat/);
  await expect(page).toHaveURL(/\/chat\/[0-9a-f-]{36}$/);
  const forkId = new URL(page.url()).pathname.split("/").pop()!;
  await expect(
    page.locator("header").getByRole("heading", { name: "Trip plan (fork)" }),
  ).toBeVisible();
  await expect(turn(page, "First question")).toBeVisible();
  await expect(turn(page, "First answer")).toBeVisible();
  await expect(turn(page, "Second question")).toHaveCount(0);
  await expect(turn(page, "Second answer")).toHaveCount(0);

  // Both chats are in the sidebar.
  const sidebar = page.getByRole("complementary");
  await expect(sidebar.getByText("Trip plan (fork)")).toBeVisible();
  await expect(sidebar.getByText("Trip plan", { exact: true })).toBeVisible();

  // The fork carries on by itself.
  await page.getByPlaceholder("Message…").fill("Another direction");
  await page.getByLabel("Send message").click();
  await expect(turn(page, "Model answer")).toBeVisible();
  await expect
    .poll(() => texts(forkId))
    .toEqual([
      "First question",
      "First answer",
      "Another direction",
      "Model answer",
    ]);

  // The chat it came from is as it was.
  expect(texts("source-chat")).toEqual([
    "First question",
    "First answer",
    "Second question",
    "Second answer",
  ]);
  await sidebar.getByText("Trip plan", { exact: true }).click();
  await expect(page).toHaveURL(/\/chat\/source-chat$/);
  await expect(turn(page, "Second answer")).toBeVisible();
  await expect(turn(page, "Another direction")).toHaveCount(0);

  // A fork can fork again, from its newest reply.
  await page.goto(`/chat/${forkId}`);
  await turn(page, "Model answer")
    .getByRole("button", { name: FORK_LABEL })
    .click();
  await expect(
    page
      .locator("header")
      .getByRole("heading", { name: "Trip plan (fork) (fork)" }),
  ).toBeVisible();
  await expect(turn(page, "Model answer")).toBeVisible();
});

test("a temporary chat has nothing to fork", async ({ page }) => {
  test.setTimeout(60_000);
  await signUp(page);
  seedModel();

  await page.goto("/");
  await page.getByRole("button", { name: "Enable temporary chat" }).click();
  await page.getByPlaceholder("Message…").fill("Off the record");
  await page.getByLabel("Send message").click();
  const reply = turn(page, "Model answer");
  await expect(reply.getByRole("button", { name: "Regenerate" })).toBeVisible();
  await expect(reply.getByRole("button", { name: FORK_LABEL })).toHaveCount(0);
});

test("a server from before forks offers none", async ({ page }) => {
  await signUp(page);
  seedModel();
  seedChat();
  await page.route("**/api/capabilities", async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    delete body.capabilities.chatForking;
    await route.fulfill({ response, json: body });
  });

  // The missing fork button only means something once the edited
  // capabilities have arrived.
  const capabilities = page.waitForResponse("**/api/capabilities");
  await page.goto("/chat/source-chat");
  await capabilities;
  const reply = turn(page, "Second answer");
  await expect(reply.getByRole("button", { name: "Regenerate" })).toBeVisible();
  await expect(reply.getByRole("button", { name: FORK_LABEL })).toHaveCount(0);
  // A capabilities refetch may still be in flight when the test ends.
  await page.unrouteAll({ behavior: "ignoreErrors" });
});
