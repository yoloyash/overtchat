import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test, type Page } from "@playwright/test";
import {
  openE2eDatabase,
  resetE2eDatabase,
  setupUrl,
} from "./helpers/database";

type ToolCall = { id: string; function: { name: string; arguments: string } };
type ChatMessage = {
  role: string;
  content?: unknown;
  tool_calls?: ToolCall[];
};
type ChatPayload = { stream?: boolean; messages: ChatMessage[] };

const html = `<!doctype html><html><body><h1>Lamp</h1>${"<p>glass</p>".repeat(40)}</body></html>`;
const fullArguments = JSON.stringify({ title: "Lamp page", type: "html", content: html });
// Cut inside the "content" string, as a model that stops mid-call does.
const truncatedArguments = fullArguments.slice(0, fullArguments.length - 120);

let provider: Server;
let baseUrl: string;
const accepted: ChatPayload[] = [];
const rejected: string[] = [];

function decodesToObject(value: string): boolean {
  try {
    const parsed: unknown = JSON.parse(value);
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed);
  } catch {
    return false;
  }
}

test.beforeAll(async () => {
  provider = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const payload = JSON.parse(Buffer.concat(chunks).toString()) as ChatPayload;
    if (!payload.stream) {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          id: "title",
          object: "chat.completion",
          created: 1,
          model: "strict-test",
          choices: [{ index: 0, message: { role: "assistant", content: "Lamp page" }, finish_reason: "stop" }],
        }),
      );
      return;
    }
    // A strict endpoint validates the history it is sent.
    for (const message of payload.messages) {
      for (const call of message.tool_calls ?? []) {
        if (!decodesToObject(call.function.arguments)) {
          const reason = `tool_calls[].function.arguments for '${call.function.name}' must decode to an object`;
          rejected.push(reason);
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: { message: reason, type: "invalid_request_error" } }));
          return;
        }
      }
    }
    accepted.push(payload);
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    const event = (delta: unknown, finish: string | null) =>
      res.write(
        `data: ${JSON.stringify({ id: "strict", object: "chat.completion.chunk", created: 1, model: "strict-test", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`,
      );
    const call = (id: string, args: string) => {
      event(
        {
          role: "assistant",
          tool_calls: [{ index: 0, id, type: "function", function: { name: "create_document", arguments: args } }],
        },
        null,
      );
      event({}, "tool_calls");
    };
    const last = payload.messages.at(-1);
    const toolResults = payload.messages.filter((message) => message.role === "tool").length;
    const userTurns = payload.messages.filter((message) => message.role === "user").length;
    if (userTurns === 1 && last?.role === "user") call("call-truncated", truncatedArguments);
    else if (userTurns === 1 && toolResults === 1) call("call-retry", fullArguments);
    else if (userTurns === 1) {
      event({ role: "assistant", content: "Here is the lamp page." }, null);
      event({}, "stop");
    } else {
      event({ role: "assistant", content: "Glad you like it." }, null);
      event({}, "stop");
    }
    res.end("data: [DONE]\n\n");
  });
  await new Promise<void>((resolve) => provider.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(provider.address() as AddressInfo).port}/v1`;
});

test.afterAll(async () => {
  provider.closeAllConnections();
  await new Promise<void>((resolve) => provider.close(() => resolve()));
});

test.beforeEach(async ({ page }) => {
  resetE2eDatabase();
  accepted.length = 0;
  rejected.length = 0;
  await page.goto(await setupUrl());
  await page.locator("#name").fill("Strict Admin");
  await page.locator("#email").fill("strict@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/");
  const model = await page.request.post("/api/model-configs", {
    data: {
      label: "Strict test",
      providerId: "custom",
      apiFormat: "openai-chat",
      baseUrl,
      model: "strict-test",
      toolCallingEnabled: true,
    },
  });
  expect(model.ok()).toBeTruthy();
  const db = openE2eDatabase();
  try {
    db.prepare("UPDATE model_configs SET discovered_capabilities = ?").run(
      JSON.stringify({ inputModalities: ["text"], toolCall: true }),
    );
    db.prepare("UPDATE server_capabilities SET provider = 'disabled' WHERE id = 'search'").run();
  } finally {
    db.close();
  }
  await page.goto("/");
});

async function send(page: Page, message: string) {
  await page.locator("textarea").fill(message);
  await page.getByRole("button", { name: "Send message" }).click();
}

test("a tool call with cut-off arguments does not fail the chat's later messages", async ({ page }) => {
  await send(page, "Make a lamp page");
  // The model recovers inside the turn: its second call makes the document.
  await expect(page.getByText("Here is the lamp page.", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /Lamp page.*Created · Version 1/ })).toBeVisible();

  // The failed call is saved with the text the model wrote.
  const db = openE2eDatabase();
  try {
    const rows = db.prepare("SELECT parts FROM messages WHERE role = 'assistant'").all() as Array<{ parts: string }>;
    const parts = rows.flatMap((row) => JSON.parse(row.parts) as Array<Record<string, unknown>>);
    expect(parts.find((part) => part.toolCallId === "call-truncated")).toMatchObject({
      state: "output-error",
      rawInput: truncatedArguments,
    });
  } finally {
    db.close();
  }

  await send(page, "Thanks");
  await expect(page.getByText("Glad you like it.", { exact: true })).toBeVisible();
  expect(rejected).toEqual([]);

  // The next request replays both calls with arguments that decode to an
  // object, and each call still has its result.
  const calls = accepted.at(-1)!.messages.flatMap((message) => message.tool_calls ?? []);
  expect(calls.map((call) => [call.id, JSON.parse(call.function.arguments)])).toEqual([
    ["call-truncated", {}],
    ["call-retry", { title: "Lamp page", type: "html", content: html }],
  ]);
  expect(accepted.at(-1)!.messages.filter((message) => message.role === "tool")).toHaveLength(2);
});
