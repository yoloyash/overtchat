import { createHash } from "node:crypto";
import { mkdtemp, mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import os from "node:os";
import path from "node:path";
import { spawn, type ChildProcess } from "node:child_process";
import { groupAgentsByWorkspace } from "./helpers/agent-attention";
import { _electron, expect, test, type ElectronApplication, type Locator, type Page } from "@playwright/test";
import type {
  AgentConnectionListItem,
  AgentRuntimeSnapshot,
} from "@overtchat/agent-bridge";
import {
  openE2eDatabase,
  resetE2eDatabase,
  setupUrl,
} from "./helpers/database";

const SESSION_ID = "runtime-session";
const IMAGE_UPLOAD_ID = "11111111-1111-4111-8111-111111111111";
const TEST_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);

const imageModel: AgentRuntimeSnapshot["models"][number] = {
  id: "gpt-5.6",
  label: "GPT-5.6",
  provider: "codex",
  api: "codex-app-server",
  baseUrl: "",
  reasoning: true,
  thinkingOptions: [
    { id: "low", label: "Low" },
    { id: "high", label: "High", isDefault: true },
  ],
  defaultThinkingOptionId: "high",
  input: ["text", "image"],
  contextWindow: 100_000,
  maxTokens: 10_000,
  cost: {
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
  },
};

const textModel: AgentRuntimeSnapshot["models"][number] = {
  ...imageModel,
  id: "gpt-5.6-mini",
  label: "GPT-5.6 Mini",
  input: ["text"],
};

test.beforeEach(resetE2eDatabase);
test.beforeEach(({ page }) => groupAgentsByWorkspace(page));

async function expectHorizontalMessageActions(actions: Locator) {
  const buttons = actions.getByRole("button");
  await expect(buttons).toHaveCount(3);
  const boxes = await buttons.evaluateAll((elements) =>
    elements.map((element) => {
      const box = element.getBoundingClientRect();
      return { x: box.x, right: box.right, centerY: box.y + box.height / 2 };
    }),
  );
  for (let index = 1; index < boxes.length; index++) {
    expect(boxes[index].centerY).toBeCloseTo(boxes[0].centerY, 0);
    expect(boxes[index].x).toBeGreaterThanOrEqual(boxes[index - 1].right);
  }
}

function seedAgentSession() {
  const db = openE2eDatabase();
  try {
    const admin = db
      .prepare("SELECT id FROM user LIMIT 1")
      .get() as { id: string } | undefined;
    if (!admin) throw new Error("Expected the administrator to exist.");

    db.prepare(`
      INSERT INTO host_connectors (id, user_id, name, token_hash)
      VALUES ('connector', ?, 'Runtime test connector', 'test-token-hash')
    `).run(admin.id);
    db.prepare(`
      INSERT INTO agent_hosts (
        id, user_id, connector_id, name, transport, ssh_alias
      ) VALUES ('host', ?, 'connector', 'This machine', 'local', NULL)
    `).run(admin.id);
    db.prepare(`
      INSERT INTO agent_connections (
        id, host_id, provider, executable, detected_version
      ) VALUES ('connection', 'host', 'codex', 'codex', '0.147.0')
    `).run();
    db.prepare(`
      INSERT INTO agent_workspaces (id, connection_id, path, name)
      VALUES ('workspace', 'connection', '/tmp/runtime-test', 'Runtime test')
    `).run();
    db.prepare(`
      INSERT INTO agent_sessions (
        id, workspace_id, provider_session_id, provider_session_path,
        name, first_message, message_count
      ) VALUES (?, 'workspace', 'native-session', '/tmp/runtime-test.jsonl',
        'Runtime activity', 'Inspect the runtime', 3)
    `).run(SESSION_ID);
  } finally {
    db.close();
  }
}

function runtimeSnapshot(startedAt: number): AgentRuntimeSnapshot {
  return {
    sessionId: SESSION_ID,
    provider: "codex",
    capabilities: {
      steer: true,
      usage: true,
      editSentMessages: true,
      rewindConversation: true,
      forkMessages: true,
    },
    status: "running",
    activeTurn: { startedAt },
    state: {
      isStreaming: true,
      isCompacting: false,
      sessionName: "Runtime activity",
      model: imageModel,
      thinkingLevel: "high",
      collaborationMode: "default",
      collaborationModes: ["default", "plan"],
      fastModeEnabled: false,
      fastModeAvailable: true,
      modeId: "auto",
      modes: [
        {
          id: "auto",
          label: "Default Permissions",
          description:
            "Edit files and run commands with Codex's default approval flow.",
        },
        {
          id: "auto-review",
          label: "Auto-review",
          description:
            "Route eligible approvals through Codex's auto-reviewer.",
        },
        {
          id: "full-access",
          label: "Full Access",
          description: "Run without additional prompts.",
          dangerous: true,
        },
      ],
      goalsSupported: true,
      goal: {
        objective:
          "Finish Codex parity across the connector, runtime, and web interface without losing live goal updates",
        status: "active",
        tokenBudget: 20_000,
        tokensUsed: 4_200,
        timeUsedSeconds: 180,
        createdAt: 1,
        updatedAt: 2,
      },
    },
    messages: [
      {
        id: "turn-1:user:0",
        role: "user",
        content: "Inspect the runtime",
        timestamp: 1,
      },
      {
        id: "commentary",
        role: "assistant",
        content: [
          {
            id: "commentary",
            type: "text",
            phase: "commentary",
            text: "I'm auditing the release state before merging anything.",
          },
        ],
        timestamp: 2,
        overtchatTurnId: "turn-1",
        overtchatTurnBoundaryId: "turn-1:assistant",
      },
      {
        id: "reasoning",
        role: "assistant",
        content: [
          {
            id: "reasoning",
            type: "thinking",
            thinking: "I should inspect the runtime before responding.",
          },
        ],
        timestamp: 2.1,
        overtchatTurnId: "turn-1",
        overtchatTurnBoundaryId: "turn-1:assistant",
      },
      {
        id: "answer",
        role: "assistant",
        content: [
          {
            id: "answer",
            type: "text",
            text: "I will inspect the runtime. https://github.com/overtchat/overtchat/pull/232\n\nReview [the agent view](apps/web/components/agents/AgentSessionView.tsx#L391), [the docs](https://docs.example.com/guide/start), [the config](./fixtures/config.json), [the native app](./fixtures/App.cs), and [the fixture](./fixtures/custom.xyz).",
          },
        ],
        timestamp: 2.2,
        overtchatTurnId: "turn-1",
        overtchatTurnBoundaryId: "turn-1:assistant",
      },
      {
        id: "turn-1:footer",
        role: "turnFooter",
        messageId: "turn-1:assistant",
        content:
          "I'm auditing the release state before merging anything.\n\nI will inspect the runtime. https://github.com/overtchat/overtchat/pull/232\n\nReview [the agent view](apps/web/components/agents/AgentSessionView.tsx#L391), [the docs](https://docs.example.com/guide/start), [the config](./fixtures/config.json), [the native app](./fixtures/App.cs), and [the fixture](./fixtures/custom.xyz).",
        durationMs: 246_000,
        timestamp: 2.3,
      },
      {
        role: "assistant",
        content: [
          {
            type: "plan",
            id: "plan",
            text: "- [x] Audit the runtime\n- [ ] Finish parity",
            explanation: "Two focused steps.",
            actionable: true,
            steps: [
              { step: "Audit the runtime", status: "completed" },
              { step: "Finish parity", status: "inProgress" },
            ],
          },
        ],
        timestamp: 2.5,
      },
      {
        role: "assistant",
        content: [
          {
            type: "taskList",
            id: "tasks",
            explanation: "Live execution progress.",
            items: [
              { step: "Audit the runtime", status: "completed" },
              { step: "Finish parity", status: "inProgress" },
            ],
          },
        ],
        timestamp: 2.6,
      },
      {
        role: "assistant",
        content: [
          {
            type: "toolCall",
            id: "command",
            name: "bash",
            arguments: { command: "printf done" },
            terminalInputs: ["y\n"],
          },
        ],
        timestamp: 3,
      },
      {
        role: "toolResult",
        toolCallId: "command",
        toolName: "bash",
        content: [{ type: "text", text: "done" }],
        isError: false,
        timestamp: 4,
      },
      {
        role: "assistant",
        content: [
          {
            type: "subagent",
            id: "collab",
            action: "spawnAgent",
            prompt: "Inspect the runtime tests",
            status: "completed",
            receivers: [
              {
                threadId: "child-thread",
                status: "completed",
                message: "Tests are green",
              },
            ],
            events: ["Checked the runtime suite.", "$ npm test\n476 passed"],
          },
          {
            type: "subagent",
            id: "task",
            action: "task",
            prompt: "Read the runtime tests",
            status: "completed",
            receivers: [],
            events: ["Grep runtimeStatus", "The suite covers the runtime."],
            title: "Survey the runtime tests",
            agentType: "Explore",
          },
        ],
        timestamp: 6.5,
      },
      {
        role: "assistant",
        content: [
          {
            type: "toolCall",
            id: "edit",
            name: "apply_patch",
            arguments: {
              path: "apps/web/runtime.ts",
              patch:
                "@@ -1,2 +1,2 @@\n-export const state = 'old';\n+export const state = 'ready';",
            },
          },
        ],
        timestamp: 5,
      },
      {
        role: "toolResult",
        toolCallId: "edit",
        toolName: "apply_patch",
        content: [{ type: "text", text: "Done!" }],
        isError: false,
        timestamp: 6,
      },
      {
        role: "assistant",
        content: [
          {
            type: "toolCall",
            id: "search",
            name: "grep",
            arguments: {
              pattern: "runtimeStatus",
              path: "apps/web",
            },
          },
        ],
        timestamp: 7,
      },
    ],
    models: [imageModel, textModel],
    commands: [
      {
        name: "plan",
        description: "Enable Plan mode",
        source: "builtin",
      },
      {
        name: "fast",
        description: "Enable Fast mode",
        source: "builtin",
      },
    ],
    queuedMessages: [],
    stats: {
      sessionFile: "/tmp/runtime-test.jsonl",
      sessionId: "native-session",
      userMessages: 1,
      assistantMessages: 1,
      toolCalls: 3,
      toolResults: 2,
      totalMessages: 3,
      tokens: {
        input: 0,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
        total: 0,
      },
      cost: 0,
      contextUsage: {
        tokens: 42_000,
        contextWindow: 100_000,
        percent: 42,
      },
    },
  };
}

test("new chats, follow-up prompts, and fork drafts work without crypto.randomUUID", async ({
  page,
}) => {
  await page.goto(await setupUrl());
  await page.locator("#name").fill("HTTP Agent Tester");
  await page.locator("#email").fill("http-agent@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/");
  seedAgentSession();

  // Localhost exposes this secure-context API even over HTTP. Remove it on
  // every navigation to reproduce the capabilities of a plain HTTP LAN origin.
  await page.addInitScript(() => {
    Object.defineProperty(crypto, "randomUUID", {
      configurable: true,
      value: undefined,
    });
    class FakeEventSource extends EventTarget {
      onopen: ((event: Event) => void) | null = null;
      onerror: ((event: Event) => void) | null = null;

      constructor() {
        super();
        window.setTimeout(() => this.onopen?.(new Event("open")), 0);
      }

      close() {}
    }
    Object.assign(window, { EventSource: FakeEventSource });
  });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const snapshot = runtimeSnapshot(Date.now());
  snapshot.status = "idle";
  snapshot.activeTurn = null;
  snapshot.state.isStreaming = false;
  snapshot.messages = [];
  let releaseCatalog: () => void = () => {};
  const catalogReady = new Promise<void>((resolve) => { releaseCatalog = resolve; });
  await page.route("**/api/agent-workspaces/workspace/catalog?provider=codex", async (route) => {
    await catalogReady;
    return route.fulfill({
      json: { provider: "codex", models: [imageModel], modes: [] },
    });
  });
  let createdSessions = 0;
  await page.route("**/api/agent-workspaces/workspace/sessions", (route) => {
    createdSessions += 1;
    return route.fulfill({ json: { session: { id: SESSION_ID } } });
  });
  const forkHistory =
    "# Conversation context\n\nUser: Original question\n\nAssistant: Original answer\n\n--- End of prior conversation ---";
  const submittedCommands: Array<Record<string, unknown>> = [];
  await page.route(
    new RegExp(`/api/agent-sessions/${SESSION_ID}(?:\\?.*)?$`),
    async (route) => {
      if (route.request().method() === "POST") {
        const command = route.request().postDataJSON();
        submittedCommands.push(command);
        await route.fulfill({
          json:
            command.type === "fork_message"
              ? {
                  forkContext: {
                    text: forkHistory,
                    launchConfig: {
                      model: imageModel.id,
                      thinkingOptionId: "high",
                    },
                  },
                }
              : { accepted: true },
        });
        return;
      }
      await route.fulfill({ json: { snapshot } });
    },
  );

  await page.goto("/agents/new?workspaceId=workspace&provider=codex");
  const composer = page.getByTestId("agent-composer").getByRole("combobox");
  const send = page.getByRole("button", { name: "Send message" });
  // Typing starts before the model catalog answers; only sending waits on it.
  await expect(composer).toBeEnabled();
  await expect(composer).toBeFocused();
  await composer.fill("First agent prompt over HTTP");
  await expect(send).toBeDisabled();
  await expect(send).toHaveAttribute("title", "Model defaults are still loading");
  await composer.press("Enter");
  await expect(
    page.getByRole("alert").filter({ hasText: "Model defaults are still loading" }).first(),
  ).toBeVisible();
  expect(createdSessions).toBe(0);
  await expect(composer).toHaveValue("First agent prompt over HTTP");
  releaseCatalog();
  await expect(send).toBeEnabled();
  await expect(page.getByTestId("agent-model-effort-trigger")).toBeVisible();
  await composer.press("Enter");
  await expect.poll(() => submittedCommands.length).toBe(1);
  await page.waitForURL(`**/agents/${SESSION_ID}`);

  await composer.fill("Follow-up agent prompt over HTTP");
  await composer.press("Enter");
  await expect.poll(() => submittedCommands.length).toBe(2);
  expect(submittedCommands).toEqual([
    {
      type: "prompt",
      message: "First agent prompt over HTTP",
      clientMessageId: expect.any(String),
    },
    {
      type: "prompt",
      message: "Follow-up agent prompt over HTTP",
      clientMessageId: expect.any(String),
    },
  ]);
  const ids = submittedCommands.map((command) => command.clientMessageId);
  expect(ids.every((id) => typeof id === "string" && id.length > 0)).toBe(true);
  expect(new Set(ids).size).toBe(2);
  await expect(page.getByText("Codex command failed", { exact: true })).toHaveCount(0);
  snapshot.messages = [
    {
      role: "user",
      id: "original-user",
      content: [{ type: "text", text: "Original question" }],
      timestamp: 1,
    },
    {
      role: "assistant",
      id: "original-answer",
      content: [{ type: "text", text: "Original answer" }],
      timestamp: 2,
    },
  ];
  const completedMessages = snapshot.messages;
  snapshot.status = "running";
  snapshot.messages = [
    ...completedMessages,
    { role: "user", id: "current-user", content: "Keep checking", timestamp: 3 },
    { role: "assistant", id: "progress", content: [{ type: "text", text: "Checking the files" }], timestamp: 4 },
    { role: "assistant", id: "tool", content: [{ type: "toolCall", id: "call", name: "bash", arguments: { command: "ls" } }], timestamp: 5 },
  ];
  await page.reload();
  const transcriptActions = page.getByTestId("agent-message-list").locator('[data-slot="message-actions"]');
  await expect(transcriptActions).toHaveCount(1);
  await page.mouse.move(0, 0);
  await expect(transcriptActions).toHaveCSS("opacity", "1");
  snapshot.messages.push({ role: "assistant", id: "final", content: [{ type: "text", text: "Finished checking" }], timestamp: 6 });
  await page.reload();
  await expect(page.getByText("Finished checking", { exact: true })).toBeVisible();
  await expect(transcriptActions).toHaveCount(1);
  snapshot.status = "idle";
  await page.reload();
  await expect(transcriptActions).toHaveCount(2);
  await expect(page.getByText("Checking the files", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Finished checking", { exact: true })).toBeVisible();
  const workSummary = page.getByTestId("agent-work-summary");
  await expect(workSummary).toHaveAttribute("aria-expanded", "false");
  await workSummary.click();
  await expect(workSummary).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByText("Checking the files", { exact: true })).toBeVisible();
  await expect(transcriptActions).toHaveCount(2);
  await workSummary.click();
  await expect(page.getByText("Checking the files", { exact: true })).toHaveCount(0);
  snapshot.messages = completedMessages;
  await page.reload();
  await page.mouse.move(0, 0);
  const messageActions = page.locator('[data-slot="message-actions"]');
  await expect(messageActions).toHaveCSS("opacity", "1");
  await expectHorizontalMessageActions(messageActions);
  await page.getByRole("button", { name: "Fork from this response" }).click();
  await page.mouse.move(0, 0);
  await expect(messageActions).toHaveCSS("opacity", "1");
  await page
    .getByRole("menuitem", { name: "Fork in another workspace" })
    .click();
  await page.waitForURL("**/agents/new?**");
  await expect(page.getByText("Chat history attached")).toBeVisible();
  // "Fork in another workspace" lands on the folder pill; the agent is fixed.
  const forkWorkspace = page.getByRole("combobox", { name: "Workspace", exact: true });
  await expect(forkWorkspace).toContainText("Runtime test");
  await expect(forkWorkspace).toBeFocused();
  await expect(page.getByRole("combobox", { name: "Agent", exact: true })).toHaveCount(0);
  await expect(composer).toHaveValue("");
  expect(createdSessions).toBe(1);
  expect(submittedCommands.at(-1)).toMatchObject({
    type: "fork_message",
    messageId: "original-answer",
  });
  await composer.fill("Continue the fork");
  await composer.press("Enter");
  await expect.poll(() => createdSessions).toBe(2);
  await expect
    .poll(() => submittedCommands.at(-1))
    .toMatchObject({
      type: "prompt",
      message: `${forkHistory}\n\nContinue the fork`,
    });
  await page.waitForURL(`**/agents/${SESSION_ID}`);
  expect(errors).toEqual([]);
});

test("keeps unsent agent messages per session and new-session page", async ({
  page,
}) => {
  await page.goto(await setupUrl());
  await page.locator("#name").fill("Agent Draft Tester");
  await page.locator("#email").fill("agent-drafts@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/");
  seedAgentSession();
  const db = openE2eDatabase();
  try {
    db.prepare(`
      INSERT INTO agent_sessions (
        id, workspace_id, provider_session_id, provider_session_path,
        name, first_message, message_count
      ) VALUES ('second-session', 'workspace', 'native-second',
        '/tmp/runtime-second.jsonl', 'Second session', 'Second prompt', 1)
    `).run();
  } finally {
    db.close();
  }

  await page.addInitScript(() => {
    class FakeEventSource extends EventTarget {
      onopen: ((event: Event) => void) | null = null;
      constructor() { super(); setTimeout(() => this.onopen?.(new Event("open")), 0); }
      close() {}
    }
    Object.assign(window, { EventSource: FakeEventSource });
  });
  const snapshot = runtimeSnapshot(Date.now());
  snapshot.status = "idle";
  snapshot.activeTurn = null;
  snapshot.state.isStreaming = false;
  await page.route(/\/api\/agent-sessions\/([^/?]+)(?:\?.*)?$/, (route) => {
    const sessionId = new URL(route.request().url()).pathname.split("/").at(-1);
    return route.fulfill({ json: { snapshot: { ...snapshot, sessionId } } });
  });
  await page.route("**/api/agent-workspaces/workspace/catalog?provider=codex", (route) =>
    route.fulfill({ json: { provider: "codex", models: [imageModel], modes: [] } }),
  );
  const composer = page.getByTestId("agent-composer").getByRole("combobox");
  const sessionLink = (name: string) =>
    page
      .getByRole("list", { name: "Agent workspaces", exact: true })
      .getByRole("link", { name: new RegExp(`^(\\w+: )?${name} `) })
      .first();

  await page.goto(`/agents/${SESSION_ID}`);
  await composer.fill("  Unsent runtime prompt\n\n  with indentation  ");
  await sessionLink("Second session").click();
  await page.waitForURL("**/agents/second-session");
  await expect(composer).toHaveValue("");
  await composer.fill("Unsent second prompt");

  await sessionLink("Runtime activity").click();
  await page.waitForURL(`**/agents/${SESSION_ID}`);
  await expect(composer).toHaveValue(
    "  Unsent runtime prompt\n\n  with indentation  ",
  );
  await page.reload();
  await expect(composer).toHaveValue(
    "  Unsent runtime prompt\n\n  with indentation  ",
  );
  await sessionLink("Second session").click();
  await expect(composer).toHaveValue("Unsent second prompt");

  await page.goto("/agents/new?workspaceId=workspace&provider=codex");
  await expect(composer).toBeEnabled();
  await expect(composer).toHaveValue("");
  await composer.fill("Unsent new-session prompt");
  await sessionLink("Runtime activity").click();
  await page.waitForURL(`**/agents/${SESSION_ID}`);
  await page.goto("/agents/new?workspaceId=workspace&provider=codex");
  await expect(composer).toHaveValue("Unsent new-session prompt");
});

test("requires inspection before retrying an uncertain queued message", async ({
  page,
}) => {
  await page.goto(await setupUrl());
  await page.locator("#name").fill("Uncertain Queue E2E Admin");
  await page
    .locator("#email")
    .fill("uncertain-queue-admin@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/");
  seedAgentSession();

  const snapshot = runtimeSnapshot(Date.now() - 3_000);
  snapshot.queuedMessages = [
    {
      id: "uncertain-message",
      message: "Check whether this was delivered",
      status: "uncertain",
    },
  ];
  const submittedCommands: Array<Record<string, unknown>> = [];
  await page.route(
    new RegExp(`/api/agent-sessions/${SESSION_ID}(?:\\?.*)?$`),
    async (route) => {
      if (route.request().method() === "POST") {
        submittedCommands.push(
          route.request().postDataJSON() as Record<string, unknown>,
        );
        await route.fulfill({
          contentType: "application/json",
          body: JSON.stringify({ accepted: true, queuedMessages: [] }),
        });
        return;
      }
      await route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({ snapshot }),
      });
    },
  );
  await page.addInitScript(() => {
    class FakeEventSource extends EventTarget {
      onopen: ((event: Event) => void) | null = null;
      onerror: ((event: Event) => void) | null = null;

      constructor() {
        super();
        window.setTimeout(() => this.onopen?.(new Event("open")), 0);
      }

      close() {}
    }
    Object.assign(window, { EventSource: FakeEventSource });
  });

  await page.goto(`/agents/${SESSION_ID}`);
  const composer = page.getByTestId("agent-composer").getByRole("combobox");
  const uncertainQueueItem = page
    .locator('section[aria-label="Pending messages"] article')
    .filter({ hasText: "Check whether this was delivered" });
  await expect(uncertainQueueItem).toContainText(
    "Delivery unknown — inspect the session before resending",
  );
  await expect(
    uncertainQueueItem.getByRole("button", { name: "Edit queued message" }),
  ).toBeVisible();
  await expect(
    uncertainQueueItem.getByRole("button", { name: "Delete queued message" }),
  ).toBeVisible();
  await expect(
    uncertainQueueItem.getByRole("button", {
      name: "Steer with queued message",
    }),
  ).toHaveCount(0);

  await uncertainQueueItem
    .getByRole("button", { name: "Edit queued message" })
    .click();
  await expect.poll(() => submittedCommands.at(-1)).toMatchObject({
    type: "remove_queued_message",
    id: "uncertain-message",
  });
  await expect(composer).toHaveValue("Check whether this was delivered");
  await expect(uncertainQueueItem).toHaveCount(0);
});

