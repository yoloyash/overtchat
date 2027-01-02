import { createServer, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test, type Page } from "@playwright/test";
import { openE2eDatabase, resetE2eDatabase, setupUrl } from "./helpers/database";

let server: Server;
let endpoint: string;
let pending: (() => void)[] = [];

function send(res: ServerResponse, content: string, done = false) {
  res.write(
    `data: ${JSON.stringify({ id: "reply", object: "chat.completion.chunk", created: 1, model: "unread-fixture", choices: [{ index: 0, delta: { content }, finish_reason: done ? "stop" : null }], ...(done ? { usage: { prompt_tokens: 10, completion_tokens: 3, total_tokens: 13 } } : {}) })}\n\n`,
  );
  if (done) res.end("data: [DONE]\n\n");
}

test.beforeAll(async () => {
  server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const body = JSON.parse(Buffer.concat(chunks).toString());
    if (body.stream !== true) {
      res.setHeader("Content-Type", "application/json");
      res.end(
        JSON.stringify({
          id: "title",
          object: "chat.completion",
          created: 1,
          model: "unread-fixture",
          choices: [
            { index: 0, message: { role: "assistant", content: "Trip plans" }, finish_reason: "stop" },
          ],
          usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
        }),
      );
      return;
    }
    res.setHeader("Content-Type", "text/event-stream");
    send(res, "The reply is ");
    pending.push(() => send(res, "ready.", true));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
});
test.afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

/**
 * Signs in with a model whose replies the test finishes by hand, in a window
 * whose focus the test controls.
 */
async function setup(page: Page) {
  resetE2eDatabase();
  pending = [];
  await page.addInitScript(() => {
    const state = window as unknown as { __focused: boolean };
    state.__focused = true;
    document.hasFocus = () => state.__focused;
  });
  await page.goto(await setupUrl());
  await page.locator("#name").fill("Unread Tester");
  await page.locator("#email").fill("unread@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/");
  const response = await page.request.post("/api/model-configs", {
    data: {
      label: "Unread fixture",
      providerId: "vllm",
      apiFormat: "auto",
      baseUrl: endpoint,
      model: "unread-fixture",
      apiKey: "test",
      toolCallingEnabled: false,
      contextWindow: 8192,
      providerOptions: { max_tokens: 128, temperature: 0 },
      enabled: true,
    },
  });
  expect(response.ok()).toBeTruthy();
  const { modelConfig } = await response.json();
  await page.request.put("/api/model-preferences", {
    data: { defaultModelId: modelConfig.id },
  });
  await page.reload();
  // The composer sends nothing until it knows its model.
  await expect(page.getByRole("button", { name: "Unread fixture" })).toBeVisible();
}

/** Puts the window behind another, or back in front as a person would. */
const focus = (page: Page, focused: boolean) =>
  page.evaluate((next) => {
    (window as unknown as { __focused: boolean }).__focused = next;
    window.dispatchEvent(new Event(next ? "focus" : "blur"));
  }, focused);

/** Sends a prompt and waits until the reply is under way. */
async function ask(page: Page, text: string) {
  const input = page.getByRole("combobox");
  await input.fill(text);
  await input.press("Enter");
  await expect.poll(() => pending.length).toBe(1);
}

function query<T>(sql: string, ...params: unknown[]): T[] {
  const db = openE2eDatabase();
  try {
    return db.prepare(sql).all(...params) as T[];
  } finally {
    db.close();
  }
}

/** Whether the server holds a reply the owner has not seen in this chat. */
const unread = (chatId: string) =>
  query<{ unread: number }>(
    `SELECT last_reply_at IS NOT NULL
       AND (last_seen_at IS NULL OR last_seen_at < last_reply_at) AS unread
     FROM chats WHERE id = ?`,
    chatId,
  )[0]?.unread === 1;

const sidebar = (page: Page) => page.locator("[data-desktop-sidebar]");
const dots = (page: Page) => sidebar(page).getByRole("img", { name: "New reply" });

