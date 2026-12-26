import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test } from "@playwright/test";
import { openE2eDatabase, resetE2eDatabase, setupUrl } from "./helpers/database";

type Deferred = {
  promise: Promise<void>;
  resolve: () => void;
};

function deferred(): Deferred {
  let resolve = () => {};
  const promise = new Promise<void>((complete) => {
    resolve = complete;
  });
  return { promise, resolve };
}

let modelServer: Server;
let modelBaseUrl: string;
let firstChunk = deferred();
let continueStream = deferred();
let streamingRequests = 0;

test.beforeEach(() => {
  resetE2eDatabase();
  firstChunk = deferred();
  continueStream = deferred();
  streamingRequests = 0;
});

test.beforeAll(async () => {
  modelServer = createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.from(chunk));
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
      stream?: boolean;
    };
    const created = Math.floor(Date.now() / 1_000);

    if (!body.stream) {
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(
        JSON.stringify({
          id: "resumption-title",
          object: "chat.completion",
          created,
          model: "resumption-test-model",
          choices: [
            {
              index: 0,
              message: { role: "assistant", content: "Resumed chat" },
              finish_reason: "stop",
            },
          ],
          usage: {
            prompt_tokens: 5,
            completion_tokens: 2,
            total_tokens: 7,
          },
        }),
      );
      return;
    }

    streamingRequests += 1;

    response.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    });
    const event = (content: string, finishReason: string | null = null) => ({
      id: "resumption-response",
      object: "chat.completion.chunk",
      created,
      model: "resumption-test-model",
      choices: [
        {
          index: 0,
          delta: content
            ? { role: "assistant", content }
            : {},
          finish_reason: finishReason,
        },
      ],
    });

    response.write(`data: ${JSON.stringify(event("Before reload. "))}\n\n`);
    firstChunk.resolve();
    await continueStream.promise;
    response.write(`data: ${JSON.stringify(event("After reload."))}\n\n`);
    response.write(`data: ${JSON.stringify(event("", "stop"))}\n\n`);
    response.write(
      `data: ${JSON.stringify({
        id: "resumption-response",
        object: "chat.completion.chunk",
        created,
        model: "resumption-test-model",
        choices: [],
        usage: {
          prompt_tokens: 10,
          completion_tokens: 4,
          total_tokens: 14,
        },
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
          'resumption-model', 'Resumption Test Model', 'custom', 'openai-chat',
          ?, 'test-key', 'resumption-test-model', 1, 1, 0, ?, ?
        )`,
      )
      .run(modelBaseUrl, now, now);
  } finally {
    database.close();
  }
}

test("new chats submit without crypto.randomUUID on HTTP origins", async ({ page }) => {
  await page.goto(await setupUrl());
  await page.locator("#name").fill("HTTP Chat Tester");
  await page.locator("#email").fill("http-chat@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/");
  seedModel();
  await page.reload();

  // Localhost is a secure context even over HTTP. Remove the API to reproduce
  // the browser capabilities of a plain HTTP LAN origin.
  await page.evaluate(() => {
    Object.defineProperty(crypto, "randomUUID", { configurable: true, value: undefined });
  });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  continueStream.resolve();

  const requestIds: string[] = [];
  for (const text of ["First message over HTTP", "Second message over HTTP"]) {
    const requestPromise = page.waitForRequest((request) =>
      new URL(request.url()).pathname === "/api/chat" && request.method() === "POST",
    );
    await page.getByPlaceholder("Message…").fill(text);
    await page.getByLabel("Send message").click();
    const body = (await requestPromise).postDataJSON();
    expect(body.clientRequestId).toEqual(expect.any(String));
    expect(body.clientRequestId.length).toBeGreaterThan(0);
    requestIds.push(body.clientRequestId);
    await expect(page.getByLabel("Send message")).toBeVisible();
    await expect(page.getByText("Before reload. After reload.", { exact: true }))
      .toHaveCount(requestIds.length);
  }
  expect(new Set(requestIds).size).toBe(2);
  expect(streamingRequests).toBe(2);
  expect(errors).toEqual([]);
});