test("shows durable turn activity without changing completed tool status", async ({
  page,
}, testInfo) => {
  test.setTimeout(60_000);
  await page.goto(await setupUrl());
  await page.locator("#name").fill("Runtime E2E Admin");
  await page.locator("#email").fill("runtime-admin@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/");
  seedAgentSession();

  const startedAt = Date.now() - 3_000;
  const snapshot: ReturnType<typeof runtimeSnapshot> & {
    pendingInteraction?: Record<string, unknown>;
  } = runtimeSnapshot(startedAt);
  let retryRequested = false;
  let interactionResponse: Record<string, unknown> | null = null;
  let runtimeAvailable = true;
  let releaseCompact: (() => void) | null = null;
  const submittedCommands: Array<Record<string, unknown>> = [];
  const workspaceDirectoryRequests: string[] = [];
  const workspaceFileRequests: string[] = [];
  const workspaceDiffRequests: string[] = [];
  await page.exposeFunction(
    "__setAgentRuntimeAvailable",
    (available: boolean) => {
      runtimeAvailable = available;
    },
  );
  await page.route("**/api/uploads", async (route) => {
    if (route.request().method() !== "POST") {
      await route.fallback();
      return;
    }
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        url: `/api/uploads/${IMAGE_UPLOAD_ID}`,
        mediaType: "image/png",
        filename: "clipboard.png",
        category: "image",
        size: TEST_PNG.byteLength,
        pageCount: null,
        truncated: false,
      }),
    });
  });
  await page.route(`**/api/uploads/${IMAGE_UPLOAD_ID}`, async (route) => {
    await route.fulfill({
      contentType: "image/png",
      body: TEST_PNG,
    });
  });
  await page.route(
    new RegExp(`/api/agent-sessions/${SESSION_ID}(?:\\?.*)?$`),
    async (route) => {
      if (route.request().method() === "POST") {
        const command = route.request().postDataJSON() as {
          type?: string;
          message?: string;
          [key: string]: unknown;
        };
        submittedCommands.push(command);
        if (command.type === "interaction_response") {
          interactionResponse = command;
          delete snapshot.pendingInteraction;
        }
        if (command.type === "retry_interactive") retryRequested = true;
        if (command.type === "set_collaboration_mode") {
          snapshot.state.collaborationMode = command.mode;
        }
        if (
          command.type === "prompt" &&
          command.message?.trim() === "/plan"
        ) {
          snapshot.state.collaborationMode =
            snapshot.state.collaborationMode === "plan" ? "default" : "plan";
        }
        if (command.type === "set_model") {
          snapshot.state.model = snapshot.models.find(
            (model) => model.id === command.modelId,
          );
        }
        if (command.type === "set_thinking_level") {
          snapshot.state.thinkingLevel = command.level;
        }
        if (command.type === "set_fast_mode") {
          snapshot.state.fastModeEnabled = command.enabled;
        }
        if (command.type === "set_mode") {
          snapshot.state.modeId = command.modeId;
        }
        if (command.type === "update_goal") {
          if (command.action === "clear") {
            snapshot.state.goal = null;
          } else {
            const current =
              snapshot.state.goal &&
              typeof snapshot.state.goal === "object"
                ? snapshot.state.goal
                : {};
            snapshot.state.goal = {
              ...current,
              ...(command.action === "set" &&
              typeof command.objective === "string"
                ? { objective: command.objective }
                : {}),
              status:
                command.action === "pause" ? "paused" : "active",
            };
          }
        }
        if (
          command.type === "abort" ||
          command.type === "queue" ||
          command.type === "remove_queued_message" ||
          command.type === "steer_queued_message"
        ) {
          await new Promise((resolve) => setTimeout(resolve, 750));
        }
        if (command.type === "compact") {
          // Some providers answer a manual compaction only when it finishes.
          await new Promise<void>((resolve) => {
            releaseCompact = resolve;
          });
        }
        const queueResult =
          command.type === "queue"
            ? {
                queuedMessages: [
                  {
                    id: "queued-message",
                    message: command.message,
                    ...(Array.isArray(command.images)
                      ? { images: command.images }
                      : {}),
                    status: "pending",
                  },
                ],
              }
            : command.type === "remove_queued_message" ||
                command.type === "steer_queued_message"
              ? { queuedMessages: [] }
              : {};
        await route.fulfill({
          contentType: "application/json",
          body: JSON.stringify({
            accepted: true,
            ...(command.type === "rewind"
              ? {
                  sessionId: SESSION_ID,
                  draft: "Inspect the runtime",
                }
              : {}),
            ...(command.type === "show_usage"
              ? { usage: { planType: "plus", windows: [] } }
              : {}),
            ...queueResult,
          }),
        });
        return;
      }
      if (!runtimeAvailable) {
        await route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({ error: "Runtime test connector unavailable" }),
        });
        return;
      }
      const after = new URL(route.request().url()).searchParams.get("after");
      const separator = after?.lastIndexOf(":") ?? -1;
      const sequence = Number(after?.slice(separator + 1));
      const cursor =
        after &&
        separator > 0 &&
        Number.isSafeInteger(sequence) &&
        sequence >= 0
          ? { epoch: after.slice(0, separator), sequence }
          : null;
      await route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({
          snapshot,
          ...(cursor
            ? { sync: { reset: true, cursor, snapshot } }
            : {}),
        }),
      });
    },
  );
  await page.route("**/api/agent-connections", async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as {
      connections: AgentConnectionListItem[];
    };
    for (const connection of body.connections) {
      for (const workspace of connection.workspaces) {
        for (const session of workspace.sessions) {
          if (session.id === SESSION_ID) session.runtimeStatus = "running";
        }
      }
    }
    await route.fulfill({ response, json: body });
  });
  await page.route(
    new RegExp("/api/agent-workspaces/workspace/git-status$"),
    async (route) => {
      await route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({
          status: {
            isGit: true,
            repositoryRoot: "/tmp/runtime-test",
            branch: "feature/runtime-status",
            upstream: "origin/feature/runtime-status",
            ahead: 2,
            behind: 1,
            dirty: true,
            changedFiles: 2,
            additions: 8,
            deletions: 3,
            lineStatsComplete: true,
            files: [
              {
                path: "src/index.ts",
                originalPath: null,
                indexStatus: null,
                worktreeStatus: "M",
              },
              {
                path: "removed.ts",
                originalPath: null,
                indexStatus: null,
                worktreeStatus: "D",
              },
            ],
          },
        }),
      });
    },
  );
  await page.route(
    new RegExp("/api/agent-workspaces/workspace/files(?:\\?.*)?$"),
    async (route) => {
      const directoryPath =
        new URL(route.request().url()).searchParams.get("path") ?? ".";
      workspaceDirectoryRequests.push(directoryPath);
      await route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({
          listing:
            directoryPath === "src"
              ? {
                  path: "src",
                  entries: [
                    {
                      name: "index.ts",
                      path: "src/index.ts",
                      kind: "file",
                      symlink: false,
                    },
                  ],
                  truncated: false,
                }
              : {
                  path: ".",
                  entries: [
                    {
                      name: "src",
                      path: "src",
                      kind: "directory",
                      symlink: false,
                    },
                    {
                      name: "README.md",
                      path: "README.md",
                      kind: "file",
                      symlink: false,
                    },
                    {
                      name: "rows.csv",
                      path: "rows.csv",
                      kind: "file",
                      symlink: false,
                    },
                    {
                      name: "logo.svg",
                      path: "logo.svg",
                      kind: "file",
                      symlink: false,
                    },
                    {
                      name: "shot.png",
                      path: "shot.png",
                      kind: "file",
                      symlink: false,
                    },
                    {
                      name: "generated.log",
                      path: "generated.log",
                      kind: "file",
                      symlink: false,
                      ignored: true,
                    },
                  ],
                  truncated: false,
                },
        }),
      });
    },
  );
  await page.route(
    new RegExp("/api/agent-workspaces/workspace/file(?:\\?.*)?$"),
    async (route) => {
      const filePath =
        new URL(route.request().url()).searchParams.get("path") ?? "README.md";
      workspaceFileRequests.push(filePath);
      if (filePath === "shot.png") {
        // Images are only sent to a client that asked for them.
        const images =
          new URL(route.request().url()).searchParams.get("images") === "1";
        await route.fulfill(
          images
            ? {
                contentType: "application/json",
                body: JSON.stringify({
                  file: {
                    kind: "image",
                    encoding: "base64",
                    mediaType: "image/png",
                    path: filePath,
                    content: TEST_PNG.toString("base64"),
                    size: TEST_PNG.length,
                    modifiedAt: 100,
                  },
                }),
              }
            : {
                status: 400,
                contentType: "application/json",
                body: JSON.stringify({
                  error: "Binary files cannot be previewed.",
                }),
              },
        );
        return;
      }
      const content =
        {
          "README.md":
            "# Runtime guide\n\nRead [the entry point](src/index.ts) and [the site](https://example.com).\n\n![Screenshot](./shot.png)\n\n- one\n- two\n",
          "rows.csv": 'name,total\n"Ada, Countess",3\nGrace,5\n',
          "logo.svg":
            '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="teal"/></svg>',
        }[filePath] ??
        `export function AgentSessionView() {\n  return "${"long line ".repeat(40)}";\n}\n`;
      await route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({
          file: {
            kind: "text",
            encoding: "utf-8",
            path: filePath,
            content,
            size: content.length,
            modifiedAt: 100,
          },
        }),
      });
    },
  );
  await page.route(
    new RegExp("/api/agent-workspaces/workspace/file-diff(?:\\?.*)?$"),
    async (route) => {
      const filePath =
        new URL(route.request().url()).searchParams.get("path") ?? "";
      workspaceDiffRequests.push(filePath);
      await route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({
          diff: {
            path: filePath,
            patch:
              filePath === "removed.ts"
                ? "diff --git a/removed.ts b/removed.ts\ndeleted file mode 100644\n--- a/removed.ts\n+++ /dev/null\n@@ -1 +0,0 @@\n-export const removed = true;\n"
                : "diff --git a/src/index.ts b/src/index.ts\nindex 1111111..2222222 100644\n--- a/src/index.ts\n+++ b/src/index.ts\n@@ -1,2 +1,2 @@\n export function AgentSessionView() {\n-  return undefined;\n+  return null;\n",
            truncated: false,
            binary: false,
          },
        }),
      });
    },
  );
  await page.addInitScript(() => {
    type RuntimeEnvelope = {
      epoch: string;
      sequence: number;
      type: "runtime_event" | "snapshot";
      data: Record<string, unknown>;
    };
    type RuntimeControls = {
      emit: (envelope: RuntimeEnvelope) => void;
      disconnect: () => Promise<void>;
      reconnect: () => Promise<void>;
      connected: () => boolean;
    };
    const setRuntimeAvailable = (
      window as unknown as {
        __setAgentRuntimeAvailable: (available: boolean) => Promise<void>;
      }
    ).__setAgentRuntimeAvailable;

    const sources: FakeEventSource[] = [];
    let online = true;
    class FakeEventSource extends EventTarget {
      readonly url: string;
      onopen: ((event: Event) => void) | null = null;
      onerror: ((event: Event) => void) | null = null;

      constructor(url: string | URL) {
        super();
        this.url = String(url);
        sources.push(this);
        window.setTimeout(() => {
          if (online && sources.includes(this)) {
            this.onopen?.(new Event("open"));
          }
        }, 0);
      }

      close() {
        const index = sources.indexOf(this);
        if (index >= 0) sources.splice(index, 1);
      }
    }
    const runtimeSources = () =>
      sources.filter(
        (source) =>
          source.url.includes("/api/agent-sessions/") &&
          source.url.includes("/events"),
      );

    const controls: RuntimeControls = {
      emit(envelope) {
        for (const source of runtimeSources()) {
          source.dispatchEvent(
            new MessageEvent("runtime", {
              data: JSON.stringify(envelope),
            }),
          );
        }
      },
      async disconnect() {
        online = false;
        await setRuntimeAvailable(false);
        for (const source of runtimeSources()) {
          source.onerror?.(new Event("error"));
        }
      },
      async reconnect() {
        await setRuntimeAvailable(true);
        online = true;
        for (const source of runtimeSources()) {
          source.onopen?.(new Event("open"));
        }
      },
      connected() {
        return runtimeSources().length > 0;
      },
    };
    Object.assign(window, {
      EventSource: FakeEventSource,
      __agentRuntimeControls: controls,
    });
  });

  await page.goto(`/agents/${SESSION_ID}`);
  await page.waitForFunction(
    () =>
      (
        window as unknown as {
          __agentRuntimeControls: { connected: () => boolean };
        }
      ).__agentRuntimeControls.connected(),
  );
  await page.evaluate((initialSnapshot) => {
    const controls = (
      window as unknown as {
        __agentRuntimeControls: {
          emit: (envelope: unknown) => void;
        };
      }
    ).__agentRuntimeControls;
    controls.emit({
      epoch: "runtime-test",
      sequence: 1,
      type: "snapshot",
      data: initialSnapshot,
    });
  }, snapshot);

  const sessionActivity = page
    .getByRole("list", { name: "Agent workspaces", exact: true })
    .getByRole("link", { name: /^Working: Runtime activity / });
  await expect(sessionActivity).toBeVisible();
  const agentHeader = page.getByTestId("agent-session-header");
  const agentComposer = page.getByTestId("agent-composer");
  await expect(
    agentHeader.getByTestId("agent-provider-identity"),
  ).toHaveAccessibleName("Codex agent");
  await expect(agentHeader.getByTestId("agent-workspace-path")).toHaveText(
    "/tmp/runtime-test",
  );
  await expect(agentHeader.getByTestId("agent-workspace-path")).toHaveAttribute(
    "title",
    "/tmp/runtime-test",
  );
  await expect(
    page.getByRole("button", { name: /overtchat\/overtchat PR #232/u }),
  ).toBeVisible();
  await expect(page.getByTestId("agent-link-icon-github")).toBeVisible();
  await expect(page.getByTestId("agent-link-icon-typescript")).toBeVisible();
  await expect(page.getByTestId("agent-link-icon-web")).toBeVisible();
  await expect(page.getByTestId("agent-link-icon-json")).toBeVisible();
  await expect(page.getByTestId("agent-link-icon-csharp")).toBeVisible();
  await expect(page.getByTestId("agent-link-icon-file")).toBeVisible();
  const agentViewLink = page
    .getByTestId("agent-workspace-link")
    .filter({ hasText: "the agent view" });
  await expect(agentViewLink).toBeVisible();
  await expect(agentViewLink).toHaveAttribute(
    "data-workspace-path",
    "apps/web/components/agents/AgentSessionView.tsx",
  );
  await expect(agentViewLink).toHaveAttribute("data-line-start", "391");
  expect(workspaceDirectoryRequests).toEqual([]);
  expect(workspaceFileRequests).toEqual([]);
  await agentViewLink.click();
  const workspacePane = page.getByTestId("agent-workspace-pane");
  await expect(workspacePane).toBeVisible();
  await expect(
    workspacePane.getByLabel(
      "File path: Runtime test/apps/web/components/agents/AgentSessionView.tsx",
    ),
  ).toBeVisible();
  await expect(workspacePane).toContainText("AgentSessionView");
  const codeToken = workspacePane.locator("[data-workspace-code-token]").first();
  const themeWasDark = await page.evaluate(() =>
    document.documentElement.classList.contains("dark"),
  );
  await page.evaluate(() => document.documentElement.classList.add("dark"));
  await expect
    .poll(() =>
      codeToken.evaluate((element) => {
        const styles = getComputedStyle(element);
        const darkColor = styles.getPropertyValue("--shiki-dark").trim();
        if (!darkColor) return false;
        const probe = document.createElement("span");
        probe.style.color = darkColor;
        document.body.appendChild(probe);
        const expected = getComputedStyle(probe).color;
        probe.remove();
        return styles.color === expected;
      }),
    )
    .toBe(true);
  if (!themeWasDark) {
    await page.evaluate(() => document.documentElement.classList.remove("dark"));
  }
  await expect(
    workspacePane.getByRole("tab", {
      name: "Open apps/web/components/agents/AgentSessionView.tsx",
    }),
  ).toHaveAttribute("aria-selected", "true");
  await workspacePane.getByRole("tab", { name: "Files" }).click();
  await expect(workspacePane.getByRole("heading", { name: "Changes" })).toBeVisible();
  await expect(workspacePane.getByRole("heading", { name: "Files" })).toBeVisible();
  await expect(
    workspacePane.getByRole("button", {
      name: "src/index.ts Modified",
      exact: true,
    }),
  ).toHaveAttribute("data-git-status", "modified");
  const sourceDirectory = workspacePane.getByRole("button", {
    name: "src",
    exact: true,
  });
  await expect(sourceDirectory).toHaveAttribute("data-git-status", "modified");
  await expect(
    workspacePane.getByRole("button", { name: "generated.log", exact: true }),
  ).toHaveAttribute("data-git-status", "ignored");
  await sourceDirectory.click();
  await expect(
    workspacePane.getByRole("button", {
      name: "index.ts Modified",
      exact: true,
    }),
  ).toHaveAttribute("data-git-status", "modified");
  const requestsBeforeIdle = [...workspaceDirectoryRequests];
  await page.waitForTimeout(3_200);
  expect(workspaceDirectoryRequests).toEqual(requestsBeforeIdle);
  const rootRequestsBeforeRefresh = workspaceDirectoryRequests.filter(
    (path) => path === ".",
  ).length;
  const sourceRequestsBeforeRefresh = workspaceDirectoryRequests.filter(
    (path) => path === "src",
  ).length;
  await workspacePane
    .getByRole("button", { name: "Refresh workspace files" })
    .click();
  await expect
    .poll(
      () =>
        workspaceDirectoryRequests.filter((path) => path === ".").length,
    )
    .toBeGreaterThan(rootRequestsBeforeRefresh);
  await expect
    .poll(
      () =>
        workspaceDirectoryRequests.filter((path) => path === "src").length,
    )
    .toBeGreaterThan(sourceRequestsBeforeRefresh);
  await workspacePane
    .getByRole("button", { name: "index.ts Modified", exact: true })
    .click();
  await expect(
    workspacePane.getByLabel("File path: Runtime test/src/index.ts"),
  ).toHaveAttribute("data-git-status", "modified");
  await expect(
    workspacePane.getByRole("tab", {
      name: "Open apps/web/components/agents/AgentSessionView.tsx",
    }),
  ).toBeVisible();
  const indexTab = workspacePane.getByRole("tab", {
    name: "Open src/index.ts",
  });
  await expect(indexTab).toHaveAttribute("aria-selected", "true");
  await expect(indexTab.locator("..")).toHaveAttribute(
    "data-git-status",
    "modified",
  );
  await page.screenshot({
    path: testInfo.outputPath("runtime-workspace-tabs.png"),
    fullPage: true,
  });
  await workspacePane
    .getByRole("button", { name: "Close src/index.ts" })
    .click();
  await expect(indexTab).toHaveCount(0);
  await expect(
    workspacePane.getByRole("tab", {
      name: "Open apps/web/components/agents/AgentSessionView.tsx",
    }),
  ).toHaveAttribute("aria-selected", "true");

  // Documents open rendered, and their links to workspace files open here.
  await workspacePane.getByRole("tab", { name: "Files" }).click();
  await workspacePane
    .getByRole("button", { name: "README.md", exact: true })
    .click();
  const renderedMarkdown = workspacePane.getByTestId("agent-workspace-markdown");
  await expect(
    renderedMarkdown.getByRole("heading", { name: "Runtime guide" }),
  ).toBeVisible();
  await expect(renderedMarkdown.getByRole("listitem")).toHaveCount(2);
  // A picture the document embeds loads from the workspace.
  await expect(
    renderedMarkdown.getByRole("img", { name: "Screenshot" }),
  ).toHaveJSProperty("naturalWidth", 1);
  await expect(workspacePane.locator("[data-workspace-code-token]")).toHaveCount(0);
  // Links that leave the workspace keep the app's usual confirmation.
  await expect(
    renderedMarkdown.getByRole("button", { name: "the site" }),
  ).toHaveAttribute("data-streamdown", "link");
  await renderedMarkdown
    .getByRole("button", { name: "the entry point" })
    .click();
  await expect(
    workspacePane.getByRole("tab", { name: "Open src/index.ts" }),
  ).toHaveAttribute("aria-selected", "true");

  // Long lines scroll sideways until wrapping is turned on.
  const wrapToggle = workspacePane.getByRole("button", {
    name: "Wrap long lines",
  });
  const sourceLine = workspacePane.locator('[data-line="2"]');
  await expect(wrapToggle).toHaveAttribute("aria-pressed", "false");
  const unwrappedHeight = (await sourceLine.boundingBox())!.height;
  await wrapToggle.click();
  await expect(wrapToggle).toHaveAttribute("aria-pressed", "true");
  await expect
    .poll(async () => (await sourceLine.boundingBox())!.height)
    .toBeGreaterThan(unwrappedHeight);
  await wrapToggle.click();
  await workspacePane
    .getByRole("button", { name: "Close src/index.ts" })
    .click();

  // The source stays one click away, and the choice survives a tab switch.
  await workspacePane.getByRole("tab", { name: "Open README.md" }).click();
  await expect(renderedMarkdown).toBeVisible();
  await expect(wrapToggle).toHaveCount(0);
  await workspacePane.getByRole("button", { name: "Show source" }).click();
  await expect(renderedMarkdown).toHaveCount(0);
  await expect(workspacePane).toContainText("# Runtime guide");
  await workspacePane.getByRole("tab", { name: "Files" }).click();
  await workspacePane
    .getByRole("button", { name: "rows.csv", exact: true })
    .click();
  await expect(
    workspacePane.getByRole("columnheader", { name: "total" }),
  ).toBeVisible();
  await expect(
    workspacePane.getByRole("cell", { name: "Ada, Countess" }),
  ).toBeVisible();
  await workspacePane.getByRole("tab", { name: "Open README.md" }).click();
  await expect(workspacePane).toContainText("# Runtime guide");
  await expect(
    workspacePane.getByRole("button", { name: "Show preview" }),
  ).toHaveAttribute("aria-pressed", "true");

  await workspacePane.getByRole("tab", { name: "Files" }).click();
  await workspacePane
    .getByRole("button", { name: "logo.svg", exact: true })
    .click();
  await expect(workspacePane.getByRole("img", { name: "logo.svg" })).toHaveJSProperty(
    "naturalWidth",
    40,
  );

  await workspacePane.getByRole("tab", { name: "Files" }).click();
  await workspacePane
    .getByRole("button", { name: "shot.png", exact: true })
    .click();
  await expect(workspacePane.getByRole("img", { name: "shot.png" })).toHaveJSProperty(
    "naturalWidth",
    1,
  );
  await expect(wrapToggle).toHaveCount(0);

  // A changed file opens on its changes, with its contents one click away.
  expect(workspaceDiffRequests).toEqual([]);
  await workspacePane.getByRole("tab", { name: "Files" }).click();
  await workspacePane
    .getByRole("button", { name: "src/index.ts Modified", exact: true })
    .click();
  const fileDiff = workspacePane.getByTestId("agent-workspace-diff");
  await expect(fileDiff).toContainText("+  return null;");
  await expect(fileDiff).toContainText("@@ -1,2 +1,2 @@");
  await expect(fileDiff).not.toContainText("diff --git");
  const changesToggle = workspacePane.getByRole("button", {
    name: "Show changes",
  });
  await expect(changesToggle).toHaveAttribute("aria-pressed", "true");
  await changesToggle.click();
  await expect(fileDiff).toHaveCount(0);
  await expect(
    workspacePane.locator("[data-workspace-code-token]").first(),
  ).toBeVisible();
  await expect(changesToggle).toHaveAttribute("aria-pressed", "false");

  // A deleted file has only its changes to show.
  await workspacePane.getByRole("tab", { name: "Files" }).click();
  await workspacePane
    .getByRole("button", { name: "removed.ts Deleted", exact: true })
    .click();
  await expect(fileDiff).toContainText("-export const removed = true;");
  await expect(changesToggle).toHaveCount(0);
  expect(workspaceFileRequests).not.toContain("removed.ts");

  await workspacePane.getByRole("button", { name: "Copy", exact: true }).click();
  await page.getByRole("menuitem", { name: "Copy path" }).click();
  await expect(page.getByText("File path copied")).toBeVisible();

  for (const path of [
    "README.md",
    "rows.csv",
    "logo.svg",
    "shot.png",
    "src/index.ts",
    "removed.ts",
  ]) {
    await workspacePane.getByRole("button", { name: `Close ${path}` }).click();
  }
  await expect(
    workspacePane.getByRole("tab", {
      name: "Open apps/web/components/agents/AgentSessionView.tsx",
    }),
  ).toHaveAttribute("aria-selected", "true");

  const workspaceResizeHandle = page.getByRole("separator", {
    name: "Resize workspace files",
  });
  const paneWidthBeforeResize = await workspacePane.evaluate(
    (element) => element.getBoundingClientRect().width,
  );
  const resizeBox = await workspaceResizeHandle.boundingBox();
  expect(resizeBox).not.toBeNull();
  await page.mouse.move(resizeBox!.x + resizeBox!.width / 2, resizeBox!.y + 100);
  await page.mouse.down();
  await page.mouse.move(resizeBox!.x - 96, resizeBox!.y + 100, { steps: 4 });
  await page.mouse.up();
  await expect
    .poll(() =>
      workspacePane.evaluate((element) => element.getBoundingClientRect().width),
    )
    .toBeGreaterThan(paneWidthBeforeResize + 70);
  await expect
    .poll(() =>
      page.evaluate(() =>
        JSON.parse(
          window.localStorage.getItem("overtchat:agent-workspace-pane-width") ??
            "0",
        ),
      ),
    )
    .toBeGreaterThan(paneWidthBeforeResize + 70);

  await workspacePane
    .getByRole("button", { name: "Close workspace files" })
    .click();
  await expect(
    agentHeader.getByRole("button", { name: "Open workspace files" }),
  ).toHaveAttribute("aria-pressed", "false");
  // The pane toggles end the header in a fixed order: terminal, then files.
  await expect(agentHeader.getByRole("button").nth(-2)).toHaveAccessibleName(
    "Open workspace terminal",
  );
  await expect(agentHeader.getByRole("button").last()).toHaveAccessibleName(
    "Open workspace files",
  );
  await agentHeader.getByRole("button", { name: "Open workspace files" }).click();
  await expect(
    agentHeader.getByRole("button", { name: "Close workspace files" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect
    .poll(() =>
      workspacePane.evaluate((element) => element.getBoundingClientRect().width),
    )
    .toBeGreaterThan(paneWidthBeforeResize + 70);
  await workspaceResizeHandle.dblclick();
  await expect
    .poll(() =>
      workspacePane.evaluate((element) => element.getBoundingClientRect().width),
    )
    .toBeCloseTo(512, 0);
  await workspacePane
    .getByRole("button", { name: "Close workspace files" })
    .click();
  const fileRequestsAfterClose = [...workspaceFileRequests];
  expect(fileRequestsAfterClose.length).toBeGreaterThan(0);
  await page.waitForTimeout(2_200);
  expect(workspaceFileRequests).toEqual(fileRequestsAfterClose);
  await expect(
    page.getByRole("button", { name: "the docs", exact: true }),
  ).toBeVisible();
  await expect(
    page
      .getByTestId("agent-workspace-link")
      .filter({ hasText: "the fixture" }),
  ).toBeVisible();
  await expect(
    agentHeader.getByTestId("agent-model-effort-trigger"),
  ).toHaveCount(0);
  await expect(
    agentComposer.getByRole("button", {
      name: "Model and effort: GPT-5.6, High",
    }),
  ).toBeEnabled();
  await expect(agentComposer.getByRole("button", { name: "Plan mode" })).toHaveCount(0);
  await expect(
    agentComposer.getByRole("button", { name: "Fast", exact: true }),
  ).toHaveCount(0);
  const permissionsControl = agentComposer.getByRole("button", {
    name: "Permissions: Default Permissions",
  });
  await expect(permissionsControl).toBeEnabled();
  await permissionsControl.click();
  await page
    .getByRole("menu", { name: "Permissions" })
    .getByRole("menuitem", { name: /Auto-review/u })
    .click();
  await expect.poll(() => submittedCommands.at(-1)).toMatchObject({
    type: "set_mode",
    modeId: "auto-review",
  });
  await expect(page.getByText("Permission mode applies next turn")).toBeVisible();
  const defaultPermissionsControl = agentComposer.getByRole("button", {
    name: "Permissions: Auto-review",
  });
  await defaultPermissionsControl.click();
  await page
    .getByRole("menu", { name: "Permissions" })
    .getByRole("menuitem", { name: /Full Access/u })
    .click();
  const fullAccessDialog = page.getByRole("alertdialog", {
    name: "Enable Full access?",
  });
  await fullAccessDialog
    .getByRole("button", { name: "Enable Full access" })
    .click();
  await expect.poll(() => submittedCommands.at(-1)).toMatchObject({
    type: "set_mode",
    modeId: "full-access",
  });
  await expect(
    agentComposer.getByRole("button", {
      name: /Usage: 42% context used/u,
    }),
  ).toBeVisible();
  const headerGitStatus = page.getByTestId("agent-workspace-git-status");
  await expect(headerGitStatus).toContainText("feature/runtime-status");
  await expect(headerGitStatus).toContainText("2 files");
  await expect(headerGitStatus).toContainText("+8");
  await expect(headerGitStatus).toContainText("-3");
  await headerGitStatus
    .getByRole("button", { name: "View 2 changed files" })
    .click();
  await expect(workspacePane.getByRole("heading", { name: "Changes" })).toBeVisible();
  await expect(workspacePane.getByRole("tab", { name: "Files" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await workspacePane
    .getByRole("button", { name: "Close workspace files" })
    .click();
  const sidebarGitStatus = page.locator(
    '[data-testid="sidebar-workspace-git-status-workspace"]:visible',
  );
  await expect(sidebarGitStatus).toContainText("feature/runtime-status");
  await expect(sidebarGitStatus).toHaveAttribute(
    "title",
    "feature/runtime-status · 2 changed files · +8 −3",
  );
  const accountUsageButton = page.getByRole("button", {
    name: "Account usage",
  });
  const sessionActionsButton = page.getByRole("button", {
    name: "Session actions",
  });
  const workspaceFilesButton = page.getByRole("button", {
    name: "Open workspace files",
  });
  await expect(accountUsageButton).toBeVisible();
  const [accountUsageBox, sessionActionsBox, workspaceFilesBox] =
    await Promise.all([
      accountUsageButton.boundingBox(),
      sessionActionsButton.boundingBox(),
      workspaceFilesButton.boundingBox(),
    ]);
  expect(accountUsageBox).not.toBeNull();
  expect(sessionActionsBox).not.toBeNull();
  expect(workspaceFilesBox).not.toBeNull();
  expect(accountUsageBox!.x).toBeLessThan(sessionActionsBox!.x);
  expect(sessionActionsBox!.x).toBeLessThan(workspaceFilesBox!.x);
  await accountUsageButton.click();
  const accountUsage = page.getByRole("dialog", { name: "Codex usage" });
  await expect(accountUsage).toBeVisible();
  await expect.poll(() => submittedCommands.at(-1)).toMatchObject({
    type: "show_usage",
  });
  await accountUsage.getByRole("button", { name: "Done" }).click();
  await page.getByRole("button", { name: "Session actions" }).click();
  await expect(
    page.getByRole("menuitem", { name: "Copy workspace path" }),
  ).toBeVisible();
  await expect(
    page.getByRole("menuitem", { name: "Copy branch name" }),
  ).toBeVisible();
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByRole("menuitem", { name: "Copy session ID" }).click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe("native-session");
  await page.getByRole("button", { name: "Session actions" }).click();
  await page.getByRole("menuitem", { name: "Session usage" }).click();
  const sessionUsage = page.getByRole("dialog", { name: "Session usage" });
  await expect(sessionUsage).toContainText("Tool calls");
  await sessionUsage.getByRole("button", { name: "Done" }).click();
  // The open session is pinned from its own menu, without finding its row.
  const pinnedSessions = page.getByRole("region", { name: "Pinned", exact: true });
  await page.getByRole("button", { name: "Session actions" }).click();
  await page.getByRole("menuitem", { name: "Pin session" }).click();
  await expect(pinnedSessions.getByRole("link")).toHaveCount(1);
  await page.getByRole("button", { name: "Session actions" }).click();
  await page.getByRole("menuitem", { name: "Unpin session" }).click();
  await expect(pinnedSessions).toHaveCount(0);
  const newSessionButton = page.getByRole("button", {
    name: "New session in Runtime test",
  });
  await page.mouse.move(0, 0);
  await expect(newSessionButton).toHaveCSS("opacity", "0");
  await page.getByRole("button", { name: "Collapse Runtime test" }).hover();
  await expect(newSessionButton).toHaveCSS("opacity", "1");
  await page.mouse.move(0, 0);
  await newSessionButton.focus();
  await expect(newSessionButton).toHaveCSS("opacity", "1");
  await expect(page.getByText("New session", { exact: true })).toHaveCount(0);

  await page.getByRole("button", { name: "Collapse Runtime test" }).click();
  const workspaceActivity = page.getByRole("status", {
    name: "Working in Runtime test",
  });
  await expect(workspaceActivity).toBeVisible();
  const [activityBox, newSessionBox] = await Promise.all([
    workspaceActivity.boundingBox(),
    newSessionButton.boundingBox(),
  ]);
  expect(activityBox).not.toBeNull();
  expect(newSessionBox).not.toBeNull();
  expect(activityBox!.x + activityBox!.width).toBeLessThanOrEqual(
    newSessionBox!.x,
  );
  await expect(sessionActivity).toHaveCount(0);

  await page.getByRole("button", { name: "Expand Runtime test" }).click();
  await expect(sessionActivity).toBeVisible();

  const genericActivity = page.getByTestId("agent-run-activity");
  await expect(genericActivity).toHaveCount(0);
  const completedWork = page.getByRole("button", { name: "Worked for 4m 6s", exact: true });
  await expect(completedWork).toHaveAttribute("aria-expanded", "false");
  await completedWork.click();
  await expect(
    page.locator('[data-activity-sequence="single"]'),
  ).toHaveCount(1);
  await expect(
    page.locator('[data-activity-sequence="first"]'),
  ).toHaveCount(1);
  // Each subagent launch is its own activity row: the Codex collab call and
  // the Claude Code task sit between the first and last tool groups.
  await expect(
    page.locator('[data-activity-sequence="middle"]'),
  ).toHaveCount(2);
  await expect(
    page.locator('[data-activity-sequence="last"]'),
  ).toHaveCount(1);
  await expect(
    page.getByText("I'm auditing the release state before merging anything."),
  ).toBeVisible();
  const completedTurn = page.getByTestId("agent-turn-footer");
  await expect(completedTurn).not.toContainText("Worked for 4m 6s");
  await expect(
    completedTurn.getByRole("button", { name: "Copy response" }),
  ).toBeVisible();
  const turnActions = completedTurn.locator('[data-slot="message-actions"]');
  await page.mouse.move(0, 0);
  await expect(turnActions).toHaveCSS("opacity", "1");
  await page.getByRole("paragraph").filter({ hasText: "I will inspect the runtime." }).hover();
  await expect(turnActions).toHaveCSS("opacity", "1");
  await completedTurn.hover();
  await expect(turnActions).toHaveCSS("opacity", "1");
  await expectHorizontalMessageActions(turnActions);
  const thinking = page.getByRole("button", { name: "Thoughts" });
  await thinking.click();
  await expect(
    page.getByText("I should inspect the runtime before responding."),
  ).toBeVisible();
  await expect(
    page
      .getByRole("paragraph")
      .filter({ hasText: "I will inspect the runtime." }),
  ).toBeVisible();
  await expect(page.getByTestId("agent-plan-card")).toContainText(
    "Finish parity",
  );
  const taskProgress = page.getByTestId("agent-task-progress-card");
  await expect(taskProgress).toContainText("1/2");
  await expect(
    taskProgress.getByRole("button", { name: "Implement plan" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Goal, active" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Goal, active" }).click();
  await expect(page.getByTestId("agent-goal-panel")).toContainText(
    "Finish Codex parity across the connector, runtime, and web interface without losing live goal updates",
  );
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("button", { name: "1 of 2 tasks complete" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "1 of 2 tasks complete" })
    .click();
  await expect(page.getByTestId("agent-task-panel")).toContainText(
    "Finish parity",
  );
  await expect(
    page.getByTestId("agent-task-panel").getByLabel("In progress"),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  const toolSummaries = page.locator('[data-agent-tool-summary="true"]');
  await expect(toolSummaries).toHaveCount(2);
  const completedCommandSummary = page.getByRole("button", {
    name: "Ran 1 command, completed",
  });
  await expect(completedCommandSummary).toBeVisible();
  // The running turn's last group names the step it is on, not a count.
  const liveActivity = page.locator('[data-agent-live-step="true"]');
  await expect(liveActivity).toContainText("Searching");
  await expect(liveActivity).toContainText("runtimeStatus");
  const completedCommand = page.getByRole("button", {
    name: "Terminal: printf done, completed",
  });
  const completedEdit = page.getByRole("button", {
    name: "Edit: apps/web/runtime.ts, completed",
  });
  await expect(completedCommand).not.toBeVisible();
  await expect(completedEdit).not.toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("runtime-activity-collapsed-desktop.png"),
    fullPage: true,
  });
  await completedCommandSummary.click();
  await expect(completedCommand).toBeVisible();
  await completedCommand.click();
  await expect(page.getByText("$ printf done", { exact: true })).toBeVisible();
  await expect(page.getByText("done", { exact: true })).toBeVisible();
  await expect(page.getByText("› y", { exact: true })).toBeVisible();
  await liveActivity.click();
  await expect(completedEdit).toBeVisible();
  await completedEdit.click();
  await expect(page.getByText("Changes", { exact: true }).first()).toBeVisible();
  await expect(
    page.getByText("+export const state = 'ready';", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Output", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Done!", { exact: true })).toHaveCount(0);
  await expect(
    page.getByText("Running command", { exact: true }),
  ).not.toBeVisible();
  const subagentActivity = page
    .getByTestId("agent-subagent-activity")
    .filter({ hasText: "Started subagent" });
  await expect(subagentActivity).toContainText("Started subagent");
  await subagentActivity.getByRole("button").click();
  await expect(subagentActivity).toContainText("Checked the runtime suite.");
  const taskActivity = page
    .getByTestId("agent-subagent-activity")
    .filter({ hasText: "Ran subagent" });
  await expect(taskActivity).toContainText("Explore · Survey the runtime tests");
  await taskActivity.getByRole("button").click();
  await expect(taskActivity).toContainText("The suite covers the runtime.");
  await expect(
    page.getByText("Turn changes", { exact: true }),
  ).toHaveCount(0);

  const composer = agentComposer.getByRole("combobox");
  await expect(composer).toHaveAttribute(
    "placeholder",
    "Message Codex or type / for commands",
  );
  await expect(
    page.getByLabel("Active turn message actions"),
  ).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Attach images" })).toBeVisible();
  await composer.fill("/usage");
  await composer.press("Enter");
  await expect(page.getByRole("dialog", { name: "Codex usage" })).toBeVisible();
  await expect.poll(() => submittedCommands.at(-1)).toMatchObject({
    type: "show_usage",
  });
  await page.getByRole("button", { name: "Done" }).click();
  await expect(composer).toBeEnabled();
  // Dropping onto the session attaches images the way the picker and paste do.
  const dragFile = (kind: "dragenter" | "drop", name: string, type: string) =>
    composer.evaluate(
      (element, file) => {
        const transfer = new DataTransfer();
        transfer.items.add(new File(["drop"], file.name, { type: file.type }));
        element.dispatchEvent(
          new DragEvent(file.kind, {
            bubbles: true,
            cancelable: true,
            dataTransfer: transfer,
          }),
        );
      },
      { kind, name, type },
    );
  await dragFile("dragenter", "dropped.png", "image/png");
  await expect(page.getByText("Drop images to attach")).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("runtime-image-drop-overlay.png"),
    fullPage: true,
  });
  await dragFile("drop", "dropped.png", "image/png");
  await expect(page.getByText("Drop images to attach")).toHaveCount(0);
  const droppedChip = page.getByRole("button", { name: /^Remove .+\.png$/ });
  await expect(droppedChip).toBeVisible();
  await droppedChip.click();
  await expect(droppedChip).toHaveCount(0);
  await dragFile("drop", "notes.pdf", "application/pdf");
  // Earlier toasts may still fill the visible stack; the live region announces regardless.
  await expect(
    page.getByRole("alert").filter({ hasText: "Codex accepts images only" }).first(),
  ).toBeAttached();
  await expect(page.getByRole("button", { name: /^Remove / })).toHaveCount(0);

  await composer.evaluate(async (element) => {
    const canvas = document.createElement("canvas");
    canvas.width = 96;
    canvas.height = 72;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas is unavailable.");
    context.fillStyle = "#2563eb";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = "#f8fafc";
    context.fillRect(18, 18, 60, 36);
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (value) =>
          value ? resolve(value) : reject(new Error("PNG encoding failed.")),
        "image/png",
      );
    });
    const transfer = new DataTransfer();
    transfer.items.add(
      new File([blob], "clipboard.png", { type: "image/png" }),
    );
    element.dispatchEvent(
      new ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
        clipboardData: transfer,
      }),
    );
  });
  await expect(page.getByAltText("clipboard.png")).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("runtime-image-paste-desktop.png"),
    fullPage: true,
  });
  await composer.fill("Run the tests");
  await page.getByRole("button", { name: "Queue message for Codex" }).click();
  await expect(composer).toHaveValue("Run the tests");
  await expect(composer).toBeDisabled();
  await expect(composer).toHaveValue("");
  await expect(page.getByText("Run the tests", { exact: true })).toBeVisible();
  await expect.poll(() => submittedCommands.at(-1)).toMatchObject({
    type: "queue",
    message: "Run the tests",
    images: [
      {
        uploadId: IMAGE_UPLOAD_ID,
        filename: "clipboard.png",
        mediaType: "image/png",
      },
    ],
  });
  await page.screenshot({
    path: testInfo.outputPath("runtime-queued-message-desktop.png"),
    fullPage: true,
  });
  await page.getByRole("button", { name: "Edit queued message" }).click();
  await expect(composer).toHaveValue("Run the tests");
  await expect(composer).toBeEnabled();
  await expect(
    page.getByRole("button", { name: "Edit queued message" }),
  ).toHaveCount(0);
  await expect(page.getByAltText("clipboard.png")).toBeVisible();
  await page
    .getByRole("button", { name: "Remove clipboard.png" })
    .click();
  await composer.fill("");

  await composer.fill("Focus on the failing test");
  await composer.press("Enter");
  await expect(composer).toHaveValue("Focus on the failing test");
  await expect(composer).toBeDisabled();
  await expect(composer).toHaveValue("");
  await expect(
    page.getByText("Focus on the failing test", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Steer with queued message" })
    .click();
  await expect.poll(() => submittedCommands.at(-1)).toMatchObject({
    type: "steer_queued_message",
  });
  await expect(
    page.getByText("Focus on the failing test", { exact: true }),
  ).toHaveCount(0);

  await expect(composer).toHaveAttribute(
    "placeholder",
    "Message Codex or type / for commands",
  );
  await composer.fill("Delete this follow-up");
  await composer.press("Enter");
  await expect(
    page.getByText("Delete this follow-up", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Delete queued message" }).click();
  await expect(
    page.getByText("Delete this follow-up", { exact: true }),
  ).toHaveCount(0);

  await expect(
    page.getByRole("button", { name: "Interrupt Codex and send message" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Steer Codex" }),
  ).toHaveCount(0);

  await composer.fill("Queue with the alternate shortcut");
  await composer.press("Control+Enter");
  await expect.poll(() => submittedCommands.at(-1)).toMatchObject({
    type: "queue",
    message: "Queue with the alternate shortcut",
  });
  await page.getByRole("button", { name: "Delete queued message" }).click();
  await expect(composer).toBeEnabled();

  await composer.fill("Submit this only once");
  const commandCountBeforeDoubleSubmit = submittedCommands.length;
  await composer.evaluate((element) => {
    for (let index = 0; index < 2; index += 1) {
      element.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Enter",
          bubbles: true,
          cancelable: true,
        }),
      );
    }
  });
  await expect.poll(() => submittedCommands.length).toBe(
    commandCountBeforeDoubleSubmit + 1,
  );
  await expect.poll(() => submittedCommands.at(-1)).toMatchObject({
    type: "queue",
    message: "Submit this only once",
  });
  await expect(composer).toBeEnabled();
  expect(submittedCommands).toHaveLength(commandCountBeforeDoubleSubmit + 1);

  await page.getByRole("button", { name: "Stop Codex" }).click();
  await expect(genericActivity).toContainText("Stopping");
  await expect(
    page.getByRole("button", { name: "Stopping Codex" }),
  ).toBeVisible();
  await expect(genericActivity).toHaveCount(0, { timeout: 2_000 });
  await expect(page.getByRole("button", { name: "Stop Codex" })).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("runtime-activity-desktop.png"),
    fullPage: true,
  });

  // A manual compaction keeps its request open until the provider finishes.
  // The composer still accepts input meanwhile and queues it behind the
  // compaction instead of ignoring it.
  const emitCompaction = (sequence: number, type: string, reason: string) =>
    page.evaluate(
      ({ sequence, type, reason }) => {
        const controls = (
          window as unknown as {
            __agentRuntimeControls: {
              emit: (envelope: unknown) => void;
            };
          }
        ).__agentRuntimeControls;
        controls.emit({
          epoch: "runtime-test",
          sequence,
          type: "runtime_event",
          data: { type, reason },
        });
      },
      { sequence, type, reason },
    );
  await composer.fill("/compact");
  await composer.press("Enter");
  await expect.poll(() => submittedCommands.at(-1)).toMatchObject({
    type: "compact",
  });
  await emitCompaction(2, "compaction_start", "manual");
  await expect(genericActivity).toContainText("Compacting");
  await composer.fill("Continue after compaction");
  await composer.press("Enter");
  await expect.poll(() => submittedCommands.at(-1)).toMatchObject({
    type: "queue",
    message: "Continue after compaction",
  });
  await expect(composer).toHaveValue("");
  await expect(genericActivity).toContainText("Compacting");
  await expect.poll(() => releaseCompact).not.toBeNull();
  releaseCompact!();
  await emitCompaction(3, "compaction_end", "manual");
  await expect(genericActivity).toHaveCount(0, { timeout: 2_000 });

  await emitCompaction(4, "compaction_start", "auto");
  await expect(genericActivity).toContainText("Compacting");

  await page.evaluate(async () => {
    const controls = (
      window as unknown as {
        __agentRuntimeControls: {
          emit: (envelope: unknown) => void;
          disconnect: () => Promise<void>;
        };
      }
    ).__agentRuntimeControls;
    controls.emit({
      epoch: "runtime-test",
      sequence: 5,
      type: "runtime_event",
      data: { type: "compaction_end", reason: "auto" },
    });
    await controls.disconnect();
  });
  await expect(genericActivity).toContainText("Reconnecting");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(genericActivity).toBeVisible();
  await expect(headerGitStatus).not.toBeVisible();
  await expect(
    agentComposer.getByTestId("agent-model-effort-trigger"),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <=
        document.documentElement.clientWidth,
    ),
  ).toBe(true);
  await agentHeader.getByRole("button", { name: "Open workspace files" }).click();
  await expect(workspacePane).toBeVisible();
  await expect(workspacePane.getByRole("tab", { name: "Files" })).toBeVisible();
  await expect(workspaceResizeHandle).not.toBeVisible();
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <=
        document.documentElement.clientWidth,
    ),
  ).toBe(true);
  await workspacePane
    .getByRole("button", { name: "Close workspace files" })
    .click();
  await page.screenshot({
    path: testInfo.outputPath("runtime-activity-mobile-main.png"),
    fullPage: true,
  });
  await page.getByRole("button", { name: "Open sidebar" }).click();
  await expect(sessionActivity).toBeVisible();
  await expect(sidebarGitStatus).toBeVisible();
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <=
        document.documentElement.clientWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: testInfo.outputPath("runtime-activity-mobile.png"),
    fullPage: true,
  });
  await page.getByRole("button", { name: "Collapse sidebar" }).click();

  await page.evaluate(async () => {
    const controls = (
      window as unknown as {
        __agentRuntimeControls: {
          reconnect: () => Promise<void>;
        };
      }
    ).__agentRuntimeControls;
    await controls.reconnect();
  });
  await page.waitForFunction(
    () =>
      (
        window as unknown as {
          __agentRuntimeControls: { connected: () => boolean };
        }
      ).__agentRuntimeControls.connected(),
  );
  await page.evaluate(() => {
    const controls = (
      window as unknown as {
        __agentRuntimeControls: {
          emit: (envelope: unknown) => void;
        };
      }
    ).__agentRuntimeControls;
    controls.emit({
      epoch: "runtime-test",
      sequence: 6,
      type: "runtime_event",
      data: { type: "overtchat_status", status: "idle", startedAt: null },
    });
  });
  await expect(genericActivity).not.toBeVisible();

  snapshot.status = "idle";
  snapshot.activeTurn = null;
  snapshot.state.isStreaming = false;
  const sessionUrl = page.url();
  const rewindButton = page.getByRole("button", { name: "Rewind to this message" });
  const rewindAction = rewindButton.locator("..");
  await composer.hover();
  await expect(rewindAction).toHaveCSS("opacity", "0");
  await page.getByText("Inspect the runtime", { exact: true }).hover();
  await expect(rewindAction).toHaveCSS("opacity", "1");
  await composer.hover();
  await rewindButton.focus();
  await expect(rewindAction).toHaveCSS("opacity", "1");
  await rewindButton.click();
  await page.mouse.move(0, 0);
  await expect(rewindAction).toHaveCSS("opacity", "1");
  await page
    .getByRole("menuitem", { name: "Rewind conversation", exact: true })
    .click();
  await expect
    .poll(() => submittedCommands.at(-1))
    .toMatchObject({
      type: "rewind",
      mode: "conversation",
      messageId: "turn-1:user:0",
    });
  await expect(composer).toHaveValue("Inspect the runtime");
  await expect(page).toHaveURL(sessionUrl);
  await expect(composer).toBeFocused();
  await composer.fill("");
  const modelEffortControl = agentComposer.getByRole("button", {
    name: "Model and effort: GPT-5.6, High",
  });
  await expect(modelEffortControl).toBeEnabled();
  await expect(
    modelEffortControl.getByTestId("agent-effort-label"),
  ).toHaveText("· High");
  await modelEffortControl.click();
  await expect(
    page.getByRole("button", { name: "Scroll to bottom" }),
  ).toHaveCount(0);
  const modelEffortMenu = page.getByRole("menu", {
    name: "Model and effort",
  });
  await expect(
    modelEffortMenu.getByRole("menuitem", { name: /Model.*GPT-5\.6/u }),
  ).toBeVisible();
  await modelEffortMenu
    .getByRole("menuitem", { name: /Effort.*High/u })
    .click();
  await expect(
    modelEffortMenu.getByRole("menuitem", {
      name: "Back to model and effort",
    }),
  ).toBeVisible();
  await expect(
    modelEffortMenu.getByRole("menuitem", { name: "Low" }),
  ).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("runtime-model-effort-mobile.png"),
    fullPage: true,
  });
  await modelEffortMenu.getByRole("menuitem", { name: "Low" }).click();
  await expect.poll(() => submittedCommands.at(-1)).toMatchObject({
    type: "set_thinking_level",
    level: "low",
  });

  await composer.fill("/plan");
  await expect(
    page
      .getByRole("listbox", { name: "Codex commands" })
      .getByRole("option", { name: /\/plan/u }),
  ).toBeVisible();
  await page.keyboard.press("Enter");
  await expect.poll(() => submittedCommands.at(-1)).toMatchObject({
    type: "set_collaboration_mode",
    mode: "plan",
  });
  await page.evaluate((model) => {
    const controls = (
      window as unknown as {
        __agentRuntimeControls: {
          emit: (envelope: unknown) => void;
        };
      }
    ).__agentRuntimeControls;
    controls.emit({
      epoch: "runtime-test",
      sequence: 7,
      type: "runtime_event",
      data: {
        type: "config_update",
        model,
        thinkingLevel: "low",
        collaborationMode: "plan",
        collaborationModes: ["default", "plan"],
        fastModeEnabled: false,
        fastModeAvailable: true,
        modeId: "auto",
        modes: [
          {
            id: "auto",
            label: "Default Permissions",
            description: "Use Codex's default approval flow.",
          },
          {
            id: "auto-review",
            label: "Auto-review",
            description: "Route eligible approvals through Codex's auto-reviewer.",
          },
          {
            id: "full-access",
            label: "Full Access",
            description: "Run without additional prompts.",
            dangerous: true,
          },
        ],
      },
    });
  }, imageModel);
  const lowModelEffortControl = agentComposer.getByRole("button", {
    name: "Model and effort: GPT-5.6, Low",
  });
  await expect(
    lowModelEffortControl.getByTestId("agent-effort-label"),
  ).toHaveText("· Low");
  const planModeControl = agentComposer.getByRole("button", {
    name: "Plan mode",
  });
  await expect(planModeControl).toBeVisible();
  await planModeControl.click();
  await page
    .getByRole("menu", { name: "Plan mode" })
    .getByRole("menuitem", { name: "Exit plan mode" })
    .click();
  await expect.poll(() => submittedCommands.at(-1)).toMatchObject({
    type: "set_collaboration_mode",
    mode: "default",
  });
  await expect(planModeControl).toHaveCount(0);

  await page.setViewportSize({ width: 1280, height: 720 });
  await lowModelEffortControl.click();
  await page
    .getByRole("menu", { name: "Model and effort" })
    .getByRole("menuitem", { name: /Model.*GPT-5\.6/u })
    .click();
  await expect(
    page
      .getByRole("menu", { name: "Model and effort" })
      .getByRole("menuitem", { name: "Back to model and effort" }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("menu", { name: "Model and effort" })
      .getByRole("menuitem", { name: /GPT-5.6 Mini/u }),
  ).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("runtime-model-effort-desktop.png"),
    fullPage: true,
  });
  await modelEffortMenu.getByRole("menuitem", { name: "Search models", exact: true }).click();
  const modelSearch = page.getByRole("textbox", { name: "Search models" });
  await modelSearch.fill("no-such-agent-model");
  await expect(page.getByText("No matching models.", { exact: true })).toBeVisible();
  await modelSearch.fill(" mini ");
  await expect(modelEffortMenu.getByRole("menuitem", { name: /GPT-5.6 Mini/u })).toBeVisible();
  await page
    .getByRole("menu", { name: "Model and effort" })
    .getByRole("menuitem", { name: /GPT-5.6 Mini/u })
    .click();
  await expect.poll(() => submittedCommands.at(-1)).toMatchObject({
    type: "set_model",
    modelId: "gpt-5.6-mini",
  });
  await expect(
    agentComposer.getByRole("button", { name: "Fast", exact: true }),
  ).toHaveCount(0);
  await composer.fill("/fast");
  await expect(
    page
      .getByRole("listbox", { name: "Codex commands" })
      .getByRole("option", { name: /Enable Fast mode/u }),
  ).toBeVisible();
  await page.keyboard.press("Enter");
  await expect.poll(() => submittedCommands.at(-1)).toMatchObject({
    type: "set_fast_mode",
    enabled: true,
  });
  const fastModeControl = agentComposer.getByRole("button", {
    name: "Fast",
    exact: true,
  });
  await expect(fastModeControl).toBeVisible();
  await fastModeControl.click();
  await expect.poll(() => submittedCommands.at(-1)).toMatchObject({
    type: "set_fast_mode",
    enabled: false,
  });
  await expect(fastModeControl).toHaveCount(0);
  await page.getByRole("button", { name: "Goal, active" }).click();
  await page.getByRole("button", { name: "Pause goal" }).click();
  await expect(page.getByRole("button", { name: "Resume goal" })).toBeVisible();
  await page.getByRole("button", { name: "Resume goal" }).click();
  await expect(page.getByRole("button", { name: "Pause goal" })).toBeVisible();
  await page.getByRole("button", { name: "Clear goal" }).click();
  await expect(page.getByRole("button", { name: /^Goal,/u })).toHaveCount(0);
  await page.getByRole("button", { name: "Implement plan" }).click();
  await expect.poll(() => submittedCommands.at(-1)).toMatchObject({
    type: "implement_plan",
    plan: expect.stringContaining("Finish parity"),
  });
  await page.screenshot({
    path: testInfo.outputPath("runtime-codex-parity-desktop.png"),
    fullPage: true,
  });
  snapshot.pendingInteraction = {
    type: "interaction_request",
    id: "mcp-form",
    method: "form",
    title: "GitHub needs your input",
    message: "Configure the GitHub tool",
    fields: [
      {
        id: "token",
        type: "text",
        label: "Token",
        description: "Personal access token",
        required: true,
        secret: true,
        options: [],
      },
      {
        id: "environment",
        type: "select",
        label: "Environment",
        required: true,
        secret: false,
        options: [
          { value: "production", label: "Production" },
          { value: "staging", label: "Staging" },
        ],
      },
      {
        id: "scopes",
        type: "multiselect",
        label: "Scopes",
        required: false,
        secret: false,
        options: [
          { value: "repo", label: "Repo" },
          { value: "issues", label: "Issues" },
        ],
      },
      {
        id: "private",
        type: "boolean",
        label: "Private repository",
        required: false,
        secret: false,
        options: [],
        defaultValue: false,
      },
    ],
  };
  await page.reload();
  const questionCard = page.getByTestId("agent-question-card");
  await expect(questionCard).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    questionCard.getByLabel("Personal access token", { exact: true }),
  ).toHaveAttribute("type", "password");
  await questionCard
    .getByLabel("Personal access token", { exact: true })
    .fill("secret");
  await questionCard.getByRole("button", { name: "Next", exact: true }).click();
  await questionCard
    .getByRole("radio", { name: "Production", exact: true })
    .focus();
  await page.keyboard.press("ArrowDown");
  await expect(
    questionCard.getByRole("radio", { name: "Staging", exact: true }),
  ).toBeChecked();
  await expect(
    questionCard.getByRole("radio", { name: "Staging", exact: true }),
  ).toBeFocused();
  await questionCard.getByRole("button", { name: "Next", exact: true }).click();
  await questionCard
    .getByRole("checkbox", { name: "Repo", exact: true })
    .click();
  await questionCard.getByRole("button", { name: "Next", exact: true }).click();
  await questionCard.getByRole("radio", { name: "Yes", exact: true }).click();
  await questionCard
    .getByRole("tab", { name: "Question 2 of 4: Environment" })
    .click();
  await expect(
    questionCard.getByRole("radio", { name: "Staging", exact: true }),
  ).toBeChecked();
  await questionCard
    .getByRole("tab", { name: "Question 4 of 4: Private repository" })
    .click();
  await page.screenshot({
    path: testInfo.outputPath("inline-agent-question-desktop.png"),
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await questionCard.scrollIntoViewIfNeeded();
  await page.screenshot({
    path: testInfo.outputPath("inline-agent-question-mobile.png"),
  });
  await page.setViewportSize({ width: 1280, height: 720 });
  await questionCard
    .getByRole("button", { name: "Submit", exact: true })
    .click();
  await expect
    .poll(() => interactionResponse)
    .toMatchObject({
      type: "interaction_response",
      id: "mcp-form",
      values: {
        token: "secret",
        environment: "staging",
        scopes: ["repo"],
        private: true,
      },
    });

  interactionResponse = null;
  snapshot.pendingInteraction = {
    type: "interaction_request",
    id: "codex:approval",
    method: "select",
    title: "Run dependency checks?",
    approvalKind: "tool",
    approveValue: "Allow once",
    alwaysValue: "Allow for session",
    alwaysLabel: "Allow for session",
    denyValue: "Deny",
    message: "Check the workspace dependencies.",
    toolDetail: { type: "shell", command: "npm test" },
  };
  await page.reload();
  const approvalCard = page.getByRole("region", {
    name: "Run dependency checks?",
  });
  await expect(approvalCard).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(questionCard).toHaveCount(0);
  await expect(
    approvalCard.getByText("npm test", { exact: true }),
  ).toBeVisible();
  await approvalCard
    .getByRole("button", { name: "Allow for session", exact: true })
    .click();
  await expect
    .poll(() => interactionResponse)
    .toMatchObject({
      type: "interaction_response",
      id: "codex:approval",
      value: "Allow for session",
    });

  interactionResponse = null;
  snapshot.pendingInteraction = {
    type: "interaction_request",
    id: "custom-question",
    method: "form",
    fields: [
      {
        id: "framework",
        label: "Framework",
        description: "Which framework?",
        type: "select",
        required: true,
        allowOther: true,
        options: [
          {
            value: "React",
            label: "React",
            description: "Use the current framework",
          },
          { value: "Vue", label: "Vue" },
        ],
      },
    ],
  };
  await page.reload();
  const customInput = questionCard.getByRole("textbox", {
    name: "Which framework?",
  });
  await customInput.pressSequentially("React Native");
  await expect(customInput).toHaveValue("React Native");
  await expect(
    questionCard.getByRole("radio", { name: "React", exact: true }),
  ).not.toBeChecked();
  await questionCard.getByRole("radio", { name: "Vue", exact: true }).click();
  await expect(customInput).toHaveValue("");
  await customInput.pressSequentially("React Native");
  await questionCard
    .getByRole("button", { name: "Submit", exact: true })
    .click();
  await expect
    .poll(() => interactionResponse)
    .toMatchObject({
      type: "interaction_response",
      id: "custom-question",
      values: { framework: "React Native" },
    });

  interactionResponse = null;
  snapshot.pendingInteraction = {
    type: "interaction_request",
    id: "mcp-url",
    method: "external",
    title: "Continue with GitHub?",
    message: "Authorize the GitHub tool",
    url: "https://github.com/login/oauth/authorize",
  };
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Open authorization page" }),
  ).toHaveAttribute("href", "https://github.com/login/oauth/authorize");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect.poll(() => interactionResponse).toMatchObject({
    type: "interaction_response",
    id: "mcp-url",
    confirmed: true,
  });

  await page.evaluate((initialSnapshot) => {
    const controls = (
      window as unknown as {
        __agentRuntimeControls: {
          emit: (envelope: unknown) => void;
        };
      }
    ).__agentRuntimeControls;
    controls.emit({
      epoch: "runtime-test",
      sequence: 8,
      type: "snapshot",
      data: {
        ...initialSnapshot,
        status: "idle",
        activeTurn: null,
        state: {
          ...initialSnapshot.state,
          isStreaming: false,
        },
        readOnly: {
          reason:
            "Another Codex process currently owns this session. You can view it here and retry when it becomes available.",
          retryable: true,
        },
      },
    });
  }, snapshot);
  await expect(
    page.getByRole("region", { name: "Read-only Codex session" }),
  ).toBeVisible();
  await expect(
    page.getByPlaceholder("Message Codex or type / for commands"),
  ).toBeDisabled();
  await page.getByLabel("Session actions").click();
  await expect(
    page.getByRole("menuitem", { name: "Copy workspace path" }),
  ).toBeVisible();
  await expect(
    page.getByRole("menuitem", { name: "Rename session" }),
  ).toHaveAttribute("aria-disabled", "true");
  await expect(
    page.getByRole("menuitem", { name: "Compact context" }),
  ).toHaveAttribute("aria-disabled", "true");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Retry" }).click();
  await expect.poll(() => retryRequested).toBe(true);
});

