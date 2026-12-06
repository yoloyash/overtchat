import { createServer, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { startCuttableProxy } from "./helpers/cuttable-proxy";
import { openE2eDatabase, resetE2eDatabase, setupUrl } from "./helpers/database";
import { promptedOrigins } from "./helpers/storage";

// A model the test writes for, one piece at a time.
let modelServer: Server;
let modelBaseUrl: string;
let replies: ServerResponse[] = [];
let providerRequests: {
  tools?: { function: { name: string } }[];
  messages?: { role: string; content: unknown }[];
}[] = [];
/** Makes the model refuse every request, retries included. */
let failing = false;
const created = Math.floor(Date.now() / 1_000);
const piece = (content: string, finishReason: string | null = null) =>
  `data: ${JSON.stringify({
    id: "reconnect-response",
    object: "chat.completion.chunk",
    created,
    model: "reconnect-test-model",
    choices: [
      {
        index: 0,
        delta: content ? { role: "assistant", content } : {},
        finish_reason: finishReason,
      },
    ],
  })}\n\n`;
/** The reply being generated. */
const reply = () => replies.at(-1)!;
const write = (text: string) => reply().write(piece(text));
function finish() {
  reply().write(piece("", "stop"));
  reply().write(
    `data: ${JSON.stringify({
      id: "reconnect-response",
      object: "chat.completion.chunk",
      created,
      model: "reconnect-test-model",
      choices: [],
      usage: { prompt_tokens: 10, completion_tokens: 4, total_tokens: 14 },
    })}\n\n`,
  );
  reply().end("data: [DONE]\n\n");
}

function callTool(name: string, id: string, input: unknown) {
  reply().write(`data: ${JSON.stringify({
    id: "reconnect-response",
    object: "chat.completion.chunk",
    created,
    model: "reconnect-test-model",
    choices: [{
      index: 0,
      delta: { role: "assistant", tool_calls: [{ index: 0, id, type: "function", function: { name, arguments: JSON.stringify(input) } }] },
      finish_reason: null,
    }],
  })}\n\n`);
  reply().end(`${piece("", "tool_calls")}data: [DONE]\n\n`);
}

let proxy: Awaited<ReturnType<typeof startCuttableProxy>>;

test.beforeAll(async () => {
  modelServer = createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.from(chunk));
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
      stream?: boolean;
    } & typeof providerRequests[number];
    if (!body.stream) {
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(
        JSON.stringify({
          id: "reconnect-title",
          object: "chat.completion",
          created,
          model: "reconnect-test-model",
          choices: [
            {
              index: 0,
              message: { role: "assistant", content: "Reconnect chat" },
              finish_reason: "stop",
            },
          ],
          usage: { prompt_tokens: 5, completion_tokens: 2, total_tokens: 7 },
        }),
      );
      return;
    }
    if (failing) {
      response.writeHead(500, { "Content-Type": "application/json" });
      response.end(
        JSON.stringify({ error: { message: "The model fell over." } }),
      );
      return;
    }
    response.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    });
    replies.push(response);
    providerRequests.push(body);
  });
  await new Promise<void>((resolve) => {
    modelServer.listen(0, "127.0.0.1", resolve);
  });
  const { port } = modelServer.address() as AddressInfo;
  modelBaseUrl = `http://127.0.0.1:${port}/v1`;
  proxy = await startCuttableProxy();
});

test.afterAll(async () => {
  for (const response of replies) response.destroy();
  modelServer.closeAllConnections();
  await new Promise<void>((resolve) => modelServer.close(() => resolve()));
  await proxy.close();
});