test("a new chat keeps streaming when its URL moves to the saved chat", async ({
  page,
}) => {
  await page.goto(await setupUrl());
  await page.locator("#name").fill("Draft Handoff Tester");
  await page.locator("#email").fill("draft-handoff@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/");
  seedModel();
  await page.reload();

  const historyRequests: string[] = [];
  page.on("request", (request) => {
    if (/^\/api\/chat\/[^/]+\/messages$/u.test(new URL(request.url()).pathname)) {
      historyRequests.push(request.url());
    }
  });
  // The composer moves out of the empty state on send; the header does not.
  const header = await page.locator("header").elementHandle();
  if (!header) throw new Error("Chat header did not render");

  try {
    await page.getByPlaceholder("Message…").fill("Stream across the URL change.");
    await page.getByLabel("Send message").click();
    await firstChunk.promise;
    await expect(page).toHaveURL(/\/chat\/[^/]+$/u);
    await expect(page.getByText("Before reload.", { exact: false })).toBeVisible();

    continueStream.resolve();
    await expect(
      page.getByText("Before reload. After reload.", { exact: true }),
    ).toBeVisible();
  } finally {
    continueStream.resolve();
  }

  // The chat that was already on screen stays mounted and is not refetched.
  expect(await header.evaluate((element) => element.isConnected)).toBe(true);
  expect(historyRequests).toEqual([]);
  expect(streamingRequests).toBe(1);
});

test("sidebar tracks generation after leaving the active chat", async ({
  page,
}) => {
  await page.goto(await setupUrl());
  await page.locator("#name").fill("Sidebar Generation Tester");
  await page.locator("#email").fill("sidebar-generation@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/", { timeout: 15_000 });
  seedModel();
  await page.reload();

  try {
    await page
      .getByPlaceholder("Message…")
      .fill("Keep generating in the background.");
    await page.getByLabel("Send message").click();
    await firstChunk.promise;

    const generating = page.getByRole("status", {
      name: /Generating response for/u,
    });
    await expect(generating).toBeVisible();

    const generatingRow = generating.locator("xpath=ancestor::li[1]");
    const chatActions = generatingRow.getByRole("button", {
      name: "Chat actions",
    });
    // The ring leads the title, as an agent session's state does, so it stays
    // in view while the row's actions show.
    await expect(chatActions).toHaveCSS("opacity", "0");
    await generatingRow.hover();
    await expect(chatActions).toHaveCSS("opacity", "1");
    await expect(generating).toHaveCSS("opacity", "1");
    await expect(generating).toBeInViewport();
    await page.getByRole("link", { name: /New chat/u }).hover();
    await expect(generating).toHaveCSS("opacity", "1");

    await page.getByRole("link", { name: /New chat/u }).click();
    await expect(page).toHaveURL(/\/$/u);
    await expect(generating).toBeVisible();

    continueStream.resolve();
    await expect(generating).toHaveCount(0, { timeout: 10_000 });
  } finally {
    continueStream.resolve();
  }
});