test("fades each new block of a streaming reply in and draws no cursor", async ({ page }) => {
  await page.goto(await setupUrl());
  await page.locator("#name").fill("Fade Tester");
  await page.locator("#email").fill("fade@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/");
  seedAgentSession();
  const snapshot = runtimeSnapshot(Date.now());
  const reply = (text: string) => [
    { role: "user", id: "user", content: "Explain", timestamp: 100000 },
    { role: "assistant", id: "answer", timestamp: 101000, content: [{ type: "text", text }] },
  ];
  snapshot.messages = reply("First paragraph.\n\n- one\n- two");
  await page.route(new RegExp(`/api/agent-sessions/${SESSION_ID}(?:\\?.*)?$`), (route) => route.fulfill({ json: { snapshot } }));
  await page.addInitScript(() => {
    const sources: EventTarget[] = [];
    let sequence = 0;
    class FakeEventSource extends EventTarget {
      onopen: ((event: Event) => void) | null = null;
      constructor(url: string) {
        super();
        if (url.includes("/api/agent-sessions/")) sources.push(this);
        setTimeout(() => this.onopen?.(new Event("open")), 0);
      }
      close() { const i = sources.indexOf(this); if (i >= 0) sources.splice(i, 1); }
    }
    Object.assign(window, {
      EventSource: FakeEventSource,
      __fadeEmit: (snapshot: unknown) => {
        sequence += 1;
        for (const source of sources) {
          source.dispatchEvent(new MessageEvent("runtime", {
            data: JSON.stringify({ epoch: "fade", sequence, type: "snapshot", data: snapshot }),
          }));
        }
      },
    });
  });
  await page.goto(`/agents/${SESSION_ID}`);
  await expect(page.getByText("First paragraph.", { exact: true })).toBeVisible();
  // The reply ends in a list, where a cursor used to drop onto a line of its own.
  const cursor = await page.evaluate(() => {
    const root = [...document.querySelectorAll("p")].find((node) => node.textContent === "First paragraph.")!.parentElement!;
    return [...root.querySelectorAll("*")].map((node) => getComputedStyle(node, "::after").content);
  });
  expect(cursor.every((content) => content === "none" || content === "normal")).toBe(true);

  // A block that arrives while the reply streams starts transparent and settles.
  snapshot.messages = reply("First paragraph.\n\n- one\n- two\n\nSecond paragraph.");
  const opacities = await page.evaluate(async (next) => {
    const first = [...document.querySelectorAll("p")].find((node) => node.textContent === "First paragraph.")!;
    const root = first.parentElement!;
    (window as unknown as { __fadeEmit: (value: unknown) => void }).__fadeEmit(next);
    const seen: number[] = [];
    const end = performance.now() + 900;
    while (performance.now() < end) {
      await new Promise(requestAnimationFrame);
      const block = [...root.children].find((node) => node.textContent === "Second paragraph.");
      if (block) seen.push(Number(getComputedStyle(block).opacity));
    }
    return { seen, first: Number(getComputedStyle(first).opacity) };
  }, snapshot);
  expect(opacities.seen[0]).toBeLessThan(0.5);
  expect(opacities.seen.at(-1)).toBe(1);
  expect(opacities.first).toBe(1);

  // A finished reply is not animated at all.
  snapshot.status = "idle";
  snapshot.activeTurn = null;
  snapshot.state.isStreaming = false;
  await page.evaluate((value) => (window as unknown as { __fadeEmit: (value: unknown) => void }).__fadeEmit(value), snapshot);
  await expect(page.getByRole("button", { name: "Copy response", exact: true })).toHaveCount(1);
  await expect(page.locator(".motion-stream-blocks")).toHaveCount(0);
});