test.beforeEach(() => {
  resetE2eDatabase();
  replies = [];
  providerRequests = [];
  failing = false;
  proxy.restore();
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
          'reconnect-model', 'Dropout Test Model', 'custom', 'openai-chat',
          ?, 'test-key', 'reconnect-test-model', 1, 1, 0, ?, ?
        )`,
      )
      .run(modelBaseUrl, now, now);
  } finally {
    database.close();
  }
}

function generationStatus() {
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
}

/** A signed-in page whose every connection goes through the proxy. */
async function openChat(browser: Browser, baseURL: string, viaProxy = true) {
  const context = await browser.newContext({
    baseURL,
    locale: "en-US",
    storageState: { cookies: [], origins: promptedOrigins() },
    proxy: viaProxy ? proxy.options : undefined,
  });
  const page = await context.newPage();
  await page.goto(await setupUrl());
  await page.locator("#name").fill("Dropout Tester");
  await page.locator("#email").fill("dropout@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/", { timeout: 15_000 });
  seedModel();
  await page.reload();

  /** The event number each read of a reply asked to continue after. */
  const reads: number[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (
      request.method() === "GET" &&
      /\/api\/chat\/[^/]+\/stream$/u.test(url.pathname)
    ) {
      reads.push(Number(url.searchParams.get("after")));
    }
  });
  return { context, page, reads };
}

async function send(page: Page, text: string) {
  await page.getByPlaceholder("Message…").fill(text);
  await page.getByLabel("Send message").click();
  await expect.poll(() => replies.length).toBeGreaterThan(0);
}

const reconnecting = (page: Page) => page.getByText("Reconnecting…");
const errorAction = (page: Page) => page.getByRole("button", { name: "Reconnect", exact: true });

test("a reply whose connection breaks goes on from where it was", async ({
  browser,
  baseURL,
}) => {
  const { context, page, reads } = await openChat(browser, baseURL!);
  await send(page, "Keep going when I drop off.");
  write("One. ");
  await expect(page.getByText("One.", { exact: false })).toBeVisible();
  expect(reads).toEqual([0]);

  proxy.cut();
  // The reply carries on at the server while nobody can read it.
  write("Two. ");
  await expect(reconnecting(page)).toBeVisible({ timeout: 15_000 });
  await expect(errorAction(page)).toHaveCount(0);
  await expect(page.getByLabel("Stop generating")).toBeVisible();
  await expect(page.getByText("Two.", { exact: false })).toHaveCount(0);

  proxy.restore();
  await expect(page.getByText("One. Two.", { exact: false })).toBeVisible({
    timeout: 45_000,
  });
  await expect(reconnecting(page)).toHaveCount(0);
  // It asked for the events after the ones it already had.
  expect(reads.at(-1)).toBeGreaterThan(0);

  write("Three.");
  finish();
  await expect(page.getByText("One. Two. Three.", { exact: true })).toBeVisible({
    timeout: 15_000,
  });
  await page.getByLabel("Send message").waitFor({ state: "visible" });
  await expect(errorAction(page)).toHaveCount(0);
  expect(replies).toHaveLength(1);
  await context.close();
});

test("a question can be rejoined and makes a newly attached document readable in the same reply", async ({
  browser,
  baseURL,
}) => {
  const { context, page } = await openChat(browser, baseURL!, false);
  // Make the transcript long enough that the question row leaves the
  // virtualized window when the reader scrolls back.
  for (let index = 0; index < 8; index++) {
    const count = replies.length;
    await page.getByPlaceholder("Message…").fill(`Earlier turn ${index}`);
    await page.getByLabel("Send message").click();
    await expect.poll(() => replies.length).toBe(count + 1);
    write(`Earlier reply ${index}.`);
    finish();
    await expect(
      page.getByText(`Earlier reply ${index}.`, { exact: true }),
    ).toBeVisible();
  }
  providerRequests.length = 0;
  const replyCount = replies.length;
  await send(page, "Review the document for the right date.");
  await expect.poll(() => replies.length).toBe(replyCount + 1);
  expect(providerRequests[0].tools?.map((tool) => tool.function.name)).toContain("ask_question");
  expect(providerRequests[0].tools?.map((tool) => tool.function.name)).not.toContain("read_file");
  callTool("ask_question", "clarify-1", {
    questions: [
      { title: "Which date?", fields: [{ type: "text", label: "Date" }] },
      { title: "Which document?", fields: [{ type: "file", label: "Document" }] },
    ],
  });
  const heading = page.getByRole("heading", { name: "Which date?" });
  await expect(heading).toBeVisible();
  expect(providerRequests).toHaveLength(1);
  await page.reload();
  await expect(heading).toBeVisible();

  await page.getByLabel("Date", { exact: true }).fill("2026-12-05");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByText("Previous question", { exact: true })).toBeVisible();
  const documentHeading = page.getByRole("heading", {
    name: "Which document?",
  });
  await expect(documentHeading).toBeVisible();
  const transcript = page.locator("[data-chat-transcript-scroll]");
  await transcript.evaluate((node) => {
    node.scrollTop = 0;
  });
  await expect(documentHeading).not.toBeVisible();
  await transcript.evaluate((node) => {
    node.scrollTop = node.scrollHeight;
  });
  await expect(documentHeading).toBeVisible();
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(page.getByLabel("Date", { exact: true })).toHaveValue(
    "2026-12-05",
  );
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(documentHeading).toBeVisible();
  const uploads: string[] = [];
  page.on("request", (request) => {
    if (
      request.method() === "POST" &&
      new URL(request.url()).pathname === "/api/uploads"
    )
      uploads.push(request.url());
  });
  const dataTransfer = await page.evaluateHandle(() => {
    const transfer = new DataTransfer();
    transfer.items.add(
      new File(
        ["The project code is purple-mountain."],
        "brief.txt",
        { type: "text/plain" },
      ),
    );
    return transfer;
  });
  await page
    .getByRole("region", { name: "Which document?" })
    .getByRole("group", { name: "Document" })
    .dispatchEvent("drop", {
      bubbles: true,
      cancelable: true,
      dataTransfer,
    });
  await expect(page.getByText("brief.txt", { exact: true })).toBeVisible();
  await expect.poll(() => uploads.length).toBe(1);
  // ChatArea's own file drop zone wraps the whole chat surface and must not
  // also receive this drop and add it to the composer.
  expect(uploads).toHaveLength(1);
  await page.getByRole("button", { name: "Send answers" }).click();
  await expect.poll(() => providerRequests.length).toBe(2);
  expect(providerRequests[1].tools?.map((tool) => tool.function.name)).toContain("read_file");
  const result = providerRequests[1].messages?.findLast((message) => message.role === "tool")?.content;
  expect(JSON.stringify(result)).toContain("2026-12-05");
  expect(JSON.stringify(result)).toContain("brief.txt");
  callTool("read_file", "read-brief", { file: "brief.txt" });
  await expect.poll(() => providerRequests.length).toBe(3);
  expect(JSON.stringify(providerRequests[2].messages)).toContain("purple-mountain");
  write("I reviewed your document.");
  finish();
  await expect(page.getByText("I reviewed your document.", { exact: true })).toBeVisible();
  await expect(page.getByText("Answered", { exact: true })).toBeVisible();
  await expect.poll(generationStatus).toBe("complete");
  await page.reload();
  await expect(page.getByText("Answered", { exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Answered" }).getByText("brief.txt", { exact: true })).toBeVisible();
  expect(providerRequests).toHaveLength(3);
  await context.close();
});

test("a reply that finishes while the connection is down arrives whole", async ({
  browser,
  baseURL,
}) => {
  const { context, page } = await openChat(browser, baseURL!);
  await send(page, "Finish while I am away.");
  write("One. ");
  await expect(page.getByText("One.", { exact: false })).toBeVisible();

  proxy.cut();
  write("Two. Three.");
  finish();
  await expect.poll(generationStatus).toBe("complete");
  await expect(reconnecting(page)).toBeVisible({ timeout: 15_000 });

  proxy.restore();
  await expect(page.getByText("One. Two. Three.", { exact: true })).toBeVisible({
    timeout: 45_000,
  });
  await page.getByLabel("Send message").waitFor({ state: "visible" });
  await expect(reconnecting(page)).toHaveCount(0);
  await expect(errorAction(page)).toHaveCount(0);
  expect(replies).toHaveLength(1);

  // The next message goes out as usual.
  await send(page, "And again.");
  await expect.poll(() => replies.length).toBe(2);
  write("Four.");
  finish();
  await expect(page.getByText("Four.", { exact: true })).toBeVisible({
    timeout: 15_000,
  });
  await context.close();
});

test("a reply whose events the server has dropped by then is taken from its saved record", async ({
  browser,
  baseURL,
}) => {
  const { context, page } = await openChat(browser, baseURL!);
  await send(page, "Finish long before I am back.");
  write("One. ");
  await expect(page.getByText("One.", { exact: false })).toBeVisible();

  proxy.cut();
  write("Two. Three.");
  finish();
  await expect.poll(generationStatus).toBe("complete");
  await expect(reconnecting(page)).toBeVisible({ timeout: 15_000 });

  // The server keeps a finished reply's events for minutes, not for good.
  const asked = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname.endsWith("/stream/status") &&
      new URL(response.url()).searchParams.has("stream"),
  );
  proxy.restore();
  proxy.forgetReplies();
  expect((await asked).status()).toBe(200);
  await expect(page.getByText("One. Two. Three.", { exact: true })).toBeVisible({
    timeout: 45_000,
  });
  await page.getByLabel("Send message").waitFor({ state: "visible" });
  await expect(reconnecting(page)).toHaveCount(0);
  await expect(errorAction(page)).toHaveCount(0);
  // The saved reply has what a finished one has.
  await expect(page.getByRole("button", { name: "Regenerate" })).toBeVisible();
  expect(replies).toHaveLength(1);
  await context.close();
});

test("a queued message waits out a broken connection and is sent after the reply", async ({
  browser,
  baseURL,
}) => {
  const { context, page } = await openChat(browser, baseURL!);
  await send(page, "First question.");
  write("First ");
  await expect(page.getByText("First", { exact: false }).last()).toBeVisible();

  // Typed while the reply is running, so it waits its turn.
  await page.getByPlaceholder("Message…").fill("Second question.");
  await page.getByPlaceholder("Message…").press("Enter");
  await expect(page.getByText("Second question.")).toBeVisible();

  proxy.cut();
  await expect(reconnecting(page)).toBeVisible({ timeout: 15_000 });
  // A broken connection does not hold the queue back as a failed reply does.
  await expect(page.getByText(/Queue paused/u)).toHaveCount(0);
  proxy.restore();

  write("answer.");
  finish();
  await expect(page.getByText("First answer.", { exact: true })).toBeVisible({
    timeout: 45_000,
  });
  await expect.poll(() => replies.length, { timeout: 30_000 }).toBe(2);
  write("Second answer.");
  finish();
  await expect(page.getByText("Second answer.", { exact: true })).toBeVisible({
    timeout: 15_000,
  });
  await expect(errorAction(page)).toHaveCount(0);
  await context.close();
});

test("a reply the model fails is still an error", async ({ browser, baseURL }) => {
  const { context, page } = await openChat(browser, baseURL!);
  failing = true;
  await page.getByPlaceholder("Message…").fill("This one fails.");
  await page.getByLabel("Send message").click();

  await expect(errorAction(page)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("The model fell over.")).toBeVisible();
  await expect(reconnecting(page)).toHaveCount(0);
  await context.close();
});

test("stopping a reply while its connection is down stops it", async ({
  browser,
  baseURL,
}) => {
  const { context, page } = await openChat(browser, baseURL!);
  await send(page, "Stop me later.");
  write("One. ");
  await expect(page.getByText("One.", { exact: false })).toBeVisible();

  proxy.cut();
  await expect(reconnecting(page)).toBeVisible({ timeout: 15_000 });
  proxy.restore();
  await page.getByLabel("Stop generating").click();

  await expect.poll(generationStatus, { timeout: 30_000 }).toBe("aborted");
  await page.getByLabel("Send message").waitFor({ state: "visible", timeout: 30_000 });
  await expect(reconnecting(page)).toHaveCount(0);
  await expect(errorAction(page)).toHaveCount(0);
  await context.close();
});

test("a temporary chat's reply fails when its connection breaks: nothing else holds it", async ({
  browser,
  baseURL,
}) => {
  const { context, page, reads } = await openChat(browser, baseURL!);
  await page.getByLabel("Enable temporary chat").click();
  await send(page, "Nothing of this is kept.");
  write("One. ");
  await expect(page.getByText("One.", { exact: false })).toBeVisible();

  proxy.cut();
  await expect(errorAction(page)).toBeVisible({ timeout: 15_000 });
  await expect(
    page.getByText("Couldn't complete the response. Please try again."),
  ).toBeVisible();
  await expect(reconnecting(page)).toHaveCount(0);
  // What had arrived stays on the page, and the reply was never read again.
  await expect(page.getByText("One.", { exact: false })).toBeVisible();
  expect(reads).toEqual([]);
  await context.close();
});

test("a message that cannot be sent is kept and goes out once the server is back", async ({
  browser,
  baseURL,
}) => {
  const { context, page } = await openChat(browser, baseURL!);
  await page.getByPlaceholder("Message…").fill("Into the void.");
  await expect(page.getByLabel("Send message")).toBeEnabled();
  proxy.cut();
  await page.getByLabel("Send message").click();

  // The message is held, with what happened, instead of being lost.
  const queued = page.getByRole("region", { name: "Queued messages" });
  await expect(queued.getByRole("alert")).toHaveText(
    "Could not send the queued message. Check your connection and try again.",
    { timeout: 30_000 },
  );
  await expect(queued.getByText("Into the void.")).toBeVisible();
  expect(replies).toHaveLength(0);

  proxy.restore();
  await queued.getByRole("button", { name: "Send now" }).click();
  await expect.poll(() => replies.length, { timeout: 30_000 }).toBe(1);
  write("Heard you.");
  finish();
  await expect(page.getByText("Heard you.", { exact: true })).toBeVisible({
    timeout: 15_000,
  });
  await expect(errorAction(page)).toHaveCount(0);
  await context.close();
});