test("marks a chat whose reply ended out of sight, and clears the mark once it is read", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await setup(page);

  // Watched: the reply is on the page, so it is read as it ends.
  await ask(page, "Where should we go?");
  await page.waitForURL("**/chat/*");
  const chatId = page.url().split("/").at(-1)!;
  pending.shift()!();
  await expect(page.getByText("The reply is ready.", { exact: true })).toBeVisible();
  const row = sidebar(page).locator(`[data-chat-id="${chatId}"]`);
  await expect(row).toContainText("Trip plans");
  await expect.poll(() => unread(chatId)).toBe(false);
  expect(
    query<{ seen: number }>("SELECT last_seen_at IS NOT NULL AS seen FROM chats")[0].seen,
  ).toBe(1);
  await expect(dots(page)).toHaveCount(0);

  // Ended while its owner was writing somewhere else: the row says so, and
  // while it is still going it shows only that it is going.
  const placed = query<{ updated_at: number }>("SELECT updated_at FROM chats")[0].updated_at;
  await ask(page, "And for how long?");
  await sidebar(page).getByRole("link", { name: "New chat" }).click();
  await page.waitForURL((url) => url.pathname === "/");
  await expect(row.getByRole("status", { name: /Generating response for/ })).toBeVisible();
  await expect(dots(page)).toHaveCount(0);
  pending.shift()!();
  await expect(row.getByRole("img", { name: "New reply" })).toBeVisible();
  expect(unread(chatId)).toBe(true);

  // From the agents side the Chat tab carries the same mark.
  await sidebar(page).getByRole("button", { name: "Agents" }).click();
  const chatTab = sidebar(page).getByRole("button", { name: "Chat, 1 unread chat" });
  await expect(chatTab).toBeVisible();
  await chatTab.click();
  await expect(sidebar(page).getByRole("button", { name: "Chat", exact: true })).toBeVisible();

  // A reload keeps it: the server holds the mark, not the page.
  await page.reload();
  await expect(row.getByRole("img", { name: "New reply" })).toBeVisible();

  // Opening the chat reads it, and reading is not activity.
  const ended = query<{ updated_at: number }>("SELECT updated_at FROM chats")[0].updated_at;
  expect(ended).toBeGreaterThan(placed);
  await row.getByRole("link").click();
  await page.waitForURL(`**/chat/${chatId}`);
  await expect(dots(page)).toHaveCount(0);
  await expect.poll(() => unread(chatId)).toBe(false);
  expect(query<{ updated_at: number }>("SELECT updated_at FROM chats")[0].updated_at).toBe(ended);

  // Ended in the open chat with the window behind another: unread until the
  // window is back in front.
  await ask(page, "What should we pack?");
  await focus(page, false);
  pending.shift()!();
  await expect(page.getByLabel("Stop generating")).toHaveCount(0);
  await expect.poll(() => unread(chatId)).toBe(true);
  // Long enough for a look to have been reported, had one been.
  await page.waitForTimeout(1_500);
  expect(unread(chatId)).toBe(true);
  await focus(page, true);
  await expect.poll(() => unread(chatId)).toBe(false);

  // A reply stopped by hand was being watched.
  await ask(page, "Anything else?");
  await sidebar(page).getByRole("link", { name: "New chat" }).click();
  await page.waitForURL((url) => url.pathname === "/");
  expect((await page.request.post(`/api/chat/${chatId}/stream/cancel`)).ok()).toBeTruthy();
  await expect(row.getByRole("status")).toHaveCount(0);
  pending = [];
  expect(unread(chatId)).toBe(false);
  await expect(dots(page)).toHaveCount(0);
});

test("a closed project carries the mark of the chats inside it", async ({ page }) => {
  await setup(page);
  const db = openE2eDatabase();
  try {
    const owner = db.prepare("SELECT id FROM user LIMIT 1").get() as { id: string };
    db.prepare("INSERT INTO projects (id, user_id, name) VALUES ('work', ?, 'Work')").run(owner.id);
    const insert = db.prepare(
      "INSERT INTO chats (id, user_id, title, project_id, last_reply_at, last_seen_at) VALUES (?, ?, ?, 'work', ?, ?)",
    );
    insert.run("read", owner.id, "Read already", 2_000, 3_000);
    insert.run("new", owner.id, "Not read yet", 2_000, 1_000);
    insert.run("never", owner.id, "Never opened", 2_000, null);
    insert.run("older", owner.id, "From before the mark", null, null);
  } finally {
    db.close();
  }
  await page.reload();

  const project = sidebar(page).locator('a[href="/projects/work"]');
  await expect(project.getByRole("img", { name: "2 unread chats" })).toBeVisible();
  await expect(dots(page)).toHaveCount(0);

  // Open, the rows say it themselves.
  await sidebar(page).getByRole("button", { name: "Expand" }).click();
  await expect(project.getByRole("img")).toHaveCount(0);
  await expect(dots(page)).toHaveCount(2);
  for (const id of ["new", "never"]) {
    await expect(
      sidebar(page).locator(`[data-chat-id="${id}"]`).getByRole("img", { name: "New reply" }),
    ).toBeVisible();
  }

  // The project's own page lists the same chats with the same mark.
  await project.click();
  await page.waitForURL("**/projects/work");
  const list = page.getByRole("main");
  await expect(list.getByRole("img", { name: "New reply" })).toHaveCount(2);

  // Reading one leaves the other.
  await list.getByRole("link", { name: /Not read yet/ }).click();
  await page.waitForURL("**/chat/new");
  await expect(dots(page)).toHaveCount(1);
  await expect.poll(() => unread("new")).toBe(false);
  expect(unread("never")).toBe(true);

  // An app from before the mark reports no look, so its reading a chat is
  // taken as one. This page reports its own, and its reading is not.
  expect((await page.request.get("/api/chat/never/messages?openui=1&tracksSeen=1")).ok()).toBeTruthy();
  expect(unread("never")).toBe(true);
  expect((await page.request.get("/api/chat/never/messages?openui=1")).ok()).toBeTruthy();
  expect(unread("never")).toBe(false);
});
