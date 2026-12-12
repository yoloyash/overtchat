import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawn, type ChildProcess } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import type { AgentRuntimeSnapshot } from "@overtchat/agent-bridge";
import { groupAgentsByWorkspace } from "./helpers/agent-attention";
import {
  openE2eDatabase,
  resetE2eDatabase,
  setupUrl,
} from "./helpers/database";

const SESSION_ID = "find-session";
const TURNS = 35;
// Taller than a folded prompt, with the phrase on its last line.
const LONG_PROMPT = [
  ...Array.from({ length: 30 }, (_, line) => `Long prompt line ${line}`),
  "and the needle at its end",
].join("\n");

test.beforeEach(resetE2eDatabase);
test.beforeEach(({ page }) => groupAgentsByWorkspace(page));

/**
 * A settled session of 35 turns, of which a client first loads the last ten.
 * One loaded reply holds two formulas and two prices. "needle" occurs six times: in a prompt and twice in a reply that are not
 * loaded, and, among the loaded turns, in progress text behind a turn fold, at
 * the end of a long folded prompt, and in a reply's inline code.
 */
function transcript(): unknown[] {
  return Array.from({ length: TURNS }, (_, turn) => {
    const prompt = (content: string) => ({
      id: `user-${turn}`,
      role: "user",
      content,
      overtchatTurnId: `turn-${turn}`,
      timestamp: turn * 10,
    });
    const reply = (text: string, id = `answer-${turn}`, offset = 5) => ({
      id,
      role: "assistant",
      content: [{ type: "text", text }],
      overtchatTurnId: `turn-${turn}`,
      timestamp: turn * 10 + offset,
    });
    if (turn === 3) {
      return [prompt("Prompt 3 asks where the Needle went"), reply("Answer 3")];
    }
    if (turn === 12) {
      return [
        prompt("Prompt 12"),
        reply("Answer 12 has a **needle** in bold.\n\n- and a needle in a list"),
      ];
    }
    if (turn === 28) {
      return [
        prompt("Prompt 28"),
        reply("Progress 28: looking for the needle", "progress-28", 1),
        {
          id: "tool-28",
          role: "assistant",
          content: [
            {
              type: "toolCall",
              id: "tool-28",
              name: "bash",
              arguments: { command: "ls" },
            },
          ],
          overtchatTurnId: "turn-28",
          timestamp: 282,
        },
        {
          role: "toolResult",
          toolCallId: "tool-28",
          content: "ok",
          overtchatTurnId: "turn-28",
          timestamp: 283,
        },
        reply("Answer 28"),
      ];
    }
    if (turn === 31) return [prompt(LONG_PROMPT), reply("Answer 31")];
    if (turn === 32) {
      return [
        prompt("Prompt 32"),
        reply(
          "Answer 32 scales by $1/\\sqrt{d_k}$, which costs $5 or $10.\n\n\\[\\frac{a}{b}\\]",
        ),
      ];
    }
    if (turn === 33) {
      return [prompt("Prompt 33"), reply("Answer 33 runs `needle --version`.")];
    }
    return [prompt(`Prompt ${turn}`), reply(`Answer ${turn}`)];
  }).flat();
}

function snapshot(): AgentRuntimeSnapshot {
  return {
    sessionId: SESSION_ID,
    provider: "codex",
    capabilities: { steer: true },
    status: "idle",
    activeTurn: null,
    state: { isStreaming: false, sessionName: "Find session" },
    messages: transcript(),
    models: [],
    commands: [],
    queuedMessages: [],
    stats: {
      sessionFile: null,
      sessionId: "native-session",
      userMessages: TURNS,
      assistantMessages: TURNS,
      toolCalls: 1,
      toolResults: 1,
      totalMessages: TURNS * 2 + 3,
      tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
      cost: 0,
    },
  };
}