test("folds long completed work smoothly, anchors disclosures, and respects reduced motion", async ({ page }, testInfo) => {
  await page.goto(await setupUrl());
  await page.locator("#name").fill("Motion Tester");
  await page.locator("#email").fill("motion@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/");
  seedAgentSession();
  const snapshot = runtimeSnapshot(Date.now());
  snapshot.messages = [
    { role: "user", id: "user", content: "Check this", timestamp: 100000 },
    { role: "assistant", id: "progress", timestamp: 103000, content: [{ type: "text", text: Array.from({ length: 25 }, (_, i) => `Progress line ${i}`).join("\n\n") }] },
    { role: "assistant", id: "answer", timestamp: 165000, content: [{ type: "text", text: Array.from({ length: 20 }, (_, i) => `Answer line ${i}`).join("\n\n") }] },
  ];
  await page.route(new RegExp(`/api/agent-sessions/${SESSION_ID}(?:\\?.*)?$`), (route) => route.fulfill({ json: { snapshot } }));
  await page.addInitScript(() => {
    const sources: EventTarget[] = [];
    class FakeEventSource extends EventTarget {
      onopen: ((event: Event) => void) | null = null;
      constructor(url: string) {
        super();
        if (url.includes("/api/agent-sessions/")) sources.push(this);
        setTimeout(() => this.onopen?.(new Event("open")), 0);
      }
      close() { const i = sources.indexOf(this); if (i >= 0) sources.splice(i, 1); }
    }
    Object.assign(window, {
      EventSource: FakeEventSource,
      __motionEmit: (snapshot: unknown) => sources.forEach((source) => source.dispatchEvent(new MessageEvent("runtime", {
        data: JSON.stringify({ epoch: "motion", sequence: 1, type: "snapshot", data: snapshot }),
      }))),
    });
  });
  await page.goto(`/agents/${SESSION_ID}`);
  await expect(page.getByText("Progress line 0", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Read aloud", exact: true })).toHaveCount(0);
  snapshot.status = "idle";
  snapshot.activeTurn = null;
  snapshot.state.isStreaming = false;
  const heights = await page.evaluate(async (completed) => {
    const paragraph = [...document.querySelectorAll("p")].find((node) => node.textContent === "Progress line 0")!;
    const row = paragraph.closest("[data-transcript-row]")!;
    const heights = [row.getBoundingClientRect().height];
    (window as unknown as { __motionEmit: (snapshot: unknown) => void }).__motionEmit(completed);
    const end = performance.now() + 420;
    while (performance.now() < end) {
      await new Promise(requestAnimationFrame);
      heights.push(row.getBoundingClientRect().height);
    }
    return heights;
  }, snapshot);
  expect(heights[0]).toBeGreaterThan(500);
  expect(heights.some((height) => height > 5 && height < heights[0] - 5)).toBe(true);
  expect(heights.at(-1)).toBe(0);
  await expect(page.getByText("Progress line 0", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Read aloud", exact: true })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Copy response", exact: true })).toHaveCount(1);
  const summary = page.getByRole("button", { name: "Worked for 1m 5s", exact: true });
  await summary.scrollIntoViewIfNeeded();
  const before = (await summary.boundingBox())!.y;
  await summary.click();
  await expect(summary).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("button", { name: "Read aloud", exact: true })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Copy response", exact: true })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Fork from this response", exact: true })).toHaveCount(1);
  await expect(summary.locator("svg")).toHaveCSS("rotate", "90deg");
  await expect.poll(async () => Math.abs((await summary.boundingBox())!.y - before)).toBeLessThan(2);
  await expect(page.getByText("Progress line 0", { exact: true })).toBeVisible();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await summary.click();
  await expect(page.getByText("Progress line 0", { exact: true })).toHaveCount(0);
  await expect(summary.locator("svg")).toHaveCSS("transition-duration", "0s");
  await expect(page.getByText("Answer line 0", { exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("completed-work.png") });
});

