import { expect, test, type Page } from "@playwright/test";
import type {
  AgentConnectionListItem,
  AgentForkContext,
} from "@overtchat/agent-bridge";
import { openE2eDatabase, resetE2eDatabase, setupUrl } from "./helpers/database";

test.beforeEach(resetE2eDatabase);

const HAND_OFF_LABEL = "Hand off to agent";
// More than one page of history, so the older pages must be fetched.
const MESSAGE_COUNT = 80;

function connections(workspaces: string[]): AgentConnectionListItem[] {
  return [
    {
      id: "codex",
      provider: "codex",
      executable: "codex",
      detectedVersion: "1.0",
      lastValidatedAt: null,
      host: {
        id: "host",
        connectorId: "connector",
        name: "Local",
        transport: "local",
        sshAlias: null,
      },
      workspaces: workspaces.map((name) => ({
        id: `codex-${name}`,
        name,
        path: `/srv/${name}`,
        sessions: [],
      })),
    },
  ];
}

async function stubAgents(page: Page, workspaces: string[]) {
  await page.context().route((url) => url.pathname === "/api/agent-connections", (route) =>
    route.fulfill({ json: { connections: connections(workspaces) } }),
  );
  await page.context().route("**/api/agent-connections/events*", (route) =>
    route.fulfill({
      contentType: "text/event-stream",
      body: 'event: snapshot\ndata: {"sessions":[]}\n\n',
    }),
  );
  await page.context().route("**/api/agent-connections/discover?*", (route) =>
    route.fulfill({
      json: {
        snapshot: {
          target: { connectorId: "connector", transport: "local" },
          providers: [],
          refreshedAt: 1,
        },
      },
    }),
  );
  await page
    .context()
    .route("**/api/agent-workspaces/*/git-status", (route) =>
      route.fulfill({ json: { status: { isGit: false } } }),
    );
  await page
    .context()
    .route("**/api/agent-workspaces/*/catalog?*", (route) =>
      route.fulfill({ json: { provider: "codex", models: [], modes: [] } }),
    );
}

async function signUp(page: Page) {
  await page.goto(await setupUrl());
  await page.locator("#name").fill("Chat Handoff Admin");
  await page.locator("#email").fill("chat-handoff-admin@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/");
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
      `INSERT INTO model_configs (
        id, label, provider_id, api_format, base_url, api_key, model,
        tool_calling_enabled, enabled, sort_order, created_at, updated_at
      ) VALUES (
        'chat-handoff-model', 'Chat Handoff Model', 'custom', 'openai-chat',
        'http://127.0.0.1:9/v1', 'test-key', 'chat-handoff-test-model',
        1, 1, 0, ?, ?
      )`,
    ).run(now, now);
    db.prepare(
      `INSERT INTO chats (id, user_id, title, model_config_id, created_at, updated_at)
       VALUES ('source-chat', ?, 'Parser cleanup', 'chat-handoff-model', ?, ?)`,
    ).run(user.id, now, now);
    const insert = db.prepare(
      `INSERT INTO messages (id, chat_id, role, parts, created_at)
       VALUES (?, 'source-chat', ?, ?, ?)`,
    );
    db.transaction(() => {
      for (let index = 0; index < MESSAGE_COUNT; index += 1) {
        const role = index % 2 === 0 ? "user" : "assistant";
        insert.run(
          `message-${String(index).padStart(3, "0")}`,
          role,
          JSON.stringify([
            {
              type: "text",
              text: `${role === "user" ? "Question" : "Answer"} ${index}`,
            },
          ]),
          index + 1,
        );
      }
    })();
  } finally {
    db.close();
  }
}

function lastReply(page: Page) {
  return page
    .locator("[data-transcript-item]")
    .filter({ hasText: `Answer ${MESSAGE_COUNT - 1}` });
}

async function handoffDraft(page: Page): Promise<AgentForkContext> {
  const value = await page.evaluate(() => {
    const key = Object.keys(window.sessionStorage).find((candidate) =>
      candidate.startsWith("overtchat:agent-fork-context:"),
    );
    return key ? window.sessionStorage.getItem(key) : null;
  });
  if (!value) throw new Error("No handoff draft was stored");
  return JSON.parse(value) as AgentForkContext;
}

test("handing a reply off opens a new agent session with the whole chat attached", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await stubAgents(page, ["app"]);
  await signUp(page);
  seedChat();

  await page.goto("/chat/source-chat");
  await expect(lastReply(page)).toBeVisible();
  await lastReply(page).hover();
  await lastReply(page).getByRole("button", { name: HAND_OFF_LABEL }).click();

  // One folder leaves nothing to choose, so its list stays closed.
  await page.waitForURL(/\/agents\/new\?/);
  const url = new URL(page.url());
  expect(url.searchParams.get("workspaceId")).toBe("codex-app");
  expect(url.searchParams.get("provider")).toBe("codex");
  expect(url.searchParams.get("handoff")).toBe("1");
  expect(url.searchParams.get("chooseWorkspace")).toBeNull();
  await expect(page.getByRole("listbox")).toHaveCount(0);
  // The attached history opens for a read before it is sent.
  const attached = page.getByTestId("agent-attached-history");
  await expect(attached).not.toContainText("# Context from chat");
  await attached.getByRole("button", { name: "Chat history attached" }).click();
  await expect(attached).toContainText("# Context from chat: Parser cleanup");

  // The session is named after the chat and carries every message, including
  // the pages that were not on screen.
  const draft = await handoffDraft(page);
  expect(draft.title).toBe("Parser cleanup");
  expect(draft.launchConfig).toEqual({});
  expect(draft.text.startsWith("# Context from chat: Parser cleanup")).toBe(
    true,
  );
  const numbers = [...draft.text.matchAll(/\] (?:Question|Answer) (\d+)/g)].map(
    (match) => Number(match[1]),
  );
  expect(numbers).toEqual(
    Array.from({ length: MESSAGE_COUNT }, (_, index) => index),
  );
});

test("several folders open the folder list for the handoff", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await stubAgents(page, ["app", "site"]);
  await signUp(page);
  seedChat();

  await page.goto("/chat/source-chat");
  await lastReply(page).hover();
  await lastReply(page).getByRole("button", { name: HAND_OFF_LABEL }).click();

  await page.waitForURL(/\/agents\/new\?/);
  expect(new URL(page.url()).searchParams.get("chooseWorkspace")).toBe("1");
  await expect(page.getByRole("option", { name: "site" })).toBeVisible();
});

test("a reply cannot be handed off without an agent workspace", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await stubAgents(page, []);
  await signUp(page);
  seedChat();

  await page.goto("/chat/source-chat");
  await expect(lastReply(page)).toBeVisible();
  await lastReply(page).hover();
  await expect(
    lastReply(page).getByRole("button", { name: "Copy" }).first(),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: HAND_OFF_LABEL })).toHaveCount(
    0,
  );
});
