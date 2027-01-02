import { expect, test, type Page } from "@playwright/test";
import { agentAttentionFixture, setupAgentAttention } from "./helpers/agent-attention";
import { resetE2eDatabase, setupUrl } from "./helpers/database";

test.beforeEach(resetE2eDatabase);

function sidebarView(page: Page) {
  return page.getByRole("group", { name: "Sidebar view" }).filter({ visible: true });
}

function section(page: Page, name: string) {
  return page.getByRole("region", { name, exact: true });
}

test("agents mode shows what each agent needs and tracks what was seen", async ({
  page,
}) => {
  const { reads } = await setupAgentAttention(page);

  // Chat mode keeps agents out of the chat list, but flags what needs you.
  await expect(sidebarView(page).getByRole("button", { name: "Chat" })).toHaveAttribute("aria-pressed", "true");
  const agentsToggle = sidebarView(page).getByRole("button", { name: "Agents, 2 need you" });
  await expect(agentsToggle).toBeVisible();
  await expect(page.getByRole("list", { name: "Agent workspaces", exact: true })).toHaveCount(0);

  // The Agents home starts a session with the most recently used setup.
  await agentsToggle.click();
  await page.waitForURL("**/agents/new?workspaceId=codex-app&provider=codex");
  await expect(sidebarView(page).getByRole("button", { name: "Agents" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("heading", { name: "New Codex session" })).toBeVisible();
  // Another machine opens with the folder and agent last used on it.
  const machine = page.getByRole("combobox", { name: "Machine" });
  await expect(machine).toContainText("This machine");
  await machine.click();
  await expect(page.getByRole("option")).toHaveCount(2);
  await page.getByRole("option", { name: "home-server" }).click();
  await page.waitForURL("**/agents/new?workspaceId=claude-api&provider=claude");
  await expect(page.getByRole("heading", { name: "New Claude Code session" })).toBeVisible();
  // The folder list holds only that machine's folders; the agent stays.
  const workspace = page.getByRole("combobox", { name: "Workspace" });
  await expect(workspace).toContainText("api");
  await workspace.click();
  await expect(page.getByRole("option")).toHaveText(["api", "site", "Add workspace…"]);
  await page.getByRole("option", { name: "site" }).click();
  await page.waitForURL("**/agents/new?workspaceId=claude-site&provider=claude");
  // Back on this machine, the agent list holds the agents that have the folder,
  // then the rest the machine has; agents it lacks are shown but not offered.
  await machine.click();
  await page.getByRole("option", { name: "This machine" }).click();
  await page.waitForURL("**/agents/new?workspaceId=codex-app&provider=codex");
  await workspace.click();
  await page.getByRole("option", { name: "site" }).click();
  await page.waitForURL("**/agents/new?workspaceId=codex-site&provider=codex");
  const agent = page.getByRole("combobox", { name: "Agent" });
  await expect(agent).toContainText("Codex");
  await agent.click();
  await expect(page.getByRole("option")).toHaveText([
    "Codex",
    "Oh My Pi",
    "Claude Code",
    "HermesNot detected",
    "OpenCodeNot detected",
    "PiNot detected",
  ]);
  await expect(page.getByRole("option", { name: "Hermes" })).toBeDisabled();
  // An agent without a record of the folder starts from the folder's record.
  await page.getByRole("option", { name: "Claude Code" }).click();
  await page.waitForURL("**/agents/new?workspaceId=codex-site&provider=claude");
  await expect(page.getByRole("heading", { name: "New Claude Code session" })).toBeVisible();
  await expect(agent).toContainText("Claude Code");
  // The agent stays across folders the machine has it for.
  await workspace.click();
  await page.getByRole("option", { name: "app" }).click();
  await page.waitForURL("**/agents/new?workspaceId=codex-app&provider=claude");
  await workspace.click();
  await page.getByRole("option", { name: "site" }).click();
  await page.waitForURL("**/agents/new?workspaceId=codex-site&provider=claude");
  await agent.click();
  await page.getByRole("option", { name: "Oh My Pi" }).click();
  await page.waitForURL("**/agents/new?workspaceId=omp-site&provider=omp");
  await expect(page.getByRole("heading", { name: "New Oh My Pi session" })).toBeVisible();

  // Every session is listed once, filed by what it needs.
  const needsInput = section(page, "Needs input");
  await expect(needsInput.getByRole("link")).toHaveCount(1);
  await expect(needsInput.getByRole("link")).toHaveAccessibleName(
    /^Needs approval: Upgrade the parser \d+m Allow Bash · npm ci$/,
  );
  const failed = section(page, "Failed");
  await expect(failed.getByRole("link")).toHaveAccessibleName(
    /^Failed: Fix the flaky test \d+m app · This machine$/,
  );
  await expect(section(page, "Working").getByRole("link")).toHaveCount(1);
  await expect(section(page, "Working").getByRole("link")).toHaveAccessibleName(
    /^Working: Write the docs \d+m app · This machine$/,
  );
  const ready = section(page, "Ready to review");
  await expect(ready.getByRole("link")).toHaveAccessibleName(
    /^Finished: Add pagination \d+m api · home-server$/,
  );
  const done = section(page, "Done");
  await expect(done.getByRole("link")).toHaveAccessibleName(/^Old refactor \d+h api · home-server$/);
  const sectionOrder = await page
    .getByRole("complementary")
    .getByRole("region")
    .evaluateAll((regions) => regions.map((region) => region.getAttribute("aria-label")));
  expect(sectionOrder).toEqual(["Needs input", "Failed", "Ready to review", "Working", "Done"]);

  // A group folds from its header and stays folded.
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await expect(page.getByRole("button", { name: "Done", exact: true })).toHaveAttribute("aria-expanded", "false");
  await expect(done.getByRole("link")).toHaveCount(0);
  await page.reload();
  await expect(done.getByRole("link")).toHaveCount(0);
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await expect(done.getByRole("link")).toHaveCount(1);

  // Marking a finished session read files it under Done; unread brings it back.
  await ready.getByRole("link").hover();
  await ready.getByRole("button", { name: "Mark Add pagination as read" }).click();
  await expect(ready).toHaveCount(0);
  await expect(done.getByRole("link")).toHaveCount(2);
  expect(reads).toEqual([{ sessionId: "ready", read: true }]);
  await done.getByRole("link", { name: /^Old refactor/ }).hover();
  await done.getByRole("button", { name: "Mark Old refactor as unread" }).click();
  await expect(section(page, "Ready to review").getByRole("link")).toHaveAccessibleName(/^Finished: Old refactor /);
  expect(reads.at(-1)).toEqual({ sessionId: "seen", read: false });

  // The workspace grouping shows each session's state in its folder.
  await page.getByRole("button", { name: "Agent list options", exact: true }).click();
  await page.getByRole("menuitemradio", { name: "Workspace" }).click();
  await expect(needsInput).toHaveCount(0);
  await expect(page.getByRole("status", { name: "Finished in api" })).toBeVisible();
  await page.getByRole("button", { name: "Expand api" }).click();
  const tree = page.getByRole("list", { name: "Agent workspaces", exact: true });
  await expect(tree.getByRole("link", { name: /^Finished: Old refactor \d+h Claude Code$/ })).toBeVisible();
  await expect(tree.getByRole("link", { name: /^Add pagination / })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("list", { name: "Agent workspaces", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Agent list options", exact: true }).click();
  await page.getByRole("menuitemradio", { name: "Status" }).click();

  // Every finished session can be marked read at once.
  await page.getByRole("button", { name: "Agent list options", exact: true }).click();
  await page.getByRole("menuitem", { name: "Mark all as read" }).click();
  await expect(section(page, "Ready to review")).toHaveCount(0);
  expect(reads.at(-1)).toEqual({ sessionId: "seen", read: true });
  const listOptions = page.getByRole("button", { name: "Agent list options", exact: true });
  await listOptions.click();
  // The menu can open a moment after the click while the last one animates out;
  // Escape before then closes nothing and the open menu covers the sidebar.
  await expect(listOptions).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("menuitem", { name: "Mark all as read" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(listOptions).toHaveAttribute("aria-expanded", "false");

  // Opening a session with an unseen result marks it read.
  await failed.getByRole("link", { name: /Fix the flaky test/ }).click();
  await page.waitForURL("**/agents/failed");
  await expect.poll(() => reads.at(-1)).toEqual({ sessionId: "failed", read: true });
  await expect(section(page, "Failed")).toHaveCount(0);

  // Settings keep the current mode, and each mode returns to where it was left.
  await page.goto("/settings/general");
  await expect(sidebarView(page).getByRole("button", { name: "Agents" })).toHaveAttribute("aria-pressed", "true");
  await sidebarView(page).getByRole("button", { name: "Chat" }).click();
  await page.waitForURL((url) => url.pathname === "/");
  await expect(sidebarView(page).getByRole("button", { name: "Agents, 1 needs you" })).toBeVisible();
  await sidebarView(page).getByRole("button", { name: "Agents, 1 needs you" }).click();
  await page.waitForURL("**/agents/failed");
});

test("a right click on a session row offers its actions", async ({ page }) => {
  const connections = agentAttentionFixture();
  const { reads } = await setupAgentAttention(page, connections);
  const sessions = connections.flatMap((connection) =>
    connection.workspaces.flatMap((workspace) => workspace.sessions),
  );
  // Renaming goes to the session as a command; the list then carries the name.
  const commands: Array<{ sessionId: string; command: unknown }> = [];
  await page.context().route("**/api/agent-sessions/*", (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    const sessionId = new URL(route.request().url()).pathname.split("/").at(-1)!;
    const command = route.request().postDataJSON() as { type: string; name?: string };
    commands.push({ sessionId, command });
    const renamed = sessions.find((item) => item.id === sessionId);
    if (renamed && command.type === "set_session_name") renamed.name = command.name!;
    return route.fulfill({ json: { accepted: true } });
  });
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await sidebarView(page).getByRole("button", { name: /^Agents/ }).click();
  await page.waitForURL("**/agents/new?**");

  const menu = page.getByRole("menu", { name: "Session actions" });
  const done = section(page, "Done");
  await done.getByRole("link", { name: /^Old refactor/ }).click({ button: "right" });
  await expect(menu.getByRole("menuitem")).toHaveText([
    "Mark as unread",
    "Pin session",
    "Rename session",
    "New session in api",
    "Copy workspace path",
    "Copy session ID",
    "Open in new tab",
  ]);
  // The menu stays put and the page does not navigate.
  await expect(page).toHaveURL(/\/agents\/new\?/);
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);

  // A session without a finished turn has no read state to change.
  await section(page, "Working").getByRole("link").click({ button: "right" });
  await expect(menu.getByRole("menuitem").first()).toHaveText("Pin session");
  await expect(menu.getByRole("menuitem", { name: /^Mark as/ })).toHaveCount(0);
  await page.keyboard.press("Escape");

  // Read state changes as it does from the row's own button.
  await done.getByRole("link", { name: /^Old refactor/ }).click({ button: "right" });
  await menu.getByRole("menuitem", { name: "Mark as unread" }).click();
  const ready = section(page, "Ready to review");
  await expect(ready.getByRole("link", { name: /^Finished: Old refactor/ })).toBeVisible();
  expect(reads.at(-1)).toEqual({ sessionId: "seen", read: false });
  await ready.getByRole("link", { name: /Old refactor/ }).click({ button: "right" });
  await menu.getByRole("menuitem", { name: "Mark as read" }).click();
  await expect(done.getByRole("link", { name: /^Old refactor/ })).toBeVisible();
  expect(reads.at(-1)).toEqual({ sessionId: "seen", read: true });

  await done.getByRole("link", { name: /^Old refactor/ }).click({ button: "right" });
  await menu.getByRole("menuitem", { name: "Copy session ID" }).click();
  await expect(page.getByText("Session ID copied")).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe("native-seen");
  await done.getByRole("link", { name: /^Old refactor/ }).click({ button: "right" });
  await menu.getByRole("menuitem", { name: "Copy workspace path" }).click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe("/srv/api");

  // Renaming does not open the session.
  await done.getByRole("link", { name: /^Old refactor/ }).click({ button: "right" });
  await menu.getByRole("menuitem", { name: "Rename session" }).click();
  const rename = page.getByRole("dialog", { name: "Rename session" });
  await expect(rename.getByLabel("Name")).toHaveValue("Old refactor");
  await rename.getByLabel("Name").fill("Parser cleanup");
  await rename.getByRole("button", { name: "Save" }).click();
  await expect(rename).toHaveCount(0);
  expect(commands).toEqual([
    { sessionId: "seen", command: { type: "set_session_name", name: "Parser cleanup" } },
  ]);
  await expect(done.getByRole("link", { name: /^Parser cleanup/ })).toBeVisible();
  await expect(page).toHaveURL(/\/agents\/new\?/);

  // The link still opens elsewhere, which the browser's own menu no longer offers.
  await done.getByRole("link", { name: /^Parser cleanup/ }).click({ button: "right" });
  const opened = page.context().waitForEvent("page");
  await menu.getByRole("menuitem", { name: "Open in new tab" }).click();
  const tab = await opened;
  await tab.waitForURL("**/agents/seen");
  await tab.close();

  // History rows carry the same menu, and a new session starts in the row's
  // folder with the row's agent.
  await page.getByRole("link", { name: "History", exact: true }).click();
  await page.waitForURL((url) => url.pathname === "/agents/history");
  await page
    .getByRole("main")
    .getByRole("link")
    .filter({ hasText: "Parser cleanup" })
    .click({ button: "right" });
  await expect(menu.getByRole("menuitem")).toHaveCount(7);
  await menu.getByRole("menuitem", { name: "New session in api" }).click();
  await page.waitForURL("**/agents/new?workspaceId=claude-api&provider=claude");

  // The workspace grouping lists the same rows.
  await page.getByRole("button", { name: "Agent list options", exact: true }).click();
  await page.getByRole("menuitemradio", { name: "Workspace" }).click();
  await page.getByRole("button", { name: "Expand api" }).click();
  await page
    .getByRole("list", { name: "Agent workspaces", exact: true })
    .getByRole("link", { name: /^Parser cleanup/ })
    .click({ button: "right" });
  await expect(menu.getByRole("menuitem")).toHaveCount(7);
});

test("the Agents home explains how to start when no folder is connected", async ({
  page,
}) => {
  await page.context().route("**/api/agent-connections", (route) =>
    route.fulfill({ json: { connections: [] } }),
  );
  await page.goto(await setupUrl());
  await page.locator("#name").fill("Empty Agents Admin");
  await page.locator("#email").fill("empty-agents@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/");

  await sidebarView(page).getByRole("button", { name: "Agents" }).click();
  await page.waitForURL((url) => url.pathname === "/agents");
  await expect(page.getByRole("heading", { name: "Start an agent in a folder" })).toBeVisible();
  await page.getByRole("main").getByRole("link", { name: "Add workspace" }).click();
  await page.waitForURL("**/settings/connections?add=1");
});

test("a new session adds a folder from the workspace list and opens it", async ({
  page,
}) => {
  const connections = agentAttentionFixture();
  await setupAgentAttention(page, connections);
  await page.route("**/api/agent-connections/discover", (route) =>
    route.fulfill({
      json: {
        installations: [
          { provider: "claude", executable: "claude", version: "1", shellMode: "login" },
        ],
      },
    }),
  );
  await page.route("**/api/agent-connections/directories", (route) => {
    const { path } = route.request().postDataJSON() as { path?: string };
    return route.fulfill({
      json: {
        directory: path
          ? { path, parent: "/srv", directories: [] }
          : { path: "/srv", parent: "/", directories: [{ name: "docs", path: "/srv/docs" }] },
      },
    });
  });
  const added: unknown[] = [];
  await page.route("**/api/agent-workspaces", (route) => {
    added.push(route.request().postDataJSON());
    // The machine resolves the folder, here through a link, and that is what is stored.
    connections[2]!.workspaces.push({
      id: "claude-docs",
      name: "docs",
      path: "/data/docs",
      sessions: [],
    });
    return route.fulfill({
      status: 201,
      json: {
        result: { providers: 1, created: 1, refreshed: 0, failures: [], path: "/data/docs" },
      },
    });
  });

  await sidebarView(page).getByRole("button", { name: /^Agents/ }).click();
  await page.waitForURL("**/agents/new?workspaceId=codex-app&provider=codex");
  await page.getByRole("combobox", { name: "Machine" }).click();
  await page.getByRole("option", { name: "home-server" }).click();
  await page.waitForURL("**/agents/new?workspaceId=claude-api&provider=claude");

  // The list ends with adding a folder, which stays on the page.
  const workspace = page.getByRole("combobox", { name: "Workspace" });
  await workspace.click();
  await page.getByRole("option", { name: "Add workspace…" }).click();
  const dialog = page.getByRole("dialog", { name: "Add workspace" });
  await expect(dialog).toBeVisible();
  expect(new URL(page.url()).pathname).toBe("/agents/new");
  // It opens on the machine the session was going to start on.
  await expect(dialog.getByRole("radio", { name: "SSH host" })).toBeChecked();
  await expect(dialog.getByText("ssh home-server", { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "docs", exact: true }).click();
  await expect(dialog.getByTitle("/srv/docs", { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Add workspace", exact: true }).click();

  // The new session moves to the folder, with the agent it already had.
  await page.waitForURL("**/agents/new?workspaceId=claude-docs&provider=claude");
  await expect(dialog).toBeHidden();
  await expect(workspace).toContainText("docs");
  await expect(page.getByRole("heading", { name: "New Claude Code session" })).toBeVisible();
  expect(added).toEqual([
    {
      target: { connectorId: "connector", transport: "ssh", sshAlias: "home-server" },
      path: "/srv/docs",
      installations: [
        { provider: "claude", executable: "claude", version: "1", shellMode: "login" },
      ],
    },
  ]);

  // Opened again on this machine, the dialog starts there.
  await page.getByRole("combobox", { name: "Machine" }).click();
  await page.getByRole("option", { name: "This machine" }).click();
  await page.waitForURL("**/agents/new?workspaceId=codex-app&provider=codex");
  await workspace.click();
  await page.getByRole("option", { name: "Add workspace…" }).click();
  await expect(dialog.getByRole("radio", { name: "This machine" })).toBeChecked();
  // Closing it leaves the keyboard on the folder list it came from.
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(workspace).toBeFocused();
});

test("a long model list on a new session stays inside the viewport", async ({
  page,
}) => {
  await setupAgentAttention(page);
  await page.route("**/api/agent-workspaces/*/catalog?*", (route) =>
    route.fulfill({
      json: {
        provider: "codex",
        models: Array.from({ length: 20 }, (_, i) => ({
          provider: "codex",
          id: `model-${i}`,
          label: `Model ${i}`,
          isDefault: i === 0,
          api: "codex",
          baseUrl: "",
          reasoning: false,
          input: ["text"],
          contextWindow: null,
          maxTokens: null,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        })),
        modes: [],
      },
    }),
  );
  await page.goto("/agents/new?workspaceId=codex-app&provider=codex");
  const trigger = page.getByTestId("agent-model-effort-trigger");
  await trigger.click();
  const menu = page.getByRole("menu");
  await menu.getByRole("menuitem", { name: /^Model/ }).click();
  const last = menu.getByRole("menuitem", { name: /^Model 19/ });
  await expect(last).toBeVisible();
  await expect(menu).toBeInViewport({ ratio: 1 });
  await last.click();
  await expect(trigger).toContainText("Model 19");
});

test("history searches every session and filters by machine, folder and agent", async ({
  page,
}) => {
  await setupAgentAttention(page);
  await sidebarView(page).getByRole("button", { name: /^Agents/ }).click();
  await page.waitForURL("**/agents/new?**");
  await page.getByRole("link", { name: "History", exact: true }).click();
  await page.waitForURL((url) => url.pathname === "/agents/history");

  const results = page.getByRole("main").getByRole("link");
  await expect(page.getByRole("status").filter({ hasText: /sessions?$/ })).toHaveText("5 sessions");
  await expect(results.first()).toContainText("Upgrade the parser");
  await expect(page.getByRole("main").getByRole("region", { name: "Today" })).toBeVisible();

  await page.getByRole("searchbox", { name: "Search sessions" }).fill("cursor pagination");
  await expect(results).toHaveCount(1);
  await expect(results).toContainText("Add pagination");
  await expect(results).toContainText("Claude Code · api · home-server");
  await page.waitForURL((url) => url.searchParams.get("q") === "cursor pagination");
  // The row marks the words where it shows them: in the title and the last reply.
  await expect(results.locator("mark")).toHaveText(["pagination", "cursor", "pagination"]);

  // Misspelled words still find the session, and mark the words they meant.
  await page.getByRole("searchbox", { name: "Search sessions" }).fill("flakey tset");
  await expect(results).toHaveCount(1);
  await expect(results.locator("mark")).toHaveText(["flaky", "test"]);
  // So do a name's letters in order.
  await page.getByRole("searchbox", { name: "Search sessions" }).fill("parsr");
  await expect(results).toHaveCount(1);
  await expect(results.locator("mark")).toHaveText(["pars", "r"]);
  // A machine is one of a few fixed labels, found only as it is written.
  await page.getByRole("searchbox", { name: "Search sessions" }).fill("hmsrv");
  await expect(results).toHaveCount(0);
  await page.getByRole("searchbox", { name: "Search sessions" }).fill("home-server");
  await expect(results).toHaveCount(2);
  await expect(results.first().locator("mark")).toHaveText(["home-server"]);
  // Words found only in the first message bring it in place of the last reply.
  await page.getByRole("searchbox", { name: "Search sessions" }).fill("through");
  await expect(results).toHaveCount(1);
  await expect(results).toContainText("Page through /items with a cursor");
  await expect(results).not.toContainText("Added cursor pagination");
  await expect(results.locator("mark")).toHaveText(["through"]);
  // Searching leaves the list in date order under its date headings.
  await page.getByRole("searchbox", { name: "Search sessions" }).fill("the");
  await expect(results).toHaveCount(3);
  await expect(results.first()).toContainText("Upgrade the parser");
  await expect(page.getByRole("main").getByRole("region", { name: "Today" })).toBeVisible();

  await page.getByRole("searchbox", { name: "Search sessions" }).fill("");
  // Filters narrow in order: the machine, a folder on it, then an agent with sessions there.
  await page.getByRole("combobox", { name: "Machine" }).click();
  await page.getByRole("option", { name: "This machine" }).click();
  await expect(results).toHaveCount(3);
  await page.getByRole("combobox", { name: "Workspace" }).click();
  await expect(page.getByRole("option")).toHaveText(["All workspaces", "app"]);
  await page.getByRole("option", { name: "app" }).click();
  await expect(results).toHaveCount(3);
  await page.waitForURL(
    (url) =>
      url.searchParams.get("host") === "This machine" &&
      url.searchParams.get("workspace") === "app",
  );
  // Another machine drops the folder it does not have.
  await page.getByRole("combobox", { name: "Machine" }).click();
  await page.getByRole("option", { name: "home-server" }).click();
  await expect(results).toHaveCount(2);
  await expect(page.getByRole("combobox", { name: "Workspace" })).toContainText("All workspaces");
  await page.waitForURL(
    (url) => url.searchParams.get("host") === "home-server" && !url.searchParams.has("workspace"),
  );
  await page.getByRole("combobox", { name: "Agent" }).click();
  await expect(page.getByRole("option")).toHaveText(["All agents", "Claude Code"]);
  await page.getByRole("option", { name: "Claude Code" }).click();
  await expect(results).toHaveCount(2);
  await page.getByRole("searchbox", { name: "Search sessions" }).fill("npm ci");
  await expect(page.getByText("No sessions match.")).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(results).toHaveCount(5);
  await page.waitForURL((url) => [...url.searchParams.keys()].length === 0);

  // Filters live in the address, so a reload or a shared link keeps them.
  await page.goto("/agents/history?provider=claude&sort=created");
  await expect(results).toHaveCount(2);
  await expect(page.getByRole("combobox", { name: "Sort by" })).toHaveText(/Created/);
  await results.filter({ hasText: "Old refactor" }).click();
  await page.waitForURL("**/agents/seen");
});

test("Ctrl+K switches agent sessions in Agents mode and stays chat search in Chat mode", async ({
  page,
}) => {
  await setupAgentAttention(page);
  await sidebarView(page).getByRole("button", { name: /^Agents/ }).click();
  await page.waitForURL("**/agents/new?**");

  await page.keyboard.press("ControlOrMeta+k");
  const palette = page.getByRole("dialog", { name: "Search sessions" });
  const input = palette.getByPlaceholder("Search sessions…");
  await expect(input).toBeFocused();
  const rows = palette.locator("[data-row-id]");
  const sessions = palette.locator("[data-row-id^='session:']");
  const active = palette.locator("[data-active]");

  // With nothing typed: start a new one, or go back to one last active.
  await expect(active).toHaveText("New agent");
  await expect(sessions).toHaveCount(5);
  await expect(sessions.first()).toContainText("Upgrade the parser");
  await expect(sessions.first()).toContainText("Codex · app · This machine");
  await expect(palette.getByText("Today", { exact: true })).toBeVisible();

  // Typing lists what History would find, misspelled or not, with the words
  // marked. The first row is selected, so Enter opens it.
  await input.fill("flakey");
  await expect(sessions).toHaveCount(1);
  await expect(rows).toHaveCount(1);
  await expect(active).toContainText("Fix the flaky test");
  await expect(sessions.locator("mark")).toHaveText(["flaky"]);
  await input.press("Enter");
  await page.waitForURL("**/agents/failed");
  await expect(palette).toBeHidden();

  // The sidebar opens it too. The session on screen is not offered as
  // somewhere to go, until it is searched for.
  await page
    .getByRole("navigation", { name: "Agents" })
    .getByRole("button", { name: /^Search sessions/ })
    .click();
  await expect(input).toHaveValue("");
  await expect(active).toHaveText("New agent");
  await expect(sessions).toHaveCount(4);
  // Each opening starts on the first row, not on the row left selected.
  await input.press("ArrowDown");
  await expect(sessions.first()).toHaveAttribute("data-active", "");
  await input.press("Escape");
  await expect(palette).toBeHidden();
  await page.keyboard.press("ControlOrMeta+k");
  await expect(active).toHaveText("New agent");
  await expect(sessions.filter({ hasText: "Fix the flaky test" })).toHaveCount(0);
  await input.fill("the");
  await expect(sessions).toHaveCount(3);
  await expect(sessions.filter({ hasText: "Fix the flaky test" })).toHaveCount(1);

  // The arrow keys move through the rows and wrap.
  const order = await sessions.evaluateAll((elements) =>
    elements.map((element) => element.getAttribute("data-row-id") ?? ""),
  );
  await expect(active).toHaveAttribute("data-row-id", order[0]);
  await input.press("ArrowDown");
  await expect(active).toHaveAttribute("data-row-id", order[1]);
  await input.press("ArrowUp");
  await input.press("ArrowUp");
  await expect(active).toHaveAttribute("data-row-id", order[2]);
  // Typing on selects the first row again, so Enter opens the closest match.
  await input.fill("the p");
  await expect(sessions.first()).toHaveAttribute("data-active", "");
  await expect(sessions.first()).toContainText("Upgrade the parser");

  // A session found through its messages shows the line that holds the words.
  await input.fill("through");
  await expect(sessions).toHaveCount(1);
  await expect(sessions).toContainText("Add pagination");
  await expect(sessions).toContainText("Page through /items with a cursor");
  await expect(sessions.locator("mark")).toHaveText(["through"]);
  // One found by name does not.
  await input.fill("pagination");
  await expect(sessions).toHaveCount(1);
  await expect(sessions).not.toContainText("Page through");
  await expect(sessions.locator("mark")).toHaveText(["pagination"]);

  await input.fill("zebra crossing");
  await expect(palette.getByText("No sessions match “zebra crossing”")).toBeVisible();
  await expect(rows).toHaveCount(0);

  await input.fill("pagination");
  await sessions.click();
  await page.waitForURL("**/agents/ready");

  // Chats keep their own search.
  await sidebarView(page).getByRole("button", { name: /^Chat/ }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/agents"));
  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.getByRole("dialog", { name: "Search chats" })).toBeVisible();
  await expect(palette).toHaveCount(0);
});