test("keeps reasoning inside its tool group, opens steps without nested scrolling, and folds long prompts", async ({ page }, testInfo) => {
  await page.goto(await setupUrl());
  await page.locator("#name").fill("Steps Tester");
  await page.locator("#email").fill("steps@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/");
  seedAgentSession();
  const prompt = Array.from({ length: 40 }, (_, i) => `Prompt line ${i}`).join("\n");
  const script = [
    "node - <<'JS'",
    `console.log("${"migrations ".repeat(30)}");`,
    ...Array.from({ length: 6 }, (_, i) => `console.log("line ${i}");`),
    "JS",
  ].join("\n");
  const call = (id: string, name: string, args: Record<string, unknown>, timestamp: number) => ({
    role: "assistant", id: `call-${id}`, timestamp,
    content: [{ type: "toolCall", id, name, arguments: args }],
  });
  const result = (id: string, name: string, text: string, timestamp: number, isError = false) => ({
    role: "toolResult", toolCallId: id, toolName: name, isError, timestamp,
    content: [{ type: "text", text }],
  });
  const thought = (id: string, thinking: string, timestamp: number) => ({
    role: "assistant", id, timestamp, content: [{ type: "thinking", id, thinking }],
  });
  const snapshot = runtimeSnapshot(Date.now());
  snapshot.status = "idle";
  snapshot.activeTurn = null;
  snapshot.state.isStreaming = false;
  snapshot.messages = [
    { role: "user", id: "user", content: prompt, timestamp: 100000 },
    thought("thought-1", "**Reading the runtime first.**\n\nThen I will run the checks.", 101000),
    call("read", "read", { path: "apps/web/runtime.ts" }, 102000),
    result("read", "read", "export const state = 'ready';", 103000),
    call("resource", "read", { path: "proc://bg_22" }, 104000),
    result("resource", "read", "exited", 105000),
    thought("thought-2", "The migration count needs a direct query.", 106000),
    call("query", "bash", { command: script }, 107000),
    result("query", "bash", Array.from({ length: 40 }, (_, i) => `output ${i}`).join("\n"), 108000, true),
    thought("thought-3", "That failed, so I will retry it another way.", 109000),
    call("retry", "bash", { command: "npm test" }, 110000),
    result("retry", "bash", "passed", 111000),
    ...Array.from({ length: 12 }, (_, i) => [
      call(`grep-${i}`, "grep", { pattern: `state ${i}`, path: "apps/web" }, 112000 + i * 2),
      result(`grep-${i}`, "grep", "apps/web/runtime.ts", 112001 + i * 2),
    ]).flat(),
    { role: "assistant", id: "answer", timestamp: 165000, content: [{ type: "text", text: "Everything is in place." }] },
  ];
  await page.route(new RegExp(`/api/agent-sessions/${SESSION_ID}(?:\\?.*)?$`), (route) => route.fulfill({ json: { snapshot } }));
  await page.addInitScript(() => {
    class FakeEventSource extends EventTarget {
      onopen: ((event: Event) => void) | null = null;
      constructor() {
        super();
        setTimeout(() => this.onopen?.(new Event("open")), 0);
      }
      close() {}
    }
    Object.assign(window, { EventSource: FakeEventSource });
  });
  await page.setViewportSize({ width: 1280, height: 1400 });
  await page.goto(`/agents/${SESSION_ID}`);

  // A long prompt is folded, and can be copied without selecting it.
  const bubble = page.getByTestId("agent-user-message");
  await expect(bubble.getByRole("button", { name: "Show more" })).toBeVisible();
  expect((await bubble.boundingBox())!.height).toBeLessThan(320);
  await bubble.getByRole("button", { name: "Show more" }).click();
  await expect(bubble.getByRole("button", { name: "Show less" })).toBeVisible();
  expect((await bubble.boundingBox())!.height).toBeGreaterThan(700);
  await bubble.getByRole("button", { name: "Show less" }).click();
  await bubble.hover();
  await expect(page.getByRole("button", { name: "Copy message" })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("user-message-folded.png") });

  // The turn's reasoning and tool calls are one group, counted by its tools.
  await page.getByRole("button", { name: "Worked for 1m 5s", exact: true }).click();
  await expect(page.locator('[data-testid="agent-activity-group"]')).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Thoughts" })).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Ran 2 commands, read 2 files, and searched 12 times, 1 failed, failed" }),
  ).toHaveAttribute("aria-expanded", "true");
  const thoughts = page.getByTestId("agent-thought-activity");
  await expect(thoughts).toHaveCount(3);
  await expect(thoughts.first()).toContainText("Reading the runtime first.");
  await expect(page.getByText("Then I will run the checks.")).toHaveCount(0);
  await thoughts.first().getByRole("button").click();
  await expect(page.getByText("Then I will run the checks.")).toBeVisible();
  await thoughts.first().getByRole("button").click();

  // Step icons sit on the rail, inside the scroller that would clip them.
  const details = page.getByTestId("agent-activity-details");
  const clipped = await details.evaluate((scroller) => {
    const edge = scroller.getBoundingClientRect().left;
    return [...scroller.querySelectorAll("svg")].filter(
      (icon) => icon.getBoundingClientRect().left < edge,
    ).length;
  });
  expect(clipped).toBe(0);

  // The failed command is open. The step list is long enough to scroll, and
  // its cap has grown by the open detail, which wraps instead of scrolling
  // sideways.
  await expect(page.getByText("output 0", { exact: false }).first()).toBeVisible();
  const sizes = await details.evaluate((scroller) => {
    const command = [...scroller.querySelectorAll("pre")].find((pre) => pre.textContent?.startsWith("$ node"))!;
    const detail = scroller.querySelector<HTMLElement>("[data-agent-step-detail]")!;
    return {
      scrolls: scroller.scrollHeight > scroller.clientHeight,
      cap: parseFloat(getComputedStyle(scroller).maxHeight),
      detail: detail.offsetHeight,
      sideways: command.scrollWidth - command.clientWidth,
    };
  });
  expect(sizes.scrolls).toBe(true);
  expect(sizes.detail).toBeGreaterThan(200);
  expect(Math.abs(sizes.cap - (400 + sizes.detail))).toBeLessThanOrEqual(1);
  expect(sizes.sideways).toBeLessThanOrEqual(1);
  await page.screenshot({ path: testInfo.outputPath("activity-steps.png") });

  // A file step opens its file beside the transcript; a resource URL does not.
  await expect(page.getByRole("button", { name: "Open proc://bg_22" })).toHaveCount(0);
  await page.getByRole("button", { name: "Read: apps/web/runtime.ts, completed" }).hover();
  await page.screenshot({ path: testInfo.outputPath("activity-steps-hover.png") });
  await page.getByRole("button", { name: "Open apps/web/runtime.ts" }).click();
  await expect(page.getByTestId("agent-workspace-pane")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("activity-steps-file-open.png") });
});

test("lists what a turn changed under its answer and opens a changed file", async ({ page }, testInfo) => {
  await page.goto(await setupUrl());
  await page.locator("#name").fill("Changes Tester");
  await page.locator("#email").fill("changes@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/");
  seedAgentSession();
  const turnChanges = (head: string, changes: Record<string, unknown>, timestamp: number) => ({
    role: "custom", customType: "overtchat_turn_changes", display: false, timestamp,
    changes: { base: "a".repeat(40), head: head.repeat(40), ...changes },
  });
  const snapshot = runtimeSnapshot(Date.now());
  snapshot.status = "idle";
  snapshot.activeTurn = null;
  snapshot.state.isStreaming = false;
  snapshot.messages = [
    { role: "user", id: "user-1", content: "Add the retry helper", timestamp: 100000 },
    {
      role: "assistant", id: "call-edit", timestamp: 101000,
      content: [{ type: "toolCall", id: "edit", name: "edit", arguments: { path: "apps/web/lib/retry.ts" } }],
    },
    { role: "toolResult", toolCallId: "edit", toolName: "edit", isError: false, timestamp: 102000, content: [{ type: "text", text: "ok" }] },
    { role: "assistant", id: "answer-1", timestamp: 104000, content: [{ type: "text", text: "The retry helper is in place." }] },
    turnChanges("b", {
      files: [
        { path: "README.md", additions: 2, deletions: 0 },
        { path: "apps/web/lib/retry.test.ts", additions: 40, deletions: 0 },
        { path: "apps/web/lib/retry.ts", previousPath: "apps/web/lib/again.ts", additions: 1180, deletions: 12 },
        { path: "apps/web/public/logo.png", additions: 0, deletions: 0 },
      ],
      total: { files: 6, additions: 1300, deletions: 14 },
    }, 104500),
    { role: "user", id: "user-2", content: "Fix the typo", timestamp: 200000 },
    { role: "assistant", id: "answer-2", timestamp: 201000, content: [{ type: "text", text: "Fixed." }] },
    turnChanges("c", {
      files: [{ path: "notes.txt", additions: 1, deletions: 1 }],
      total: { files: 1, additions: 1, deletions: 1 },
    }, 201500),
  ];
  await page.route(new RegExp(`/api/agent-sessions/${SESSION_ID}(?:\\?.*)?$`), (route) => route.fulfill({ json: { snapshot } }));
  await page.addInitScript(() => {
    class FakeEventSource extends EventTarget {
      onopen: ((event: Event) => void) | null = null;
      constructor() {
        super();
        setTimeout(() => this.onopen?.(new Event("open")), 0);
      }
      close() {}
    }
    Object.assign(window, { EventSource: FakeEventSource });
  });
  await page.setViewportSize({ width: 1280, height: 1100 });
  await page.goto(`/agents/${SESSION_ID}`);

  // Each turn lists its own changes: the count, the lines, folders closed.
  const cards = page.getByTestId("agent-turn-changes");
  await expect(cards).toHaveCount(2);
  const card = cards.first();
  await expect(card.getByRole("heading", { name: "6 changed files" })).toBeVisible();
  await expect(card.getByRole("group", { name: "1300 added, 14 removed" }).first()).toHaveText("+1.3k-14");
  await expect(card.getByText("and 2 more files")).toBeVisible();
  const files = card.getByTestId("agent-turn-changes-file");
  await expect(files).toHaveCount(1);
  await expect(files).toContainText("README.md");
  const folder = card.getByRole("button", { name: /^apps\/web/ });
  await expect(folder).toHaveAttribute("aria-expanded", "false");
  await expect(folder.getByRole("group", { name: "1220 added, 12 removed" })).toBeVisible();
  await expect(cards.last().getByRole("heading", { name: "1 changed file" })).toBeVisible();
  await expect(cards.last().getByRole("button", { name: "Expand all folders" })).toHaveCount(0);

  // The turn's actions sit under its changes, which sit under its answer.
  const box = async (locator: ReturnType<typeof page.locator>) => (await locator.boundingBox())!;
  const answer = await box(page.getByText("The retry helper is in place."));
  const changes = await box(card);
  const copy = await box(page.getByRole("button", { name: "Copy response", exact: true }).first());
  expect(changes.y).toBeGreaterThan(answer.y + answer.height - 1);
  expect(copy.y).toBeGreaterThan(changes.y + changes.height - 1);
  await page.screenshot({ path: testInfo.outputPath("turn-changes-closed.png") });

  // One folder opens on its own; the header control opens and closes them all.
  await folder.click();
  await expect(folder).toHaveAttribute("aria-expanded", "true");
  await expect(files).toHaveCount(1);
  await card.getByRole("button", { name: "Expand all folders" }).click();
  await expect(files).toHaveCount(4);
  await expect(card.getByRole("button", { name: "Open apps/web/lib/retry.ts" }))
    .toHaveAttribute("title", "apps/web/lib/retry.ts (renamed from apps/web/lib/again.ts)");
  // A binary file counts no lines, so it shows none.
  await expect(card.getByRole("button", { name: "Open apps/web/public/logo.png" }).getByRole("group")).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("turn-changes-open.png") });
  await card.getByRole("button", { name: "Collapse all folders" }).click();
  await expect(files).toHaveCount(1);

  // A changed file opens beside the transcript.
  await card.getByRole("button", { name: "Expand all folders" }).click();
  await card.getByRole("button", { name: "Open apps/web/lib/retry.ts" }).click();
  const pane = page.getByTestId("agent-workspace-pane");
  await expect(pane).toBeVisible();
  await expect(pane.getByRole("tab", { name: "Open apps/web/lib/retry.ts" })).toBeVisible();
});

type ScrollSnapshot = ReturnType<typeof runtimeSnapshot>;

/** Opens a session whose reply the test can grow like a stream. */
async function openScrollSession(page: Page, snapshot: ScrollSnapshot) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(await setupUrl());
  await page.locator("#name").fill("Scroll Tester");
  await page.locator("#email").fill("scroll@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/");
  seedAgentSession();
  await page.route(new RegExp(`/api/agent-sessions/${SESSION_ID}(?:\\?.*)?$`), (route) => route.fulfill({ json: { snapshot } }));
  await page.addInitScript(() => {
    const sources: EventTarget[] = [];
    let sequence = 0;
    let timer = 0;
    let streamed: unknown = null;
    class FakeEventSource extends EventTarget {
      onopen: ((event: Event) => void) | null = null;
      constructor(url: string) {
        super();
        if (url.includes("/api/agent-sessions/")) sources.push(this);
        setTimeout(() => this.onopen?.(new Event("open")), 0);
      }
      close() { const i = sources.indexOf(this); if (i >= 0) sources.splice(i, 1); }
    }
    const emit = (snapshot: unknown) => {
      sequence += 1;
      for (const source of sources) {
        source.dispatchEvent(new MessageEvent("runtime", {
          data: JSON.stringify({ epoch: "scroll", sequence, type: "snapshot", data: snapshot }),
        }));
      }
    };
    Object.assign(window, {
      EventSource: FakeEventSource,
      __scrollEmit: emit,
      // Grows the last assistant message every 40ms, like a streamed reply.
      __scrollStream: (snapshot: { messages: Array<{ content: Array<{ text: string }> | string }> }) => {
        window.clearInterval(timer);
        streamed = snapshot;
        let line = 0;
        timer = window.setInterval(() => {
          line += 1;
          const part = (snapshot.messages.at(-1)!.content as Array<{ text: string }>)[0]!;
          part.text += `\n\nLine ${line}`;
          emit(snapshot);
        }, 40);
      },
      // Returns the snapshot as it stands, so later states build on what is on screen.
      __scrollStop: () => {
        window.clearInterval(timer);
        return streamed;
      },
    });
  });
  await page.goto(`/agents/${SESSION_ID}`);
  await expect(page.getByText("Line 0", { exact: true })).toBeVisible();
  const viewport = page.getByTestId("agent-message-list").locator("> div").first();
  const gap = () => viewport.evaluate((element) => element.scrollHeight - element.scrollTop - element.clientHeight);
  const toLatest = page.getByRole("button", { name: "Scroll to bottom", exact: true });
  const stream = (value: ScrollSnapshot) =>
    page.evaluate((streaming) => (window as unknown as { __scrollStream: (value: unknown) => void }).__scrollStream(streaming), value);
  const stopStream = () =>
    page.evaluate(() => (window as unknown as { __scrollStop: () => unknown }).__scrollStop()) as Promise<ScrollSnapshot>;
  return { viewport, gap, toLatest, stream, stopStream };
}

test("stops following on upward input, returns for a new prompt, and holds an opened tool group in place", async ({ page }) => {
  const code = ["```ts", ...Array.from({ length: 30 }, (_, i) => `const value${i} = ${i};`), "```"].join("\n");
  const snapshot = runtimeSnapshot(Date.now());
  snapshot.messages = [
    { role: "user", id: "user", content: "Explain the limiter", timestamp: 100000 },
    { role: "assistant", id: "answer", timestamp: 101000, content: [{ type: "text", text: `Here is the code.\n\n${code}\n\nLine 0` }] },
  ];
  const { gap, toLatest, stream, stopStream } = await openScrollSession(page, snapshot);

  // Upward input over a nested scroller (a code block) must release the view while the reply grows.
  await stream(snapshot);
  await expect(page.getByText("Line 12", { exact: true })).toBeVisible();
  await expect.poll(gap).toBeLessThan(40);
  const block = (await page.locator("pre").first().boundingBox())!;
  await page.mouse.move(block.x + 40, Math.max(block.y + 20, 120));
  await page.mouse.wheel(0, -300);
  await expect(toLatest).toBeVisible();
  await page.waitForTimeout(600);
  expect(await gap()).toBeGreaterThan(250);
  await expect(toLatest).toBeVisible();

  // A new prompt returns the view to its reply.
  const next = await stopStream();
  expect(await gap()).toBeGreaterThan(250);
  next.messages = [
    ...next.messages,
    { role: "user", id: "user-2", content: "And the refill?", timestamp: 200000 },
    { role: "assistant", id: "answer-2", timestamp: 201000, content: [{ type: "text", text: "Reply 0" }] },
  ];
  await page.evaluate((streaming) => {
    const api = window as unknown as { __scrollEmit: (value: unknown) => void; __scrollStream: (value: unknown) => void };
    api.__scrollEmit(streaming);
    api.__scrollStream(streaming);
  }, next);
  await expect(page.getByText("Line 8", { exact: true }).last()).toBeVisible();
  await expect.poll(gap).toBeLessThan(40);
  await expect(toLatest).toHaveCount(0);

  // Opening a tool group at the bottom keeps the pressed row where it is.
  const tools = await stopStream();
  tools.messages = [
    ...tools.messages,
    ...Array.from({ length: 8 }, (_, i) => [
      { role: "assistant", id: `call-${i}`, timestamp: 210000 + i * 2, content: [{ type: "toolCall", id: `tool-${i}`, name: "bash", arguments: { command: `echo ${i}` } }] },
      { role: "toolResult", toolCallId: `tool-${i}`, toolName: "bash", isError: false, timestamp: 210001 + i * 2, content: [{ type: "text", text: `${i}` }] },
    ]).flat(),
  ];
  await page.evaluate((value) => (window as unknown as { __scrollEmit: (value: unknown) => void }).__scrollEmit(value), tools);
  const group = page.locator('[data-agent-live-step="true"]');
  await expect(group).toContainText("echo 7");
  await expect.poll(gap).toBeLessThan(40);
  const before = (await group.boundingBox())!.y;
  await group.click();
  await expect(group).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByTestId("agent-tool-activity")).toHaveCount(8);
  await page.waitForTimeout(400);
  expect(Math.abs((await group.boundingBox())!.y - before)).toBeLessThan(2);
});

test("keeps following when upward input has nowhere to go, and hears scroll keys from the page", async ({ page }) => {
  const snapshot = runtimeSnapshot(Date.now());
  snapshot.messages = [
    { role: "user", id: "user", content: "Explain the limiter", timestamp: 100000 },
    { role: "assistant", id: "answer", timestamp: 101000, content: [{ type: "text", text: "Line 0" }] },
  ];
  const { viewport, gap, toLatest, stream } = await openScrollSession(page, snapshot);

  // Nothing overflows yet, so scrolling up moves nothing and must not end the follow.
  expect(await viewport.evaluate((element) => element.scrollHeight - element.clientHeight)).toBeLessThan(2);
  const box = (await viewport.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + 200);
  await page.mouse.wheel(0, -300);
  await page.keyboard.press("PageUp");
  await stream(snapshot);
  await expect(page.getByText("Line 40", { exact: true })).toBeVisible();
  await expect.poll(gap).toBeLessThan(40);
  await expect(toLatest).toHaveCount(0);

  // A press on the reply leaves focus on the page; its scroll keys still release the view.
  await page.getByText("Line 38", { exact: true }).click();
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
  await page.keyboard.press("PageUp");
  await expect(toLatest).toBeVisible();
  await page.waitForTimeout(600);
  expect(await gap()).toBeGreaterThan(250);
});