test("reload resumes an active chat stream", async ({ page }) => {
  await page.goto(await setupUrl());
  await page.locator("#name").fill("Resumption Tester");
  await page
    .locator("#email")
    .fill("resumption-admin@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/", { timeout: 15_000 });
  seedModel();
  await page.reload();

  const composer = page.getByPlaceholder("Message…");
  await composer.fill("Test stream resumption.");
  await page.getByLabel("Send message").click();
  await firstChunk.promise;
  await expect(page.getByText("Before reload.", { exact: false })).toBeVisible();
  await expect(page).toHaveURL(/\/chat\//u);

  const resumeResponse = page.waitForResponse(
    (response) =>
      response.request().method() === "GET" &&
      /\/api\/chat\/[^/]+\/stream$/u.test(new URL(response.url()).pathname),
  );
  await page.reload();
  const response = await resumeResponse;
  expect(response.status()).toBe(200);
  continueStream.resolve();

  await expect(
    page.getByText("Before reload. After reload.", { exact: false }),
  ).toBeVisible({ timeout: 15_000 });
  await page.getByLabel("Send message").waitFor({ state: "visible" });
});

test("network restoration reconciles the same generation without restarting it", async ({
  page,
  context,
}) => {
  await page.goto(await setupUrl());
  await page.locator("#name").fill("Foreground Tester");
  await page.locator("#email").fill("foreground@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/", { timeout: 15_000 });
  seedModel();
  await page.reload();

  await page.getByPlaceholder("Message…").fill("Finish while I am offline.");
  await page.getByLabel("Send message").click();
  await firstChunk.promise;
  await expect(page.getByText("Before reload.", { exact: false })).toBeVisible();

  await context.setOffline(true);
  continueStream.resolve();
  await expect
    .poll(() => {
      const database = openE2eDatabase();
      try {
        return (
          database
            .prepare(
              "SELECT status FROM chat_generations ORDER BY started_at DESC LIMIT 1",
            )
            .get() as { status?: string } | undefined
        )?.status;
      } finally {
        database.close();
      }
    })
    .toBe("complete");

  await context.setOffline(false);
  await expect(
    page.getByText("Before reload. After reload.", { exact: false }),
  ).toBeVisible({ timeout: 15_000 });
  expect(streamingRequests).toBe(1);
  await expect(page.getByRole("button", { name: "Reconnect" })).toHaveCount(0);
});

test("a send answered with a receipt is read from any event number, during the reply and after it", async ({
  page,
}) => {
  await page.goto(await setupUrl());
  await page.locator("#name").fill("Receipt Tester");
  await page.locator("#email").fill("receipt@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/", { timeout: 15_000 });
  seedModel();
  await page.reload();

  // Ask for a receipt in place of the reply, as a client that reads the
  // reply from the stream route does.
  let receipt: { streamId?: string } | undefined;
  let sent: string | null = null;
  await page.route("**/api/chat", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    sent = route.request().postData();
    const response = await route.fetch({
      headers: { ...route.request().headers(), accept: "application/json" },
    });
    expect(response.headers()["content-type"]).toContain("application/json");
    receipt = (await response.json()) as { streamId?: string };
    await route.fulfill({ response });
  });
  await page.getByPlaceholder("Message…").fill("Send me a receipt.");
  await page.getByLabel("Send message").click();
  await firstChunk.promise;
  await expect.poll(() => receipt?.streamId).toBeTruthy();
  await expect(page).toHaveURL(/\/chat\//u);
  const chatId = new URL(page.url()).pathname.split("/").at(-1)!;
  const streamUrl = (after: number) =>
    `/api/chat/${chatId}/stream?stream=${receipt!.streamId}&after=${after}`;
  const statusUrl = `/api/chat/${chatId}/stream/status?stream=${receipt!.streamId}`;

  // The reply runs with nobody reading it.
  await expect
    .poll(async () => (await (await page.request.get(statusUrl)).json()).active)
    .toBe(true);

  // Two readers, one from the start and one that already has two events.
  const fromStart = page.request.get(streamUrl(0));
  const afterTwo = page.request.get(streamUrl(2));
  // Let both attach before the reply moves on.
  await page.waitForTimeout(500);
  continueStream.resolve();
  const [whole, rest] = await Promise.all([fromStart, afterTwo]);
  expect(whole.status()).toBe(200);
  expect(whole.headers()["content-type"]).toContain("text/event-stream");
  const wholeText = await whole.text();
  const restText = await rest.text();

  const ids = (text: string) =>
    [...text.matchAll(/^id: (\d+)$/gmu)].map((match) => Number(match[1]));
  const wholeIds = ids(wholeText);
  expect(wholeIds.length).toBeGreaterThan(3);
  expect(wholeIds).toEqual(wholeIds.map((_, index) => index + 1));
  expect(ids(restText)).toEqual(wholeIds.slice(2));
  // Every read opens with a comment frame, which carries the headers out.
  expect(wholeText.startsWith(":\n\n")).toBe(true);
  expect(restText.startsWith(":\n\n")).toBe(true);
  expect(wholeText.endsWith(restText.slice(3))).toBe(true);
  expect(wholeText).toContain("Before reload. ");
  expect(wholeText).toContain("After reload.");
  expect(wholeText.trimEnd().endsWith("data: [DONE]")).toBe(true);

  // A reader that arrives after the end still reads the whole reply; the
  // events are kept for a few minutes. Its status carries the saved result.
  const late = await page.request.get(streamUrl(0));
  expect(late.status()).toBe(200);
  expect(await late.text()).toBe(wholeText);
  const settled = (await (await page.request.get(statusUrl)).json()) as {
    active: boolean;
    status: string;
    streamId: string;
    responseMessage?: { parts: Array<{ type: string; text?: string }> };
  };
  expect(settled).toMatchObject({
    active: false,
    status: "complete",
    streamId: receipt!.streamId,
  });
  expect(
    settled.responseMessage?.parts.find((part) => part.type === "text")?.text,
  ).toBe("Before reload. After reload.");

  // Sending the same request again returns the same receipt, not a new reply.
  const repeated = await page.request.post("/api/chat", {
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    data: sent!,
  });
  expect(repeated.status()).toBe(200);
  expect(await repeated.json()).toEqual({ streamId: receipt!.streamId });
  expect(streamingRequests).toBe(1);

  // Someone else's reply is not found.
  expect(
    (await page.request.get(`/api/chat/${chatId}/stream?stream=${crypto.randomUUID()}`)).status(),
  ).toBe(404);
});