function seedAgentSession(tokenSecret: string) {
  const db = openE2eDatabase();
  try {
    const admin = db.prepare("SELECT id FROM user LIMIT 1").get() as
      | { id: string }
      | undefined;
    if (!admin) throw new Error("Expected the administrator to exist.");
    db.prepare(`
      INSERT INTO host_connectors (id, user_id, name, token_hash)
      VALUES ('connector', ?, 'Find test connector', ?)
    `).run(
      admin.id,
      createHash("sha256").update(tokenSecret).digest("base64url"),
    );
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
      VALUES ('workspace', 'connection', '/tmp/find-test', 'Find test')
    `).run();
    db.prepare(`
      INSERT INTO agent_sessions (
        id, workspace_id, provider_session_id, provider_session_path,
        name, first_message, message_count
      ) VALUES (?, 'workspace', 'native-session', '/tmp/find-test.jsonl',
        'Find session', 'Prompt 0', ?)
    `).run(SESSION_ID, TURNS * 2 + 3);
  } finally {
    db.close();
  }
}

/** Runs a real connector over the seeded transcript until the test ends. */
async function withConnector(
  page: Page,
  baseURL: string,
  run: () => Promise<void>,
) {
  await page.goto(await setupUrl());
  await page.locator("#name").fill("Find E2E Admin");
  await page.locator("#email").fill("find-admin@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/");
  const secret = "local-find-fixture-token";
  seedAgentSession(secret);
  const directory = await mkdtemp(path.join(os.tmpdir(), "overtchat-find-e2e-"));
  let fixture: ChildProcess | undefined;
  try {
    const configFile = path.join(directory, "fixture.json");
    await writeFile(
      configFile,
      JSON.stringify({
        snapshot: snapshot(),
        directory,
        connectorId: "connector",
        token: `oct_connector.${secret}`,
        serverUrl: baseURL,
        // No scripted provider events, and no transport backlog to drain.
        eventBatches: {},
      }),
    );
    fixture = spawn(
      process.execPath,
      [
        "--import",
        "tsx",
        path.resolve(__dirname, "../../connector/scripts/transport-fixture.mjs"),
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
          if (fixture!.exitCode !== null) {
            throw new Error(`Connector fixture exited: ${output}`);
          }
          return output.includes("transport-fixture-ready");
        },
        { timeout: 45_000 },
      )
      .toBe(true);
    await page.goto(`/agents/${SESSION_ID}`);
    await expect(page.getByText("Answer 34", { exact: true })).toBeVisible();
    await expect(page.getByText("Prompt 24", { exact: true })).toHaveCount(0);
    await run();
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
}

/**
 * The selected match: its text, the transcript row it is in, what precedes it
 * there, and whether it can be seen, which a fold or a scrolled-away row would prevent.
 */
function activeMatch(page: Page) {
  return page.evaluate(() => {
    const highlight = CSS.highlights.get("chat-find-active");
    const range = highlight ? ([...highlight][0] as Range | undefined) : undefined;
    if (!range) return null;
    const row = range.startContainer.parentElement?.closest(
      "[data-agent-find-row]",
    );
    if (!row) return null;
    const rect = range.getBoundingClientRect();
    let visible = rect.width > 0 && !row.closest("[inert]");
    for (
      let element = range.startContainer.parentElement;
      element && visible;
      element = element.parentElement
    ) {
      const style = getComputedStyle(element);
      if (style.overflowX === "visible" && style.overflowY === "visible") continue;
      const box = element.getBoundingClientRect();
      visible =
        rect.top >= box.top &&
        rect.bottom <= box.bottom &&
        rect.left >= box.left &&
        rect.right <= box.right;
    }
    const lead = document.createRange();
    lead.setStart(row, 0);
    lead.setEnd(range.startContainer, range.startOffset);
    return {
      text: range.toString(),
      row: (row.textContent ?? "").replace(/\s+/g, " ").slice(0, 40),
      // The words before the match, which tell a row's occurrences apart.
      lead: lead.toString().replace(/\s+/g, " ").slice(-16),
      visible,
    };
  });
}

function highlightCount(page: Page) {
  return page.evaluate(
    () =>
      (CSS.highlights.get("chat-find")?.size ?? 0) +
      (CSS.highlights.get("chat-find-active")?.size ?? 0),
  );
}

test("find in an agent session steps from loaded messages into older history", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  await withConnector(page, String(testInfo.project.use.baseURL), async () => {
    const work = page.getByTestId("agent-work-summary");
    await expect(work).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByText("Progress 28", { exact: false })).toHaveCount(0);

    await page.keyboard.press("ControlOrMeta+f");
    const input = page.getByRole("textbox", { name: "Find in session" });
    await expect(input).toBeFocused();
    const findBar = page.getByRole("search");

    // Every match in the session counts, though only ten turns are loaded.
    // The reader is at the newest message, so the newest match is selected.
    await input.fill("needle");
    await expect(findBar.getByText("6/6")).toBeVisible();
    await expect.poll(() => activeMatch(page)).toMatchObject({
      text: "needle",
      row: expect.stringContaining("Answer 33"),
      visible: true,
    });
    await expect(page.getByText("Prompt 24", { exact: true })).toHaveCount(0);

    // A match under a long prompt's fold opens the prompt.
    await input.press("Shift+Enter");
    await expect(findBar.getByText("5/6")).toBeVisible();
    await expect.poll(() => activeMatch(page)).toMatchObject({
      text: "needle",
      row: expect.stringContaining("Long prompt line 0"),
      visible: true,
    });
    // The prompt opened for the match; the reader can still fold it again.
    await page.getByRole("button", { name: "Show less", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Show more", exact: true }),
    ).toBeVisible();

    // A match in the work a finished turn folded away opens the fold.
    await page.keyboard.press("ControlOrMeta+Shift+g");
    await expect(findBar.getByText("4/6")).toBeVisible();
    await expect(work).toHaveAttribute("aria-expanded", "true");
    await expect.poll(() => activeMatch(page)).toMatchObject({
      text: "needle",
      row: expect.stringContaining("Progress 28"),
      visible: true,
    });

    // The next match back is not loaded: history loads up to it and no
    // further, and the count the connector estimated holds once rendered.
    await input.press("Shift+Enter");
    await expect(findBar.getByText("3/6")).toBeVisible();
    await expect.poll(() => activeMatch(page)).toMatchObject({
      text: "needle",
      row: expect.stringContaining("Answer 12"),
      lead: expect.stringContaining("and a "),
      visible: true,
    });
    await expect(page.getByText("Prompt 5", { exact: true })).toHaveCount(1);
    await expect(page.getByText("Prompt 4", { exact: true })).toHaveCount(0);

    await input.press("Shift+Enter");
    await expect(findBar.getByText("2/6")).toBeVisible();
    await expect.poll(() => activeMatch(page)).toMatchObject({
      text: "needle",
      row: expect.stringContaining("Answer 12 has a needle in bold"),
      lead: "Answer 12 has a ",
      visible: true,
    });

    await input.press("Shift+Enter");
    await expect(findBar.getByText("1/6")).toBeVisible();
    await expect.poll(() => activeMatch(page)).toMatchObject({
      text: "Needle",
      row: expect.stringContaining("Prompt 3 asks where the Needle went"),
      visible: true,
    });
    await expect(page.getByText("Prompt 0", { exact: true })).toHaveCount(1);

    // Both ends wrap around.
    await input.press("Shift+Enter");
    await expect(findBar.getByText("6/6")).toBeVisible();
    await expect.poll(() => activeMatch(page)).toMatchObject({
      row: expect.stringContaining("Answer 33"),
      visible: true,
    });
    await input.press("Enter");
    await expect(findBar.getByText("1/6")).toBeVisible();
    await expect.poll(() => activeMatch(page)).toMatchObject({
      row: expect.stringContaining("Prompt 3 asks"),
      visible: true,
    });
    expect(await highlightCount(page)).toBe(6);

    // A prompt the reader folded again opens for the next match inside it.
    await input.fill("prompt line 2");
    await expect(findBar.getByText("1/11")).toBeVisible();
    await page.getByRole("button", { name: "Show less", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Show more", exact: true }),
    ).toBeVisible();
    await input.press("Enter");
    await expect(findBar.getByText("2/11")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Show less", exact: true }),
    ).toBeVisible();
    await expect.poll(() => activeMatch(page)).toMatchObject({
      text: "prompt line 2",
      row: expect.stringContaining("Long prompt line 0"),
      visible: true,
    });

    await input.fill("no such phrase");
    await expect(findBar.getByText("No results")).toBeVisible();
    await expect.poll(() => activeMatch(page)).toBeNull();

    await input.press("Escape");
    await expect(findBar).toHaveCount(0);
    expect(await page.evaluate(() => CSS.highlights.has("chat-find"))).toBe(false);
  });
});

test("find in an agent session reaches matches that are only in older history", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  await withConnector(page, String(testInfo.project.use.baseURL), async () => {
    await page.keyboard.press("ControlOrMeta+f");
    const input = page.getByRole("textbox", { name: "Find in session" });
    const findBar = page.getByRole("search");

    // Nothing loaded holds the phrase, so find goes to the newest older match.
    await input.fill("in bold");
    await expect(findBar.getByText("1/1")).toBeVisible();
    await expect.poll(() => activeMatch(page)).toMatchObject({
      text: "in bold",
      row: expect.stringContaining("Answer 12"),
      visible: true,
    });
    await expect(page.getByText("Prompt 4", { exact: true })).toHaveCount(0);

    // Stepping forward past the newest match wraps to the oldest, which loads
    // the rest of the session.
    await input.fill("needle");
    await expect(findBar.getByText("2/6")).toBeVisible();
    for (const position of ["3/6", "4/6", "5/6", "6/6"]) {
      await input.press("Enter");
      await expect(findBar.getByText(position)).toBeVisible();
    }
    await expect(page.getByText("Prompt 4", { exact: true })).toHaveCount(0);
    await input.press("Enter");
    await expect(findBar.getByText("1/6")).toBeVisible();
    await expect.poll(() => activeMatch(page)).toMatchObject({
      text: "Needle",
      row: expect.stringContaining("Prompt 3 asks"),
      visible: true,
    });
    await expect(page.getByText("Prompt 0", { exact: true })).toHaveCount(1);
  });
});

test("find in an agent session covers loaded messages when the connector cannot search", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  await page.route("**/api/agent-sessions/*/search?*", (route) =>
    route.fulfill({ json: { search: null } }),
  );
  await withConnector(page, String(testInfo.project.use.baseURL), async () => {
    await page.keyboard.press("ControlOrMeta+f");
    const input = page.getByRole("textbox", { name: "Find in session" });
    const findBar = page.getByRole("search");
    await input.fill("needle");
    await expect(findBar.getByText("3/3")).toBeVisible();
    await expect(findBar.getByRole("status")).toHaveText(
      "Only loaded messages are searched. Update the Host Connector on this machine to search the whole session.",
    );

    // Stepping back past the first loaded match wraps instead of loading.
    await input.press("Shift+Enter");
    await input.press("Shift+Enter");
    await expect(findBar.getByText("1/3")).toBeVisible();
    await input.press("Shift+Enter");
    await expect(findBar.getByText("3/3")).toBeVisible();
    await expect(page.getByText("Prompt 24", { exact: true })).toHaveCount(0);

    // Older messages are searched as they are loaded by hand.
    await page
      .getByRole("button", { name: "Load older messages", exact: true })
      .click();
    await expect(page.getByText("Prompt 15", { exact: true })).toHaveCount(1);
    await expect(findBar.getByText("3/3")).toBeVisible();
    await page
      .getByRole("button", { name: "Load older messages", exact: true })
      .click();
    await expect(page.getByText("Prompt 5", { exact: true })).toHaveCount(1);
    await page
      .getByRole("button", { name: "Load older messages", exact: true })
      .click();
    await expect(page.getByText("Prompt 0", { exact: true })).toHaveCount(1);
    await expect(findBar.getByText("6/6")).toBeVisible();
  });
});

test("an agent's reply draws its formulas, and find leaves their source out", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  await withConnector(page, String(testInfo.project.use.baseURL), async () => {
    const reply = page
      .locator("[data-agent-find-row]")
      .filter({ hasText: "Answer 32" });
    await expect(reply.locator(".katex")).toHaveCount(2);
    await expect(reply.locator(".katex-display")).toHaveCount(1);
    await expect(
      reply.locator('annotation[encoding="application/x-tex"]'),
    ).toHaveText(["1/\\sqrt{d_k}", "\\frac{a}{b}"]);
    // Prices beside a formula stay text.
    await expect(reply).toContainText("which costs $5 or $10.");

    await page.keyboard.press("ControlOrMeta+f");
    const input = page.getByRole("textbox", { name: "Find in session" });
    const findBar = page.getByRole("search");
    await input.fill("costs $5");
    await expect(findBar.getByText("1/1")).toBeVisible();
    await input.fill("sqrt");
    await expect(findBar.getByText("No results")).toBeVisible();
  });
});