test("times a running turn in its header, names its live step, and hands the header to the turn summary", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(await setupUrl());
  await page.locator("#name").fill("Header Tester");
  await page.locator("#email").fill("header@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/");
  seedAgentSession();
  const snapshot = runtimeSnapshot(Date.now() - 12_000);
  const prompt = { role: "user", id: "user", content: "Check this", timestamp: 100000 };
  const progress = { role: "assistant", id: "progress", timestamp: 103000, content: [{ type: "text", text: "Looking at the runtime first." }] };
  const call = { role: "assistant", id: "call", timestamp: 104000, content: [{ type: "toolCall", id: "tool", name: "bash", arguments: { command: "npm test" } }] };
  const result = { role: "toolResult", toolCallId: "tool", toolName: "bash", isError: false, timestamp: 105000, content: [{ type: "text", text: "passed" }] };
  const thought = { role: "assistant", id: "thought", timestamp: 103500, content: [{ type: "thinking", id: "thought", thinking: "**Running the suite**\n\nIt should pass." }] };
  const answer = { role: "assistant", id: "answer", timestamp: 165000, content: [{ type: "text", text: "Everything passes." }] };
  snapshot.messages = [prompt];
  await page.route(new RegExp(`/api/agent-sessions/${SESSION_ID}(?:\\?.*)?$`), (route) => route.fulfill({ json: { snapshot } }));
  await page.addInitScript(() => {
    const sources: EventTarget[] = [];
    let sequence = 0;
    class FakeEventSource extends EventTarget {
      onopen: ((event: Event) => void) | null = null;
      constructor(url: string) {
        super();
        if (url.includes("/api/agent-sessions/")) sources.push(this);
        setTimeout(() => this.onopen?.(new Event("open")), 0);
      }
      close() { const i = sources.indexOf(this); if (i >= 0) sources.splice(i, 1); }
    }
    Object.assign(window, {
      EventSource: FakeEventSource,
      __headerEmit: (snapshot: unknown) => {
        sequence += 1;
        for (const source of sources) {
          source.dispatchEvent(new MessageEvent("runtime", {
            data: JSON.stringify({ epoch: "header", sequence, type: "snapshot", data: snapshot }),
          }));
        }
      },
    });
  });
  const emit = (messages: unknown[]) => {
    snapshot.messages = messages;
    return page.evaluate((value) => (window as unknown as { __headerEmit: (value: unknown) => void }).__headerEmit(value), snapshot);
  };
  await page.goto(`/agents/${SESSION_ID}`);
  const header = page.getByTestId("agent-run-header");
  const live = page.getByTestId("agent-run-activity");
  const top = async (locator: Locator) => (await locator.boundingBox())!.y;

  // Before any reply: the timer under the prompt, and one live row after it.
  await expect(header).toHaveText(/^Working for 1[2-9]s$/);
  await expect(live).toHaveText("Thinking");
  const headerTop = await top(header);
  expect(headerTop).toBeGreaterThan(await top(page.getByText("Check this", { exact: true })));

  // Text, then a running tool: the header does not move, and only one thing is live.
  await emit([prompt, progress]);
  await expect(page.getByText("Looking at the runtime first.", { exact: true })).toBeVisible();
  await expect(header).toHaveCount(1);
  expect(Math.abs((await top(header)) - headerTop)).toBeLessThan(2);
  await expect(live).toHaveText("Thinking");
  expect(await top(live)).toBeGreaterThan(await top(page.getByText("Looking at the runtime first.", { exact: true })));
  await emit([prompt, progress, call]);
  const step = page.locator('[data-agent-live-step="true"]');
  const thoughtLine = page.getByTestId("agent-live-thought");
  await expect(step).toContainText("Running");
  await expect(step).toContainText("npm test");
  await expect(thoughtLine).toHaveCount(0);
  await expect(live).toHaveCount(0);
  expect(Math.abs((await top(header)) - headerTop)).toBeLessThan(2);

  // The group's newest thought leads the step, by its heading.
  await emit([prompt, progress, thought, call]);
  await expect(thoughtLine).toHaveText("Running the suite");
  await expect(step).toContainText("npm test");
  await expect(live).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("running-turn.png") });

  // Between steps the finished one stays as the live row, so nothing blinks.
  await emit([prompt, progress, thought, call, result]);
  await expect(step).toContainText("Terminal");
  await expect(step).toContainText("npm test");
  await expect(live).toHaveCount(0);

  // Opened, the group keeps its live line and lists every step under it.
  await step.click();
  await expect(step).toHaveAttribute("aria-expanded", "true");
  await expect(thoughtLine).toHaveCount(0);
  await expect(page.getByTestId("agent-thought-activity")).toBeVisible();
  await step.click();
  await expect(thoughtLine).toHaveText("Running the suite");

  // A failed last step is not progress: the count returns, and the turn's own row.
  await emit([prompt, progress, thought, call, { ...result, isError: true }]);
  await expect(page.getByRole("button", { name: "Ran 1 command, 1 failed, failed" })).toBeVisible();
  await expect(step).toHaveCount(0);
  await expect(live).toHaveText("Thinking");

  // The answer streams under the finished tool; the live row returns after it.
  await emit([prompt, progress, call, result, answer]);
  await expect(page.getByText("Everything passes.", { exact: true })).toBeVisible();
  await expect(live).toHaveText("Thinking");
  expect(Math.abs((await top(header)) - headerTop)).toBeLessThan(2);

  // At the end the summary stands exactly where the timer was.
  snapshot.status = "idle";
  snapshot.activeTurn = null;
  snapshot.state.isStreaming = false;
  await emit([prompt, progress, call, result, answer]);
  const summary = page.getByRole("button", { name: "Worked for 1m 5s", exact: true });
  await expect(summary).toBeVisible();
  await expect(header).toHaveCount(0);
  await expect(live).toHaveCount(0);
  await expect.poll(async () => Math.abs((await top(summary.locator(".."))) - headerTop)).toBeLessThan(2);
  await page.screenshot({ path: testInfo.outputPath("settled-turn.png") });
});

test("preserves an OMP markdown answer through continuation, abort and reload", async ({
  page,
}, testInfo) => {
  test.setTimeout(60_000);
  await page.goto(await setupUrl());
  await page.locator("#name").fill("Transcript E2E Admin");
  await page.locator("#email").fill("transcript-admin@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/");
  seedAgentSession();
  const secret = "local-transcript-fixture-token";
  const db = openE2eDatabase();
  try {
    db.prepare(
      "UPDATE host_connectors SET token_hash = ? WHERE id = 'connector'",
    ).run(createHash("sha256").update(secret).digest("base64url"));
    db.prepare(
      "UPDATE agent_connections SET provider = 'omp', executable = 'omp' WHERE id = 'connection'",
    ).run();
  } finally {
    db.close();
  }
  const directory = await mkdtemp(
    path.join(os.tmpdir(), "overtchat-transcript-e2e-"),
  );
  let fixture: ChildProcess | undefined;
  try {
    const canonical = runtimeSnapshot(Date.now());
    canonical.provider = "omp";
    canonical.status = "idle";
    canonical.activeTurn = null;
    canonical.state = { isStreaming: false };
    canonical.messages = [];
    canonical.models = [];
    const draft = {
      role: "assistant",
      timestamp: 100,
      content: [
        {
          type: "text",
          text: "## Client downloads\n\nHere is the complete draft.\n\n```markdown\n[Desktop](https://example.com/desktop)\n```",
        },
      ],
    };
    const tool = {
      role: "assistant",
      timestamp: 200,
      content: [
        {
          type: "toolCall",
          id: "bash-1",
          name: "bash",
          arguments: { command: "pwd" },
        },
      ],
    };
    const aborted = {
      role: "assistant",
      timestamp: 400,
      content: [],
      stopReason: "aborted",
      errorMessage: "Request was aborted",
    };
    const configFile = path.join(directory, "fixture.json");
    await writeFile(
      configFile,
      JSON.stringify({
        snapshot: canonical,
        directory,
        connectorId: "connector",
        token: `oct_connector.${secret}`,
        serverUrl: String(testInfo.project.use.baseURL),
        eventBatches: {
          draft: [
            { type: "agent_start" },
            { type: "message_start", message: { ...draft, content: [] } },
            { type: "message_update", message: draft },
            { type: "message_end", message: { ...draft, stopReason: "stop" } },
          ],
          continuation: [
            { type: "todo_reminder" },
            { type: "agent_start" },
            { type: "turn_start" },
            { type: "message_start", message: { ...tool, content: [] } },
            { type: "message_update", message: tool },
            {
              type: "message_end",
              message: { ...tool, stopReason: "toolUse" },
            },
            {
              type: "message_end",
              message: {
                role: "toolResult",
                toolCallId: "bash-1",
                timestamp: 300,
                content: [{ type: "text", text: "Command aborted" }],
                isError: true,
              },
            },
            {
              type: "message_start",
              message: { ...aborted, errorMessage: undefined },
            },
            { type: "message_end", message: aborted },
            { type: "overtchat_status", status: "idle" },
          ],
        },
      }),
    );
    fixture = spawn(
      process.execPath,
      [
        "--import",
        "tsx",
        path.resolve(
          __dirname,
          "../../connector/scripts/transport-fixture.mjs",
        ),
        configFile,
      ],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    let output = "";
    fixture.stdout!.on("data", (chunk: Buffer) => {
      output += chunk.toString();
    });
    fixture.stderr!.on("data", (chunk: Buffer) => {
      output += chunk.toString();
    });
    await expect
      .poll(
        () => {
          if (fixture!.exitCode !== null)
            throw new Error(`Transcript fixture exited: ${output}`);
          return output.includes("transport-fixture-ready");
        },
        { timeout: 30_000 },
      )
      .toBe(true);
    await page.goto(`/agents/${SESSION_ID}`);
    await expect(
      page.getByPlaceholder("Message Oh My Pi or type / for commands"),
    ).toBeVisible();
    const sendBatch = async (message: string) => {
      const response = await page.request.post(
        `/api/agent-sessions/${SESSION_ID}`,
        { data: { type: "prompt", message } },
      );
      expect(response.ok(), await response.text()).toBe(true);
    };
    const assertDraft = async () => {
      await expect(
        page.getByRole("heading", { name: "Client downloads", exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText("Here is the complete draft.", { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText("[Desktop](https://example.com/desktop)", {
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "Client downloads", exact: true }),
      ).toHaveCount(1);
    };
    await sendBatch("draft");
    await assertDraft();
    await sendBatch("continuation");
    await expect(
      page.getByText("Request was aborted", { exact: true }),
    ).toBeVisible();
    await assertDraft();
    await page.reload();
    await expect(
      page.getByText("Request was aborted", { exact: true }),
    ).toBeVisible();
    await assertDraft();
  } finally {
    if (fixture && fixture.exitCode === null) {
      fixture.kill("SIGTERM");
      await new Promise<void>((resolve) => {
        const timeout = setTimeout(() => {
          fixture!.kill("SIGKILL");
          resolve();
        }, 5000);
        fixture!.once("exit", () => {
          clearTimeout(timeout);
          resolve();
        });
      });
    }
    await rm(directory, { recursive: true, force: true });
  }
});

test("drains an oversized connector backlog, pages history, and streams steer without refreshing", async ({
  page,
}, testInfo) => {
  test.setTimeout(90_000);
  await page.goto(await setupUrl());
  await page.locator("#name").fill("Transport E2E Admin");
  await page.locator("#email").fill("transport-admin@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/");
  seedAgentSession();
  const secret = "local-transport-fixture-token";
  const token = `oct_connector.${secret}`;
  const db = openE2eDatabase();
  try {
    db.prepare(
      "UPDATE host_connectors SET token_hash = ? WHERE id = 'connector'",
    ).run(createHash("sha256").update(secret).digest("base64url"));
  } finally {
    db.close();
  }
  const directory = await mkdtemp(
    path.join(os.tmpdir(), "overtchat-transport-e2e-"),
  );
  let fixture: ChildProcess | undefined;
  try {
    const canonical = runtimeSnapshot(Date.now());
    canonical.messages = Array.from({ length: 35 }, (_, index) => [
      {
        id: `user-${index}`,
        role: "user",
        content: `Historical prompt ${index}`,
        overtchatTurnId: `turn-${index}`,
        timestamp: index * 2,
      },
      {
        id: `answer-${index}`,
        role: "assistant",
        content: [{ type: "text", text: `Historical answer ${index}` }],
        overtchatTurnId: `turn-${index}`,
        timestamp: index * 2 + 1,
      },
    ]).flat();
    const configFile = path.join(directory, "fixture.json");
    await writeFile(
      configFile,
      JSON.stringify({
        snapshot: canonical,
        directory,
        connectorId: "connector",
        token,
        serverUrl: String(testInfo.project.use.baseURL),
      }),
    );
    fixture = spawn(
      process.execPath,
      [
        "--import",
        "tsx",
        path.resolve(
          __dirname,
          "../../connector/scripts/transport-fixture.mjs",
        ),
        configFile,
      ],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    let output = "";
    fixture.stdout!.on("data", (chunk: Buffer) => {
      output += chunk.toString();
    });
    fixture.stderr!.on("data", (chunk: Buffer) => {
      output += chunk.toString();
    });
    await expect
      .poll(
        () => {
          if (fixture!.exitCode !== null)
            throw new Error(`Transport fixture exited: ${output}`);
          return output.includes("transport-fixture-ready");
        },
        { timeout: 45_000 },
      )
      .toBe(true)
      .catch((error: unknown) => {
        throw new Error(`${String(error)}\n${output}`);
      });
    await page.goto(`/agents/${SESSION_ID}`);
    await expect(
      page.getByText("Historical prompt 34", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("Historical prompt 0", { exact: true }),
    ).toHaveCount(0);
    const older = page.getByRole("button", {
      name: "Load older messages",
      exact: true,
    });
    await older.scrollIntoViewIfNeeded();
    const anchor = page.getByText("Historical prompt 25", { exact: true });
    const anchorTop = (await anchor.boundingBox())!.y;
    for (let index = 0; index < 3; index++) {
      await older.click();
      await expect(
        page.getByRole("button", { name: "Loading…", exact: true }),
      ).toHaveCount(0);
      // Allow one line of button/scroll settling, but never a page-sized jump.
      if (index === 0) await expect.poll(async () => Math.abs((await anchor.boundingBox())!.y - anchorTop)).toBeLessThan(32);
    }
    await page.getByText("Historical prompt 0", { exact: true }).scrollIntoViewIfNeeded();
    await expect(page.getByText("Historical prompt 0", { exact: true })).toBeVisible();
    await expect(older).toHaveCount(0);
    const composer = page.getByPlaceholder(
      "Message Codex or type / for commands",
    );
    await composer.fill("Please steer this turn");
    await composer.press("Enter");
    await page
      .getByRole("button", { name: "Steer with queued message", exact: true })
      .click();
    await expect(
      page.getByText("Steer accepted and streamed", { exact: true }),
    ).toBeVisible();
    await page.reload();
    await expect(
      page.getByText("Steer accepted and streamed", { exact: true }),
    ).toBeVisible();
  } finally {
    if (fixture && fixture.exitCode === null) {
      fixture.kill("SIGTERM");
      await new Promise<void>((resolve) => {
        const timeout = setTimeout(() => {
          fixture!.kill("SIGKILL");
          resolve();
        }, 5000);
        fixture!.once("exit", () => {
          clearTimeout(timeout);
          resolve();
        });
      });
    }
    await rm(directory, { recursive: true, force: true });
  }
});

test("keeps OMP history stable after compaction, model changes and connector restart", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await page.goto(await setupUrl());
  await page.locator("#name").fill("Transcript Lifecycle Admin");
  await page.locator("#email").fill("lifecycle-admin@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/");
  seedAgentSession();
  const secret = "local-omp-lifecycle-token";
  const db = openE2eDatabase();
  try {
    db.prepare("UPDATE host_connectors SET token_hash = ? WHERE id = 'connector'")
      .run(createHash("sha256").update(secret).digest("base64url"));
    db.prepare("UPDATE agent_connections SET provider = 'omp', executable = 'omp' WHERE id = 'connection'").run();
  } finally { db.close(); }
  const directory = await mkdtemp(path.join(os.tmpdir(), "overtchat-omp-lifecycle-"));
  const configFile = path.join(directory, "fixture.json");
  await writeFile(configFile, JSON.stringify({
    directory, connectorId: "connector", token: `oct_connector.${secret}`,
    serverUrl: String(testInfo.project.use.baseURL),
  }));
  let fixture: ChildProcess | undefined;
  let output = "";
  const start = async () => {
    output = "";
    fixture = spawn(process.execPath, ["--import", "tsx",
      path.resolve(__dirname, "../../connector/scripts/omp-transcript-fixture.mjs"), configFile,
    ], { stdio: ["ignore", "pipe", "pipe"] });
    fixture.stdout!.on("data", (chunk: Buffer) => { output += chunk.toString(); });
    fixture.stderr!.on("data", (chunk: Buffer) => { output += chunk.toString(); });
    await expect.poll(() => {
      if (fixture!.exitCode !== null) throw new Error(output);
      return output.includes("omp-transcript-fixture-ready");
    }, { timeout: 20_000 }).toBe(true);
  };
  const stop = async () => {
    if (!fixture || fixture.exitCode !== null) return;
    const child = fixture;
    await new Promise<void>((resolve) => {
      const timeout = setTimeout(() => { child.kill("SIGKILL"); resolve(); }, 5000);
      child.once("exit", () => { clearTimeout(timeout); resolve(); });
      child.kill("SIGTERM");
    });
  };
  try {
    await start();
    await page.goto(`/agents/${SESSION_ID}`);
    const composer = page.getByPlaceholder("Message Oh My Pi or type / for commands");
    await expect(composer).toBeVisible();
    await composer.fill("Measure startup times");
    await composer.press("Enter");
    await expect(page.getByRole("separator", { name: "Compacting context…", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "1 of 2 tasks complete", exact: true })).toBeVisible();
    const marker = page.getByRole("separator", { name: "Context automatically compacted", exact: true });
    await expect(marker).toContainText("From 120,000 tokens");
    const answer = page.getByRole("heading", { name: "Measured timings", exact: true });
    await expect(answer).toBeVisible();
    await expect(page.getByText("The container is back up and healthy.", { exact: true })).toBeVisible();
    const tasks = page.getByRole("button", { name: "2 of 2 tasks complete", exact: true });
    await expect(tasks).toBeVisible();
    await tasks.click();
    await expect(page.getByTestId("agent-task-panel")).toContainText("Inspect startup");
    await expect(page.getByTestId("agent-task-panel")).toContainText("Verify startup");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "Stop", exact: true })).toHaveCount(0);
    const rows = () => page.locator("[data-transcript-row]").allTextContents();
    await composer.fill("/compact");
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    await expect(page.getByRole("separator", { name: "Compacting context…", exact: true })).toBeVisible();
    const manualMarker = page.getByRole("separator", { name: "Context manually compacted", exact: true });
    await expect(manualMarker).toContainText("From 42,000 tokens");
    await expect(page.getByTestId("agent-compaction")).toHaveCount(2);
    const before = await rows();
    expect(before.join("\n")).toContain("Earlier work completed.");

    await page.getByTestId("agent-model-effort-trigger").click();
    const menu = page.getByRole("menu", { name: "Model and effort" });
    await menu.getByRole("menuitem", { name: /Model.*Model A/u }).click();
    await menu.getByRole("menuitem", { name: /Model B/u }).click();
    await expect(page.getByTestId("agent-model-effort-trigger")).toContainText("Model B");
    await expect.poll(rows).toEqual(before);
    await page.getByTestId("agent-model-effort-trigger").click();
    await menu.getByRole("menuitem", { name: /Effort/u }).click();
    await menu.getByRole("menuitem", { name: "Low", exact: true }).click();
    await expect(page.getByTestId("agent-effort-label")).toContainText("Low");
    await expect.poll(rows).toEqual(before);

    // A model that does not reason leaves Oh My Pi with no effort level. The
    // next model that reasons shows the level the session had before.
    await page.getByTestId("agent-model-effort-trigger").click();
    await menu.getByRole("menuitem", { name: /Model.*Model B/u }).click();
    await menu.getByRole("menuitem", { name: /Model Plain/u }).click();
    await expect(page.getByTestId("agent-model-effort-trigger")).toContainText("Model Plain");
    await expect(page.getByTestId("agent-effort-label")).toHaveCount(0);
    await page.getByTestId("agent-model-effort-trigger").click();
    const plainMenu = page.getByRole("menu", { name: "Model: Model Plain" });
    await plainMenu.getByRole("menuitem", { name: /Model.*Model Plain/u }).click();
    await plainMenu.getByRole("menuitem", { name: /Model B/u }).click();
    await expect(page.getByTestId("agent-model-effort-trigger")).toContainText("Model B");
    await expect(page.getByTestId("agent-effort-label")).toHaveText("· Low");
    await page.getByTestId("agent-model-effort-trigger").click();
    await menu.getByRole("menuitem", { name: /Effort.*Low/u }).click();
    await menu.getByRole("menuitem", { name: "High", exact: true }).click();
    await expect(page.getByTestId("agent-effort-label")).toHaveText("· High");
    await page.getByTestId("agent-model-effort-trigger").click();
    await menu.getByRole("menuitem", { name: /Effort.*High/u }).click();
    await menu.getByRole("menuitem", { name: "Low", exact: true }).click();
    await expect(page.getByTestId("agent-effort-label")).toHaveText("· Low");
    await expect.poll(rows).toEqual(before);

    await page.reload();
    await expect(answer).toBeVisible();
    await expect.poll(rows).toEqual(before);
    await stop();
    await start();
    await page.reload();
    await expect(answer).toBeVisible();
    await expect(page.getByTestId("agent-model-effort-trigger")).toContainText("Model B");
    await expect(page.getByTestId("agent-effort-label")).toContainText("Low");
    await expect.poll(rows).toEqual(before);
    const requests = (await readFile(path.join(directory, "rpc-requests.jsonl"), "utf8")).trim().split("\n");
    await expect(tasks).toBeVisible();
    expect(requests.filter((request) => request === "get_messages")).toHaveLength(1);
    await page.screenshot({ path: testInfo.outputPath("omp-transcript-after-model-and-restart.png"), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await tasks.click();
    await expect(page.getByTestId("agent-task-panel")).toContainText("Verify startup");
    await page.screenshot({ path: testInfo.outputPath("omp-tasks-narrow.png"), fullPage: true, animations: "disabled" });
    await page.keyboard.press("Escape");
    await manualMarker.scrollIntoViewIfNeeded();
    await expect(manualMarker).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    await page.screenshot({ path: testInfo.outputPath("omp-compaction-narrow.png"), fullPage: true });
    await page.setViewportSize({ width: 1280, height: 720 });
    await composer.fill("/reload");
    await composer.press("Enter");
    await expect.poll(async () => (await rows()).join("\n")).not.toContain("Earlier work completed.");
    await expect(answer).toBeVisible();
    await expect(page.getByText(/Background job bg_[1-4] completed/u)).toHaveCount(0);
    await expect(page.getByRole("separator", { name: "Context compacted", exact: true })).toBeVisible();
    await expect(page.getByTestId("agent-compaction")).toHaveCount(1);
    await expect(tasks).toBeVisible();
    await page.reload();
    await expect(answer).toBeVisible();
    await expect.poll(async () => (await rows()).join("\n")).not.toContain("Earlier work completed.");
  } catch (error) {
    throw new Error(`${String(error)}\nConnector output:\n${output}`, { cause: error });
  } finally {
    await stop();
    await rm(directory, { recursive: true, force: true });
  }
});

test("ends OMP turns when the agent yields to background work and starts a new turn on wake", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await page.goto(await setupUrl());
  await page.locator("#name").fill("Background Lifecycle Admin");
  await page.locator("#email").fill("background-admin@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/");
  seedAgentSession();
  const secret = "local-omp-lifecycle-token";
  const db = openE2eDatabase();
  try {
    db.prepare("UPDATE host_connectors SET token_hash = ? WHERE id = 'connector'")
      .run(createHash("sha256").update(secret).digest("base64url"));
    db.prepare("UPDATE agent_connections SET provider = 'omp', executable = 'omp' WHERE id = 'connection'").run();
  } finally { db.close(); }
  const directory = await mkdtemp(path.join(os.tmpdir(), "overtchat-omp-lifecycle-"));
  const configFile = path.join(directory, "fixture.json");
  await writeFile(configFile, JSON.stringify({
    backgroundLifecycle: true, directory, connectorId: "connector", token: `oct_connector.${secret}`,
    serverUrl: String(testInfo.project.use.baseURL),
  }));
  let fixture: ChildProcess | undefined;
  let output = "";
  const start = async () => {
    output = "";
    fixture = spawn(process.execPath, ["--import", "tsx",
      path.resolve(__dirname, "../../connector/scripts/omp-transcript-fixture.mjs"), configFile,
    ], { stdio: ["ignore", "pipe", "pipe"] });
    fixture.stdout!.on("data", (chunk: Buffer) => { output += chunk.toString(); });
    fixture.stderr!.on("data", (chunk: Buffer) => { output += chunk.toString(); });
    await expect.poll(() => {
      if (fixture!.exitCode !== null) throw new Error(output);
      return output.includes("omp-transcript-fixture-ready");
    }, { timeout: 20_000 }).toBe(true);
  };
  const stop = async () => {
    if (!fixture || fixture.exitCode !== null) return;
    const child = fixture;
    await new Promise<void>((resolve) => {
      const timeout = setTimeout(() => { child.kill("SIGKILL"); resolve(); }, 5000);
      child.once("exit", () => { clearTimeout(timeout); resolve(); });
      child.kill("SIGTERM");
    });
  };
  try {
    await start();
    await page.goto(`/agents/${SESSION_ID}`);
    const composer = page.getByPlaceholder("Message Oh My Pi or type / for commands");
    const control = path.join(directory, "background-control");
    const prompts = async () => (await readFile(path.join(directory, "rpc-requests.jsonl"), "utf8"))
      .split("\n").filter((line) => line === "prompt").length;
    const indicator = page.getByTestId("agent-run-activity");
    const sidebarWorking = page
      .getByRole("complementary")
      .getByRole("link", { name: /^Working: / });
    const stopButton = page.getByRole("button", { name: "Stop Oh My Pi", exact: true });
    await composer.fill("Start background work");
    await composer.press("Enter");
    await expect(page.getByTestId("agent-message-list").getByText("Answer finished; job continues.", { exact: true })).toBeVisible();
    // The agent handed control back, so its background job does not hold the turn.
    await expect(indicator).toHaveCount(0);
    await expect(stopButton).toHaveCount(0);
    await expect(sidebarWorking).toHaveCount(0);
    await page.reload();
    await expect(page.getByTestId("agent-message-list").getByText("Answer finished; job continues.", { exact: true })).toBeVisible();
    await expect(indicator).toHaveCount(0);
    // Directory activity follows a wake without an open transcript stream.
    await page.goto("/agents");
    await writeFile(control, "wake");
    await expect(sidebarWorking.first()).toBeVisible();
    await writeFile(control, "wait");
    await expect(sidebarWorking).toHaveCount(0);
    await page.goto(`/agents/${SESSION_ID}`);
    // A message sends right away while the job keeps running.
    await composer.fill("Next");
    await composer.press("Enter");
    await expect(page.getByTestId("agent-message-list").getByText("Queued message answered.", { exact: true })).toBeVisible();
    await expect(indicator).toHaveCount(0);
    expect(await prompts()).toBe(2);
    // Stop ends a woken turn; the native abort leaves the job running.
    await writeFile(control, "wake-2");
    await expect(page.getByTestId("agent-run-header")).toContainText("Working");
    await expect(sidebarWorking.first()).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("omp-background-wake.png"), fullPage: true });
    await stopButton.click();
    await expect.poll(async () => readFile(path.join(directory, "rpc-requests.jsonl"), "utf8")).toContain("abort");
    await expect(indicator).toHaveCount(0);
    await expect(stopButton).toHaveCount(0);
    // The surviving job's result wakes the agent into a new turn.
    await writeFile(control, "wake-3");
    await expect(page.getByTestId("agent-run-header")).toContainText("Working");
    await writeFile(control, "settle");
    await expect(indicator).toHaveCount(0);
    await expect(stopButton).toHaveCount(0);
    await expect(sidebarWorking).toHaveCount(0);
  } finally {
    await stop();
    await rm(directory, { recursive: true, force: true });
  }
});

test("agent context meter stays visible while unknown and renders a 1M reading after reload", async ({ page }) => {
  await page.goto(await setupUrl());
  await page.locator("#name").fill("Context Tester");
  await page.locator("#email").fill("context@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/");
  seedAgentSession();
  const snapshot = runtimeSnapshot(Date.now());
  snapshot.status = "idle";
  snapshot.activeTurn = null;
  snapshot.state.isStreaming = false;
  snapshot.stats.contextUsage = undefined;
  await page.route(new RegExp(`/api/agent-sessions/${SESSION_ID}(?:\\?.*)?$`), (route) => route.fulfill({ json: { snapshot } }));
  await page.addInitScript(() => {
    class FakeEventSource extends EventTarget {
      onopen: ((event: Event) => void) | null = null;
      constructor() { super(); setTimeout(() => this.onopen?.(new Event("open")), 0); }
      close() {}
    }
    Object.assign(window, { EventSource: FakeEventSource });
  });
  await page.goto(`/agents/${SESSION_ID}`);
  const composer = page.getByTestId("agent-composer");
  const unknown = composer.getByRole("button", { name: "Usage: context usage unavailable. Show details" });
  await expect(unknown).toBeVisible();
  await unknown.click();
  await expect(page.getByText("Context usage unavailable. Waiting for a reading from the agent.")).toBeVisible();
  await expect(page.getByRole("progressbar", { name: "Context used" })).toHaveCount(0);
  await page.keyboard.press("Escape");

  snapshot.stats.contextUsage = { tokens: 516_000, contextWindow: 1_000_000, percent: 51.6 };
  await page.reload();
  const known = composer.getByRole("button", { name: "Usage: 52% context used. Show details" });
  await expect(known).toBeVisible();
  await known.click();
  await expect(page.getByText("516,000 used", { exact: true })).toBeVisible();
  await expect(page.getByText("484,000 remaining", { exact: true })).toBeVisible();
  await expect(page.getByRole("progressbar", { name: "Context used" })).toHaveAttribute("aria-valuenow", "52");
  await page.keyboard.press("Escape");

  // Compaction can temporarily clear the count while retaining known capacity.
  snapshot.stats.contextUsage = { tokens: null, contextWindow: 1_000_000, percent: null };
  await page.reload();
  await expect(unknown).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(unknown).toBeVisible();
});

test("offers alerts once per device where an agent works, and turns them on from the click", async ({ page }, testInfo) => {
  await page.goto(await setupUrl());
  await page.locator("#name").fill("Alert Tester");
  await page.locator("#email").fill("alerts@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/");
  seedAgentSession();
  const snapshot = runtimeSnapshot(Date.now());
  await page.route(new RegExp(`/api/agent-sessions/${SESSION_ID}(?:\\?.*)?$`), (route) => route.fulfill({ json: { snapshot } }));
  // The browser has not been asked yet; the test answers for it.
  await page.addInitScript(() => {
    class FakeEventSource extends EventTarget {
      onopen: ((event: Event) => void) | null = null;
      constructor() { super(); setTimeout(() => this.onopen?.(new Event("open")), 0); }
      close() {}
    }
    class FakeNotification {
      static permission = "default";
      static requestPermission = async () => {
        FakeNotification.permission = sessionStorage.getItem("notification-answer") ?? "default";
        return FakeNotification.permission;
      };
    }
    Object.assign(window, { EventSource: FakeEventSource, Notification: FakeNotification });
  });
  const answer = (value: string) =>
    page.evaluate((next) => sessionStorage.setItem("notification-answer", next), value);
  const choices = () =>
    page.evaluate(() =>
      ["sound", "system", "intro"].map((name) => localStorage.getItem(`overtchat:agent-alert-${name}`)),
    );
  await page.goto(`/agents/${SESSION_ID}`);
  const offer = page.getByRole("region", { name: "Alerts" });
  await expect(offer).toContainText("Get notified when an agent needs you or a reply is ready.");
  // It sits with the composer, above it.
  const composer = page.getByTestId("agent-composer");
  const [offerBox, composerBox] = [await offer.boundingBox(), await composer.boundingBox()];
  expect(offerBox!.y + offerBox!.height).toBeLessThanOrEqual(composerBox!.y);
  await page.screenshot({ path: testInfo.outputPath("agent-alerts-offer.png") });

  // A prompt closed without an answer leaves the offer standing.
  await offer.getByRole("button", { name: "Enable notifications" }).click();
  await expect(offer).toBeVisible();
  expect(await choices()).toEqual([null, null, null]);

  // Refused: it says where to change that, and can only be dismissed.
  await answer("denied");
  await offer.getByRole("button", { name: "Enable notifications" }).click();
  await expect(offer).toContainText("Your browser is blocking notifications for this site.");
  await expect(offer.getByRole("button", { name: "Enable notifications" })).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("agent-alerts-blocked.png") });
  expect(await choices()).toEqual([null, null, null]);

  // Allowed: both alerts come on and the offer is not made again.
  await page.reload();
  await answer("granted");
  await offer.getByRole("button", { name: "Enable notifications" }).click();
  await expect(offer).toHaveCount(0);
  expect(await choices()).toEqual(["true", "true", "true"]);
  await page.reload();
  await expect(composer).toBeVisible();
  await expect(offer).toHaveCount(0);

  // "Not now" is an answer too, and Settings still has the switches.
  await page.evaluate(() => {
    for (const name of ["sound", "system", "intro"]) {
      localStorage.removeItem(`overtchat:agent-alert-${name}`);
    }
  });
  await page.reload();
  await offer.getByRole("button", { name: "Not now" }).click();
  await expect(offer).toHaveCount(0);
  expect(await choices()).toEqual([null, null, "true"]);
  await page.reload();
  await expect(composer).toBeVisible();
  await expect(offer).toHaveCount(0);
});

test("header branch picker lists, creates, and switches branches with stash and busy outcomes", async ({ page }) => {
  await page.goto(await setupUrl());
  await page.locator("#name").fill("Branch Tester");
  await page.locator("#email").fill("branch@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/");
  seedAgentSession();
  const snapshot = runtimeSnapshot(Date.now());
  snapshot.status = "idle";
  snapshot.activeTurn = null;
  snapshot.state.isStreaming = false;
  await page.route(new RegExp(`/api/agent-sessions/${SESSION_ID}(?:\\?.*)?$`), (route) => route.fulfill({ json: { snapshot } }));
  await page.addInitScript(() => {
    class FakeEventSource extends EventTarget {
      onopen: ((event: Event) => void) | null = null;
      constructor() { super(); setTimeout(() => this.onopen?.(new Event("open")), 0); }
      close() {}
    }
    Object.assign(window, { EventSource: FakeEventSource });
  });
  let currentBranch = "main";
  await page.route(new RegExp("/api/agent-workspaces/workspace/git-status$"), (route) =>
    route.fulfill({
      json: {
        status: {
          isGit: true,
          repositoryRoot: "/tmp/runtime-test",
          branch: currentBranch,
          upstream: null,
          ahead: null,
          behind: null,
          dirty: true,
          changedFiles: 1,
          additions: 1,
          deletions: 0,
          lineStatsComplete: true,
          files: [],
        },
      },
    }),
  );
  const switchRequests: unknown[] = [];
  const switchResults: unknown[] = [
    { status: "changes_present", changedFiles: 3 },
    { status: "switched", branch: "feature/login", stashed: true, restored: false, keptStash: null },
    { status: "agent_running" },
    { status: "switched", branch: "topic/new", stashed: false, restored: false, keptStash: null },
  ];
  await page.route(new RegExp("/api/agent-workspaces/workspace/git-branches$"), async (route) => {
    if (route.request().method() === "POST") {
      switchRequests.push(route.request().postDataJSON());
      const result = switchResults.shift() as { status: string; branch?: string };
      if (result.status === "switched" && result.branch) currentBranch = result.branch;
      await route.fulfill({ json: { result } });
      return;
    }
    await route.fulfill({
      json: {
        branches: {
          isGit: true,
          current: currentBranch,
          truncated: false,
          branches: [
            { name: currentBranch, remote: null, current: true, worktreePath: null, committedAt: Date.now() },
            { name: "feature/login", remote: null, current: false, worktreePath: null, committedAt: Date.now() - 3_600_000 },
            { name: "elsewhere", remote: null, current: false, worktreePath: "/tmp/elsewhere", committedAt: null },
            { name: "remote-only", remote: "origin", current: false, worktreePath: null, committedAt: null },
          ],
        },
      },
    });
  });
  await page.goto(`/agents/${SESSION_ID}`);

  const picker = page.getByTestId("agent-branch-picker");
  await expect(picker).toHaveText("main");
  await picker.click();
  const menu = page.getByRole("menu", { name: "Switch branch" });
  await expect(page.getByLabel("Search branches")).toBeFocused();
  const options = menu.getByTestId("agent-branch-option");
  await expect(options).toHaveCount(4);
  await expect(menu.getByRole("group").nth(1)).toContainText("origin/remote-only");
  await expect(options.filter({ hasText: "Checked out in /tmp/elsewhere" })).toHaveAttribute("aria-disabled", "true");
  await expect(options.filter({ hasText: /^main/ })).toHaveAttribute("aria-disabled", "true");

  // Uncommitted changes ask before stashing; the menu stays open.
  await options.filter({ hasText: "feature/login" }).click();
  await expect(menu.getByText("3 uncommitted changes")).toBeVisible();
  await expect(menu.getByText("Stash them to switch to feature/login. Switching back to main restores them.")).toBeVisible();
  await menu.getByRole("menuitem", { name: "Stash changes and switch" }).click();
  await expect(menu).toBeHidden();
  await expect(page.getByText("Switched to feature/login")).toBeVisible();
  await expect(page.getByText("Your uncommitted changes on main were stashed. Switch back to main to restore them.")).toBeVisible();
  await expect(picker).toHaveText("feature/login");
  expect(switchRequests).toEqual([
    { branch: { kind: "local", name: "feature/login" }, stash: false },
    { branch: { kind: "local", name: "feature/login" }, stash: true },
  ]);

  // The connector refuses while an agent turn runs in this repository.
  await picker.click();
  await options.filter({ hasText: "origin/remote-only" }).click();
  await expect(page.getByText("An agent is working in this repository").first()).toBeVisible();
  expect(switchRequests.at(-1)).toEqual({ branch: { kind: "remote", remote: "origin", name: "remote-only" }, stash: false });

  // Searching for a missing name offers to create it.
  await picker.click();
  await page.getByLabel("Search branches").fill("topic/new");
  await expect(options).toHaveCount(0);
  await menu.getByRole("menuitem", { name: "Create branch topic/new" }).click();
  await expect(page.getByText("Switched to topic/new")).toBeVisible();
  expect(switchRequests.at(-1)).toEqual({ branch: { kind: "new", name: "topic/new" }, stash: false });

  // While this session's turn runs, every branch is disabled.
  snapshot.status = "running";
  snapshot.activeTurn = { startedAt: Date.now() };
  await page.reload();
  await picker.click();
  await expect(menu.getByText("Switch branches after the agent's turn ends.")).toBeVisible();
  for (const option of await options.all()) {
    await expect(option).toHaveAttribute("aria-disabled", "true");
  }
});

test("compares a workspace with its base branch in the changes list, header and sidebar", async ({ page }, testInfo) => {
  await page.goto(await setupUrl());
  await page.locator("#name").fill("Compare Tester");
  await page.locator("#email").fill("compare@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/");
  seedAgentSession();
  const snapshot = runtimeSnapshot(Date.now());
  snapshot.status = "idle";
  snapshot.activeTurn = null;
  snapshot.state.isStreaming = false;
  await page.route(new RegExp(`/api/agent-sessions/${SESSION_ID}(?:\\?.*)?$`), (route) => route.fulfill({ json: { snapshot } }));
  await page.addInitScript(() => {
    class FakeEventSource extends EventTarget {
      onopen: ((event: Event) => void) | null = null;
      constructor() { super(); setTimeout(() => this.onopen?.(new Event("open")), 0); }
      close() {}
    }
    Object.assign(window, { EventSource: FakeEventSource });
  });
  // Everything is committed: the working tree is clean, the branch is two
  // files ahead of its base.
  await page.route(new RegExp("/api/agent-workspaces/workspace/git-status$"), (route) =>
    route.fulfill({
      json: {
        status: {
          isGit: true,
          repositoryRoot: "/tmp/runtime-test",
          branch: "feature/compare",
          upstream: null,
          ahead: null,
          behind: null,
          dirty: false,
          changedFiles: 0,
          additions: 0,
          deletions: 0,
          lineStatsComplete: true,
          files: [],
          base: {
            ref: "origin/main",
            name: "main",
            changedFiles: 2,
            additions: 1247,
            deletions: 4,
            lineStatsComplete: true,
          },
        },
      },
    }),
  );
  const committed = [
    { path: "src/index.ts", originalPath: null, change: "modified", additions: 40, deletions: 4, binary: false },
    { path: "src/retry.ts", originalPath: null, change: "added", additions: 1207, deletions: 0, binary: false },
  ];
  const changesRequests: string[] = [];
  await page.route(new RegExp("/api/agent-workspaces/workspace/changes(?:\\?.*)?$"), async (route) => {
    const compare = new URL(route.request().url()).searchParams.get("compare") ?? "";
    changesRequests.push(compare);
    const files = compare === "uncommitted" ? [] : committed;
    await route.fulfill({
      json: {
        changes: {
          compare,
          base: { ref: "origin/main", name: "main" },
          files,
          total: {
            files: files.length,
            additions: files.reduce((sum, file) => sum + file.additions, 0),
            deletions: files.reduce((sum, file) => sum + file.deletions, 0),
          },
          truncated: false,
        },
      },
    });
  });
  await page.route(new RegExp("/api/agent-workspaces/workspace/files(?:\\?.*)?$"), (route) =>
    route.fulfill({ json: { listing: { path: ".", entries: [], truncated: false } } }),
  );
  const diffRequests: string[] = [];
  await page.route(new RegExp("/api/agent-workspaces/workspace/file-diff(?:\\?.*)?$"), async (route) => {
    const query = new URL(route.request().url()).searchParams;
    diffRequests.push(`${query.get("path")} ${query.get("compare") ?? "uncommitted"}`);
    await route.fulfill({
      json: {
        diff: {
          path: query.get("path"),
          patch: "diff --git a/src/retry.ts b/src/retry.ts\nnew file mode 100644\n--- /dev/null\n+++ b/src/retry.ts\n@@ -0,0 +1 @@\n+export const retry = true;\n",
          truncated: false,
          binary: false,
        },
      },
    });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/agents/${SESSION_ID}`);

  // The counts beside the branch are the branch's own work, commits included.
  const headerGitStatus = page.getByTestId("agent-workspace-git-status");
  await expect(headerGitStatus).toContainText("2 files");
  await expect(headerGitStatus).toContainText("+1247");
  await expect(headerGitStatus).toContainText("-4");
  const sidebarGitStatus = page.locator(
    '[data-testid="sidebar-workspace-git-status-workspace"]:visible',
  );
  await expect(
    page.locator('[data-testid="sidebar-workspace-changes-workspace"]:visible'),
  ).toHaveText("+1.2k-4");
  await expect(sidebarGitStatus).toHaveAttribute(
    "title",
    "feature/compare · 2 changed files · +1247 −4",
  );

  await headerGitStatus.getByRole("button", { name: "View 2 changed files" }).click();
  const pane = page.getByTestId("agent-workspace-pane");
  const changes = pane.getByRole("region", { name: "Changes" });
  await expect(changes.getByTestId("workspace-changes-base")).toHaveText("vs main");
  await expect(changes.getByRole("group", { name: "1247 added, 4 removed" })).toHaveText("+1.2k-4");
  const rows = changes.locator("[data-git-status]");
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText("src/index.ts");
  await expect(rows.first().getByRole("group", { name: "40 added, 4 removed" })).toBeVisible();
  await expect(rows.last()).toHaveAttribute("data-git-status", "added");
  // The comparison names the list; the lines say the rest.
  await expect(changes.getByRole("heading", { name: "Changes" })).toHaveCount(0);
  await expect(rows.last().getByText("Added")).toHaveClass(/sr-only/);
  expect(changesRequests).toEqual(["all"]);
  await expect(pane.getByRole("button", { name: "Close workspace files" })).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: testInfo.outputPath("workspace-changes-compare.png") });

  // A file opens on its changes under the same comparison as the list.
  await rows.last().click();
  await expect(pane.getByTestId("agent-workspace-diff")).toContainText("+export const retry = true;");
  expect(diffRequests).toEqual(["src/retry.ts all"]);
  await pane.getByRole("tab", { name: "Files" }).click();

  // Nothing is uncommitted; the list says so and offers what was committed.
  await changes.getByRole("button", { name: "Comparison: All changes" }).click();
  await expect(page.getByTestId("workspace-changes-committed-range")).toHaveText("feature/compare → main");
  await page.getByRole("menuitemradio", { name: "Uncommitted" }).click();
  await expect(changes.getByText("No changes", { exact: true })).toBeVisible();
  await expect(rows).toHaveCount(0);
  await expect(changes.getByTestId("workspace-changes-base")).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("workspace-changes-empty.png") });
  await changes.getByRole("button", { name: "See committed changes" }).click();
  await expect(changes.getByRole("button", { name: "Comparison: Committed" })).toBeVisible();
  await expect(rows).toHaveCount(2);
  expect(changesRequests).toEqual(["all", "uncommitted", "committed"]);
  await rows.first().click();
  await expect.poll(() => diffRequests.at(-1)).toBe("src/index.ts committed");

  // The workspace's list comes back on the comparison it was left on.
  await pane.getByRole("button", { name: "Close workspace files" }).click();
  await headerGitStatus.getByRole("button", { name: "View 2 changed files" }).click();
  await pane.getByRole("tab", { name: "Files" }).click();
  await expect(changes.getByRole("button", { name: "Comparison: Committed" })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("workspace-changes-committed.png") });
});

test("worktrees nest under their workspace and are created and removed from the header and sidebar", async ({ page }) => {
  await page.goto(await setupUrl());
  await page.locator("#name").fill("Worktree Tester");
  await page.locator("#email").fill("worktree@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/");
  seedAgentSession();
  const db = openE2eDatabase();
  try {
    db.prepare(`
      INSERT INTO agent_workspaces (id, connection_id, path, name, worktree_parent_path)
      VALUES ('worktree-workspace', 'connection', '/home/me/.overtchat/worktrees/runtime-1/topic', 'topic', '/tmp/runtime-test')
    `).run();
  } finally {
    db.close();
  }
  const snapshot = runtimeSnapshot(Date.now());
  snapshot.status = "idle";
  snapshot.activeTurn = null;
  snapshot.state.isStreaming = false;
  await page.route(new RegExp(`/api/agent-sessions/${SESSION_ID}(?:\\?.*)?$`), (route) => route.fulfill({ json: { snapshot } }));
  await page.addInitScript(() => {
    class FakeEventSource extends EventTarget {
      onopen: ((event: Event) => void) | null = null;
      constructor() { super(); setTimeout(() => this.onopen?.(new Event("open")), 0); }
      close() {}
    }
    Object.assign(window, { EventSource: FakeEventSource });
  });
  await page.route(new RegExp("/api/agent-workspaces/[^/]+/git-status$"), (route) =>
    route.fulfill({
      json: {
        status: {
          isGit: true,
          repositoryRoot: "/tmp/runtime-test",
          branch: route.request().url().includes("worktree-workspace") ? "topic" : "main",
          upstream: null,
          ahead: null,
          behind: null,
          dirty: false,
          changedFiles: 0,
          additions: 0,
          deletions: 0,
          lineStatsComplete: true,
          files: [],
        },
      },
    }),
  );
  await page.route(new RegExp("/api/agent-workspaces/workspace/git-branches$"), (route) =>
    route.fulfill({
      json: {
        branches: {
          isGit: true,
          current: "main",
          truncated: false,
          branches: [
            { name: "main", remote: null, current: true, worktreePath: null, committedAt: Date.now() },
            { name: "topic", remote: null, current: false, worktreePath: "/home/me/.overtchat/worktrees/runtime-1/topic", committedAt: null },
            { name: "release", remote: "origin", current: false, worktreePath: null, committedAt: null },
          ],
        },
      },
    }),
  );
  const createRequests: unknown[] = [];
  await page.route(new RegExp("/api/agent-workspaces/workspace/worktrees$"), async (route) => {
    createRequests.push(route.request().postDataJSON());
    await route.fulfill({
      status: 201,
      json: {
        worktree: {
          path: "/home/me/.overtchat/worktrees/runtime-1/release-fix",
          worktreePath: "/home/me/.overtchat/worktrees/runtime-1/release-fix",
          name: "release-fix",
          branch: "release-fix",
        },
        workspaceId: "worktree-workspace",
      },
    });
  });
  const removalRequests: string[] = [];
  await page.route(new RegExp("/api/agent-workspaces/worktree-workspace/worktree$"), async (route) => {
    removalRequests.push(route.request().method());
    if (route.request().method() === "DELETE") {
      await route.fulfill({ status: 204, body: "" });
      return;
    }
    await route.fulfill({
      json: {
        inspection: {
          exists: true,
          worktreePath: "/home/me/.overtchat/worktrees/runtime-1/topic",
          branch: "topic",
          changedFiles: 2,
        },
      },
    });
  });
  await page.goto(`/agents/${SESSION_ID}`);

  // The worktree is listed under the workspace it was created from.
  const worktrees = page.getByRole("list", { name: "Worktrees of Runtime test" });
  await expect(worktrees.getByRole("button", { name: "Expand topic" })).toBeVisible();

  // The header branch picker opens the new worktree dialog for this workspace.
  await page.getByTestId("agent-branch-picker").click();
  await page.getByRole("menuitem", { name: "New worktree…" }).click();
  const dialog = page.getByRole("dialog", { name: "New worktree" });
  const base = dialog.getByRole("combobox", { name: "Start from" });
  await expect(base).toContainText("main");
  await base.click();
  await page.getByRole("option", { name: "origin/release" }).click();
  await dialog.getByLabel("New branch").fill("release-fix");
  await dialog.getByRole("button", { name: "Create worktree" }).click();
  await page.waitForURL(/\/agents\/new\?workspaceId=worktree-workspace&provider=codex$/);
  await expect(page.getByText("Created worktree release-fix")).toBeVisible();
  expect(createRequests).toEqual([
    { base: { kind: "remote", remote: "origin", name: "release" }, branch: "release-fix" },
  ]);

  // Removing an OvertChat worktree warns about uncommitted changes and deletes it from the host.
  await page.getByRole("button", { name: "Agent list options" }).click();
  await page.getByRole("menuitem", { name: "Organize workspaces" }).click();
  await page.getByRole("button", { name: "Remove topic" }).click();
  const removal = page.getByRole("alertdialog");
  await expect(removal.getByRole("heading", { name: "Remove worktree?" })).toBeVisible();
  await expect(removal.getByText("2 uncommitted changes will be lost.")).toBeVisible();
  await expect(removal).toContainText("Its commits stay on the topic branch.");
  await removal.getByRole("button", { name: "Remove" }).click();
  await expect(page.getByText("Worktree removed").first()).toBeVisible();
  expect(removalRequests).toEqual(["GET", "DELETE"]);
});

test("workspace terminal streams a real shell, retains state, and reconnects under output load", async ({ page: browserPage }, testInfo) => {
  test.setTimeout(120_000);
  const windowsAlias = process.env.OVERTCHAT_TERMINAL_WINDOWS_SSH_ALIAS;
  const windowsCwd = process.env.OVERTCHAT_TERMINAL_WINDOWS_CWD;
  if (windowsAlias && !windowsCwd) throw new Error("OVERTCHAT_TERMINAL_WINDOWS_CWD is required for Windows terminal E2E");
  let page = browserPage;
  let desktop: ElectronApplication | undefined;
  let savedClipboard: string | undefined;
  await page.goto(await setupUrl());
  await page.locator("#name").fill("Terminal E2E Admin");
  await page.locator("#email").fill("terminal-admin@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/");
  seedAgentSession();
  const directory = await mkdtemp(path.join(os.tmpdir(), "overtchat-terminal-e2e-"));
  const secret = "terminal-fixture-secret";
  const db = openE2eDatabase();
  try {
    db.prepare("UPDATE host_connectors SET token_hash = ? WHERE id = 'connector'")
      .run(createHash("sha256").update(secret).digest("base64url"));
    db.prepare("UPDATE agent_workspaces SET path = ? WHERE id = 'workspace'").run(windowsAlias ? windowsCwd : directory);
    if (windowsAlias) db.prepare("UPDATE agent_hosts SET transport = 'ssh', ssh_alias = ? WHERE id = 'host'").run(windowsAlias);
  } finally { db.close(); }
  const canonical = runtimeSnapshot(Date.now());
  canonical.status = "idle";
  canonical.activeTurn = null;
  canonical.state = { ...canonical.state, isStreaming: false };
  const configFile = path.join(directory, "fixture.json");
  await writeFile(configFile, JSON.stringify({ snapshot: canonical, directory, connectorId: "connector", token: `oct_connector.${secret}`, serverUrl: String(testInfo.project.use.baseURL), eventBatches: {}, terminalTraffic: true }));
  const connectorPackage = process.env.OVERTCHAT_TERMINAL_CONNECTOR_PACKAGE;
  const child = spawn(connectorPackage ? path.join(connectorPackage, "bin/node") : process.execPath,
    connectorPackage ? [path.join(connectorPackage, "test/transport-fixture.mjs"), configFile] : ["--import", "tsx", path.resolve(__dirname, "../../connector/scripts/transport-fixture.mjs"), configFile], {
    stdio: ["ignore", "pipe", "pipe", "ipc"], env: { ...process.env, SHELL: "/bin/sh" },
  });
  let logs = "";
  child.stdout!.on("data", (chunk) => { logs += chunk.toString(); });
  child.stderr!.on("data", (chunk) => { logs += chunk.toString(); });
  try {
    await expect.poll(() => { if (child.exitCode !== null) throw new Error(`Terminal fixture exited: ${logs}`); return logs.includes("transport-fixture-ready"); }).toBe(true);
    if (process.env.OVERTCHAT_TERMINAL_DESKTOP_E2E === "1") {
      const appData = path.join(directory, "desktop-profile");
      await mkdir(path.join(appData, "overtchat-dev"), { recursive: true });
      await writeFile(path.join(appData, "overtchat-dev/settings.json"), JSON.stringify({ serverOrigin: testInfo.project.use.baseURL }));
      const wrapper = path.join(directory, "desktop-main.mjs");
      const main = pathToFileURL(path.resolve(__dirname, "../../desktop/out/main/index.js")).href;
      await writeFile(wrapper, `import { app } from "electron";\napp.setPath("appData", ${JSON.stringify(appData)});\nawait import(${JSON.stringify(main)});\n`);
      const requireDesktop = createRequire(path.resolve(__dirname, "../../desktop/package.json"));
      desktop = await _electron.launch({ executablePath: requireDesktop("electron"), args: [wrapper], chromiumSandbox: true });
      savedClipboard = await desktop.evaluate(({ clipboard }) => clipboard.readText());
      page = await desktop.firstWindow();
      await page.context().addInitScript(() => localStorage.setItem("overtchat_two_factor_prompted", "e2e"));
      await page.goto("overtchat://app/#/login");
      await page.reload();
      await page.locator("#email").fill("terminal-admin@overtchat-test.local");
      await page.locator("#password").fill("test-password-123");
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await expect(page.locator("#password")).toBeHidden();
    }
    page.setDefaultTimeout(10_000);
    await page.goto(desktop ? `overtchat://app/#/agents/${SESSION_ID}` : `/agents/${SESSION_ID}`);
    await page.getByRole("button", { name: "Open workspace terminal", exact: true }).click();
    const pane = page.getByRole("region", { name: "Workspace terminal" });
    await expect(pane.getByRole("status")).toHaveText("Connected", { timeout: 20_000 });
    const input = pane.locator(".xterm-helper-textarea");
    const output = () => pane.locator(".xterm-rows").innerText();
    const command = async (text: string) => {
      await input.focus();
      await page.keyboard.insertText(text);
      await page.keyboard.press("Enter");
    };
    if (windowsAlias) await expect.poll(output, { timeout: 20_000 }).toContain(`PS ${windowsCwd}>`);
    await expect(pane.getByText(windowsAlias || "This machine", { exact: true })).toBeVisible();
    const originalHeight = (await pane.boundingBox())!.height;
    await pane.getByRole("button", { name: "Expand terminal", exact: true }).click();
    await expect.poll(async () => (await pane.boundingBox())!.height).toBeGreaterThan(originalHeight);
    await pane.getByRole("button", { name: "Restore terminal size", exact: true }).click();
    await expect.poll(async () => (await pane.boundingBox())!.height).toBe(originalHeight);
    // Dragging the edge above the terminal resizes it; a double click restores it.
    const resizeHandle = page.getByRole("separator", { name: "Resize workspace terminal" });
    const edge = (await resizeHandle.boundingBox())!;
    await page.mouse.move(edge.x + edge.width / 2, edge.y + edge.height / 2);
    await page.mouse.down();
    await page.mouse.move(edge.x + edge.width / 2, edge.y + edge.height / 2 - 80, { steps: 4 });
    await page.mouse.up();
    await expect.poll(async () => (await pane.boundingBox())!.height).toBeGreaterThan(originalHeight + 60);
    await resizeHandle.dblclick();
    await expect.poll(async () => (await pane.boundingBox())!.height).toBe(originalHeight);
    await command(windowsAlias
      ? "Write-Output ('polish-'+'needle one'); Write-Output ('polish-'+'needle two'); Write-Output 'https://example.com/overtchat-terminal'"
      : "printf 'polish-%s one\\npolish-%s two\\nhttps://example.com/overtchat-terminal\\n' needle needle");
    await expect.poll(output).toContain("polish-needle two");
    await command(windowsAlias ? "Write-Host ('COLOR_'+'CHECK') -ForegroundColor Red" : "printf '\\033[31mCOLOR_%s\\033[0m\\n' CHECK");
    await expect.poll(output).toContain("COLOR_CHECK");
    const composer = page.getByPlaceholder("Message Codex or type / for commands");
    await composer.fill("Please explain this:");
    await pane.getByRole("button", { name: "Find in terminal", exact: true }).click();
    const search = pane.getByRole("textbox", { name: "Find terminal output" });
    await expect(search).toBeFocused();
    await search.fill("polish-needle");
    await expect(pane.getByText("1 / 2", { exact: true })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("workspace-terminal-search.png"), animations: "disabled" });
    await search.press("Enter");
    await expect(pane.getByText("2 / 2", { exact: true })).toBeVisible();
    await search.press("Shift+Enter");
    await expect(pane.getByText("1 / 2", { exact: true })).toBeVisible();
    await search.fill("POLISH-NEEDLE");
    await pane.getByRole("button", { name: "Match case", exact: true }).click();
    await expect(pane.getByText("No matches", { exact: true })).toBeVisible();
    await pane.getByRole("button", { name: "Match case", exact: true }).click();
    await search.press("Escape");
    await expect(search).toBeHidden();
    await expect(input).toBeFocused();
    const findShortcut = await page.evaluate(() => /Mac|iPhone|iPad/.test(navigator.platform) ? "Meta+f" : "Control+Shift+f");
    await page.keyboard.press(findShortcut);
    await expect(search).toBeFocused();
    await search.fill("polish-needle");
    // Search selects the actual terminal text; the menu must preserve that selection.
    await expect(pane.getByText("1 / 2", { exact: true })).toBeVisible();
    await pane.getByRole("button", { name: "Terminal actions", exact: true }).click();
    await expect(page.getByRole("menuitem", { name: "Add to chat", exact: true })).toBeEnabled();
    await page.getByRole("menuitem", { name: "Add to chat", exact: true }).click();
    await expect(composer).toHaveValue("Please explain this:\n\nTerminal output:\n> polish-needle\n\n");
    await expect(composer).toBeFocused();
    await pane.getByRole("button", { name: "Close terminal search" }).click();
    await pane.locator(".xterm-screen").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Select all", exact: true }).click();
    await pane.locator(".xterm-screen").click({ button: "right" });
    await expect(page.getByRole("menuitem", { name: "Copy selection", exact: true })).toBeEnabled();
    if (!desktop) await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.getByRole("menuitem", { name: "Copy selection", exact: true }).click();
    await expect.poll(() => desktop ? desktop.evaluate(({ clipboard }) => clipboard.readText()) : page.evaluate(() => navigator.clipboard.readText())).toContain("polish-needle");
    const pasteCommand = windowsAlias ? "Write-Output ('__'+'MENU_PASTE__')" : "printf '__%s__\\n' MENU_PASTE";
    if (desktop) await desktop.evaluate(({ clipboard }, text) => clipboard.writeText(text), pasteCommand);
    else await page.evaluate((text) => navigator.clipboard.writeText(text), pasteCommand);
    await pane.locator(".xterm-screen").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Paste", exact: true }).click();
    await expect(input).toBeFocused();
    await expect.poll(output).toContain("MENU_PASTE");
    await page.keyboard.press("Enter");
    await expect.poll(output).toContain("__MENU_PASTE__");
    // Inspect link activation without opening an external page in the test.
    await page.evaluate(() => { window.open = ((url: string) => { (window as unknown as { terminalOpenedUrl: string }).terminalOpenedUrl = url; return null; }) as typeof window.open; });
    const urlRow = pane.locator(".xterm-rows > div").filter({ hasText: "https://example.com/overtchat-terminal" }).last();
    const urlBounds = (await urlRow.boundingBox())!;
    await page.mouse.move(urlBounds.x + 40, urlBounds.y + urlBounds.height / 2);
    await expect(pane.locator(".xterm-screen")).toHaveClass(/xterm-cursor-pointer/);
    await page.mouse.click(urlBounds.x + 40, urlBounds.y + urlBounds.height / 2);
    await expect.poll(() => page.evaluate(() => (window as unknown as { terminalOpenedUrl?: string }).terminalOpenedUrl)).toBe("https://example.com/overtchat-terminal");
    const colorText = pane.locator(".xterm-rows span").filter({ hasText: /^COLOR_CHECK$/ }).last();
    const lightColor = await colorText.evaluate((element) => getComputedStyle(element).color);
    await page.screenshot({ path: testInfo.outputPath("workspace-terminal-polish-light.png"), animations: "disabled" });
    await page.evaluate(() => { document.documentElement.classList.remove("light"); document.documentElement.classList.add("dark"); });
    await expect.poll(() => colorText.evaluate((element) => getComputedStyle(element).color)).not.toBe(lightColor);
    await page.screenshot({ path: testInfo.outputPath("workspace-terminal-polish-dark.png"), animations: "disabled" });
    await page.evaluate(() => { document.documentElement.classList.remove("dark"); document.documentElement.classList.add("light"); });
    await composer.fill("");
    if (windowsAlias) {
      await expect.poll(output, { timeout: 20_000 }).toContain(`PS ${windowsCwd}>`);
      await command("$env:TERMINAL_SAVED='retained'; Write-Output ('__'+'READY__')");
      await expect.poll(output).toContain("__READY__");
      await command("Write-Output ('__'+'café 日本語 雪__')");
      await expect.poll(output).toContain("__café 日本語 雪__");
      await page.getByRole("button", { name: "Close terminal panel", exact: true }).click();
      await expect(pane).toBeHidden();
      await page.getByRole("button", { name: "Open workspace terminal", exact: true }).click();
      await expect(pane.getByRole("status")).toHaveText("Connected");
      await command("Write-Output ('__'+$env:TERMINAL_SAVED+'__')");
      await expect.poll(output).toContain("__retained__");
      const separator = page.getByRole("separator", { name: "Resize workspace terminal" });
      await separator.focus();
      await page.keyboard.press("ArrowUp");
      await command("Write-Output ('__'+'RESIZED_'+$Host.UI.RawUI.WindowSize.Height+'__')");
      await expect.poll(output).toMatch(/__RESIZED_\d+__/);
      await command("Write-Output ('__'+'SLEEPING__'); Start-Sleep -Seconds 30");
      await expect.poll(output).toContain("__SLEEPING__");
      await page.keyboard.press("Control+c");
      await expect.poll(async () => (await output()).trimEnd()).toMatch(/PS .+>$/);
      await command("Write-Output ('x'*65536); Write-Output ('__'+'BURST_DONE__')");
      await expect.poll(output, { timeout: 20_000 }).toContain("__BURST_DONE__");
      child.send({ type: "disconnect-terminal" });
      await expect(pane.getByRole("status")).toHaveText("Reconnecting…", { timeout: 5000 });
      await expect(pane.getByRole("status")).toHaveText("Connected", { timeout: 15_000 });
      await page.reload();
      await expect(pane.getByRole("status")).toHaveText("Connected", { timeout: 15_000 });
      await command("Write-Output ('__'+$env:TERMINAL_SAVED+'_AFTER_RELOAD__')");
      await expect.poll(output).toContain("__retained_AFTER_RELOAD__");
      await page.screenshot({ path: testInfo.outputPath("workspace-terminal-windows.png") });
      await pane.getByRole("button", { name: "Terminal actions", exact: true }).click();
      await page.getByRole("menuitem", { name: "Stop terminal", exact: true }).click();
      await expect(pane.getByRole("status")).toContainText("Exited");
      await page.getByRole("button", { name: "Restart terminal", exact: true }).click();
      await expect(pane.getByRole("status")).toHaveText("Connected");
      await expect.poll(output, { timeout: 20_000 }).toContain(`PS ${windowsCwd}>`);
      await command("if (!$env:TERMINAL_SAVED) { Write-Output ('__'+'RESTARTED__') }");
      await expect.poll(output).toContain("__RESTARTED__");
      return;
    }
    await command("export TERMINAL_SAVED=retained; printf '__%s__\\n' READY");
    await expect.poll(output).toContain("__READY__");
    await page.getByRole("button", { name: "Close terminal panel", exact: true }).click();
    await expect(pane).toBeHidden();
    await page.getByRole("button", { name: "Open workspace terminal", exact: true }).click();
    await expect(pane.getByRole("status")).toHaveText("Connected");
    await command("printf '__%s__\\n' \"$TERMINAL_SAVED\"");
    await expect.poll(output).toContain("__retained__");
    await command("stty -icanon -echo; printf '__%s__\\n' LATENCY_READY; cat");
    await expect.poll(output).toContain("__LATENCY_READY__");
    const latency: number[] = [];
    for (const character of "abcdefghijklmnopqrst") {
      const marker = `~${character}`;
      await page.evaluate((marker) => {
        const rows = document.querySelector(".xterm-rows")!;
        const start = performance.now();
        const state = window as typeof window & { terminalLatency?: Promise<number> };
        state.terminalLatency = new Promise((resolve) => {
          const observer = new MutationObserver(() => {
            if (!rows.textContent?.includes(marker)) return;
            observer.disconnect();
            resolve(performance.now() - start);
          });
          observer.observe(rows, { childList: true, characterData: true, subtree: true });
        });
      }, marker);
      await page.keyboard.type(marker);
      latency.push(await page.evaluate(() => (window as typeof window & { terminalLatency: Promise<number> }).terminalLatency));
    }
    latency.sort((a, b) => a - b);
    await testInfo.attach("terminal-local-input-to-render-latency.json", {
      body: JSON.stringify({ client: desktop ? "electron" : "chromium", samples: latency, medianMs: latency[10], p95Ms: latency[18], agentTrafficBytesPerSecond: 1_310_720 }),
      contentType: "application/json",
    });
    expect(latency[18]).toBeLessThan(500);
    await page.keyboard.press("Control+c");
    await command("stty sane");
    await command("head -c 1048576 /dev/zero | tr '\\0' x; printf '\\n__%s__\\n' BURST_DONE");
    await expect.poll(output, { timeout: 20_000 }).toContain("__BURST_DONE__");
    await expect(pane.getByRole("status")).toHaveText("Connected");
    const separator = page.getByRole("separator", { name: "Resize workspace terminal" });
    await separator.focus();
    await page.keyboard.press("ArrowUp");
    await command("stty size; printf '__%s__\\n' RESIZED");
    await expect.poll(output).toContain("__RESIZED__");
    child.send({ type: "disconnect-terminal" });
    await expect(pane.getByRole("status")).toHaveText("Reconnecting…", { timeout: 5000 });
    await expect(pane.getByRole("status")).toHaveText("Connected", { timeout: 15_000 });
    await command("printf '__%s__\\n' \"$TERMINAL_SAVED\"");
    await expect.poll(output).toContain("__retained__");
    await page.reload();
    await expect(pane.getByRole("status")).toHaveText("Connected", { timeout: 15_000 });
    await command("printf '__%s__\\n' \"$TERMINAL_SAVED\"");
    await expect.poll(output).toContain("__retained__");
    await page.screenshot({ path: testInfo.outputPath("workspace-terminal.png") });
    await pane.getByRole("button", { name: "Terminal actions", exact: true }).click();
    await page.getByRole("menuitem", { name: "Stop terminal", exact: true }).click();
    await expect(pane.getByRole("status")).toContainText("Exited");
    await page.getByRole("button", { name: "Restart terminal", exact: true }).click();
    await expect(pane.getByRole("status")).toHaveText("Connected");
    await command("printf '__%s__\\n' RESTARTED");
    await expect.poll(output).toContain("__RESTARTED__");
    await command("vi -u NONE -n terminal-edit.txt");
    await expect.poll(output).toContain("terminal-edit.txt");
    await page.keyboard.press("i");
    await page.keyboard.insertText("terminal café 日本語");
    await expect.poll(output).toContain("terminal café 日本語");
    child.send({ type: "disconnect-terminal" });
    await expect(pane.getByRole("status")).toHaveText("Reconnecting…", { timeout: 5000 });
    await expect(pane.getByRole("status")).toHaveText("Connected", { timeout: 15_000 });
    await expect.poll(output).toContain("terminal café 日本語");
    await page.keyboard.press("Escape");
    await page.keyboard.type(":wq");
    await page.keyboard.press("Enter");
    await command("cat terminal-edit.txt; printf '__%s__\\n' EDITOR_DONE");
    await expect.poll(output).toContain("__EDITOR_DONE__");
    expect(await readFile(path.join(directory, "terminal-edit.txt"), "utf8")).toBe("terminal café 日本語\n");
  } finally {
    if (desktop && savedClipboard !== undefined) await desktop.evaluate(({ clipboard }, text) => clipboard.writeText(text), savedClipboard);
    await desktop?.close();
    child.kill("SIGTERM");
    await new Promise<void>((resolve) => { if (child.exitCode !== null) resolve(); else child.once("exit", () => resolve()); });
    await rm(directory, { recursive: true, force: true });
  }
});
