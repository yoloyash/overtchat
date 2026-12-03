import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { promisify } from "node:util";
import { groupAgentsByWorkspace } from "./helpers/agent-attention";
import { expect, test } from "@playwright/test";
import {
  openE2eDatabase,
  resetE2eDatabase,
  setupUrl,
} from "./helpers/database";

const workspacePath = path.resolve(process.cwd(), "../..");
const workspaceName = path.basename(workspacePath);
const execFileAsync = promisify(execFile);
const connectorProcesses = new Set<ChildProcess>();

test.beforeEach(resetE2eDatabase);
test.beforeEach(({ page }) => groupAgentsByWorkspace(page));
test.afterEach(async () => {
  await Promise.all(
    [...connectorProcesses].map(
      (child) =>
        new Promise<void>((resolve) => {
          if (child.exitCode !== null || child.signalCode !== null) {
            resolve();
            return;
          }
          child.once("exit", () => resolve());
          child.kill("SIGTERM");
          setTimeout(() => {
            if (child.exitCode === null && child.signalCode === null) {
              child.kill("SIGKILL");
            }
          }, 2_000).unref();
        }),
    ),
  );
  connectorProcesses.clear();
});

/** Pairs a connector with the code from a pairing command and keeps it running. */
async function launchHostConnector(
  page: import("@playwright/test").Page,
  testInfo: import("@playwright/test").TestInfo,
  options: { pairCode: string; name: string; directory: string },
): Promise<void> {
  const server = new URL(page.url()).origin;
  // Each connector keeps its pairing and state beside its own config file.
  const configPath = testInfo.outputPath(
    options.directory,
    "host-connector.json",
  );
  const environment = {
    ...process.env,
    OVERTCHAT_CONNECTOR_CONFIG: configPath,
  };
  await execFileAsync(
    "npm",
    [
      "run",
      "dev",
      "-w",
      "apps/connector",
      "--",
      "pair",
      "--server",
      server,
      "--pair-code",
      options.pairCode,
      "--name",
      options.name,
    ],
    { cwd: workspacePath, env: environment },
  );
  const child = spawn(
    "npm",
    ["run", "dev", "-w", "apps/connector", "--", "run"],
    {
      cwd: workspacePath,
      env: environment,
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  connectorProcesses.add(child);

  let connectorOutput = "";
  child.stdout?.on("data", (chunk) => {
    connectorOutput += chunk.toString();
  });
  child.stderr?.on("data", (chunk) => {
    connectorOutput += chunk.toString();
  });
  await expect
    .poll(
      async () => {
        if (child.exitCode !== null) {
          throw new Error(
            `Host Connector exited with ${child.exitCode}: ${connectorOutput}`,
          );
        }
        return page.evaluate(async (name) => {
          const response = await fetch("/api/host-connectors");
          if (!response.ok) return false;
          const data = (await response.json()) as {
            connectors: Array<{ name: string; online: boolean }>;
          };
          return data.connectors.some(
            (connector) => connector.name === name && connector.online,
          );
        }, options.name);
      },
      { timeout: 15_000 },
    )
    .toBe(true);
}

async function startHostConnector(
  page: import("@playwright/test").Page,
  testInfo: import("@playwright/test").TestInfo,
): Promise<void> {
  await page.goto("/settings/connections");
  await expect(
    page.getByText(
      "Run coding agents in project folders on this server, on your other machines, or over SSH.",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(page.getByTitle("Pi", { exact: true })).toBeVisible();
  await expect(page.getByTitle("Oh My Pi", { exact: true })).toBeVisible();
  await expect(page.getByTitle("OpenCode", { exact: true })).toBeVisible();
  await expect(page.getByTitle("Codex", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Agent host" }),
  ).toBeVisible();
  await expect(page.getByText("Not set up", { exact: true })).toBeVisible();
  await expect(
    page.getByText(
      "Not installed. Run overtchat setup on this server, or pair a connector on another computer.",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Set up" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Agent workspaces" }),
  ).toHaveCount(0);

  // Pair the way a Compose operator does: the install command shown in the
  // panel carries the pair code the connector needs.
  await page.getByRole("button", { name: "Pair a connector" }).click();
  const command = await page
    .getByLabel("Host Connector install command")
    .textContent();
  const pairCode = /--pair-code '([^']+)'/u.exec(command ?? "")?.[1];
  if (!pairCode) {
    throw new Error(`Install command has no pair code: ${command}`);
  }
  // The Playwright server leaves HOST_CONNECTOR_URL at its loopback default,
  // so the command names 127.0.0.1 and carries no cleartext opt-in.
  expect(command).not.toContain("--allow-insecure-http");
  await expect(page.getByText("Waiting for connection…")).toBeVisible();

  await launchHostConnector(page, testInfo, {
    pairCode,
    name: "Playwright host",
    directory: "server",
  });
  await page.reload();
  await expect(page.getByText("Playwright host · Online")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Agent workspaces" })).toBeVisible();
  await expect(
    page.getByText("No agent workspaces added", { exact: true }),
  ).toBeVisible();
}

function seedSidebarSessions(count: number) {
  const db = openE2eDatabase();
  try {
    const workspace = db
      .prepare("SELECT id FROM agent_workspaces LIMIT 1")
      .get() as { id: string } | undefined;
    if (!workspace) throw new Error("Expected an attached agent workspace.");
    const insert = db.prepare(`
      INSERT INTO agent_sessions (
        id, workspace_id, provider_session_id, provider_session_path,
        name, first_message, message_count, provider_created_at,
        provider_modified_at, last_synced_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, NULL, 0, ?, ?, ?, ?, ?)
    `);
    const now = Date.now();
    db.transaction(() => {
      for (let index = 0; index < count; index += 1) {
        const timestamp = now - (index + 1) * 60_000;
        insert.run(
          randomUUID(),
          workspace.id,
          `sidebar-provider-${index}`,
          `/tmp/overtchat-sidebar-${index}.jsonl`,
          `Sidebar fixture ${index + 1}`,
          timestamp,
          timestamp,
          timestamp,
          timestamp,
          timestamp,
        );
      }
    })();
  } finally {
    db.close();
  }
}

function seedMixedProviderWorkspace() {
  const db = openE2eDatabase();
  try {
    const connector = db
      .prepare("SELECT id, user_id AS userId FROM host_connectors LIMIT 1")
      .get() as { id: string; userId: string } | undefined;
    if (!connector) throw new Error("Expected a paired Host Connector.");
    const host = { id: randomUUID() };
    db.prepare(`
      INSERT INTO agent_hosts (
        id, user_id, connector_id, name, transport, ssh_alias
      ) VALUES (?, ?, ?, 'This server', 'local', NULL)
    `).run(host.id, connector.userId, connector.id);
    const now = Date.now();
    const entries = [
      {
        provider: "codex",
        executable: "codex",
        sessionName: "Codex sidebar chat",
      },
      {
        provider: "omp",
        executable: "omp",
        sessionName: "OMP sidebar chat",
      },
    ];
    const workspaceIds: Record<string, string> = {};
    db.transaction(() => {
      for (const entry of entries) {
        const connectionId = randomUUID();
        const workspaceId = randomUUID();
        workspaceIds[entry.provider] = workspaceId;
        db.prepare(`
          INSERT INTO agent_connections (
            id, host_id, provider, executable, shell_mode,
            detected_version, last_validated_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, 'login', 'test', ?, ?, ?)
        `).run(
          connectionId,
          host.id,
          entry.provider,
          entry.executable,
          now,
          now,
          now,
        );
        db.prepare(`
          INSERT INTO agent_workspaces (
            id, connection_id, path, name, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?)
        `).run(workspaceId, connectionId, workspacePath, workspaceName, now, now);
        db.prepare(`
          INSERT INTO agent_sessions (
            id, workspace_id, provider_session_id, provider_session_path,
            name, first_message, message_count, provider_created_at,
            provider_modified_at, last_synced_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, NULL, 1, ?, ?, ?, ?, ?)
        `).run(
          randomUUID(),
          workspaceId,
          `${entry.provider}-native`,
          `/tmp/${entry.provider}-native.jsonl`,
          entry.sessionName,
          now,
          now,
          now,
          now,
          now,
        );
      }
    })();
    return workspaceIds;
  } finally {
    db.close();
  }
}

async function enterWorkspacePath(
  dialog: import("@playwright/test").Locator,
  workspace: string,
): Promise<void> {
  await dialog.getByRole("button", { name: "Enter path" }).click();
  await dialog.getByLabel("Directory path").fill(workspace);
}

async function openAgentDraft(
  page: import("@playwright/test").Page,
  providerLabel: string,
  provider: string,
): Promise<void> {
  const isDraftUrl = (url: URL) =>
    url.pathname === "/agents/new" &&
    url.searchParams.get("provider") === provider;
  const startButton = page
    .getByRole("dialog", { name: "Choose an agent" })
    .getByRole("button", { name: `Start ${providerLabel} session` });

  const outcome = await Promise.race([
    startButton.waitFor({ state: "visible" }).then(() => "choose" as const),
    page.waitForURL(isDraftUrl).then(() => "navigated" as const),
  ]);

  if (outcome === "choose") {
    await startButton.click();
    await page.waitForURL(isDraftUrl);
  }
}

test("explains agent access before setup", async ({ page }, testInfo) => {
  await page.goto(await setupUrl());
  await page.locator("#name").fill("Connections E2E Admin");
  await page
    .locator("#email")
    .fill("connections-admin@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/", { timeout: 15_000 });

  await page.getByRole("button", { name: "Agents", exact: true }).click();
  await page.waitForURL((url) => url.pathname === "/agents");
  await expect(
    page.getByRole("heading", { name: "Workspaces", exact: true }),
  ).toBeVisible();
  const addWorkspace = page
    .getByRole("complementary")
    .getByRole("link", { name: "Add workspace", exact: true });
  await expect(addWorkspace).toHaveAttribute("href", "/settings/connections?add=1");
  await addWorkspace.click();
  await page.waitForURL("**/settings/connections?add=1");
  await expect(
    page.getByText(
      "Run coding agents in project folders on this server, on your other machines, or over SSH.",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(page.getByTitle("Pi", { exact: true })).toBeVisible();
  await expect(page.getByTitle("Oh My Pi", { exact: true })).toBeVisible();
  await expect(page.getByTitle("OpenCode", { exact: true })).toBeVisible();
  await expect(page.getByTitle("Codex", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Agent host" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: /Agents Beta/ }),
  ).toBeVisible();
  await expect(page.getByText("Not set up", { exact: true })).toBeVisible();
  await expect(
    page.getByText(
      "Not installed. Run overtchat setup on this server, or pair a connector on another computer.",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Set up" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Pair a connector" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Agent workspaces" }),
  ).toHaveCount(0);

  await page.screenshot({
    path: testInfo.outputPath("agent-access-uninstalled-desktop.png"),
    fullPage: true,
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: testInfo.outputPath("agent-access-uninstalled-mobile.png"),
    fullPage: true,
  });
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <=
        document.documentElement.clientWidth,
    ),
  ).toBe(true);
  await page.getByRole("button", { name: "Open sidebar" }).click();
  await expect(addWorkspace).toBeVisible();
  await addWorkspace.click();
  await expect(page.getByRole("dialog", { name: "Navigation" })).toBeHidden();
});

test("shows the no-re-pair upgrade command for an older connector", async ({
  page,
}) => {
  const upgradeCommand =
    "curl --proto '=https' --tlsv1.2 -fsSL https://overtchat.com/install/connector/0.3.4 | sh -s -- --upgrade";
  await page.route("**/api/host-connectors", async (route) => {
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        connectors: [
          {
            id: "older-connector",
            name: "Home server",
            version: "0.2.0",
            lastSeenAt: Date.now(),
            online: true,
            upgrade: { version: "0.3.4", command: upgradeCommand },
          },
        ],
      }),
    });
  });
  await page.goto(await setupUrl());
  await page.locator("#name").fill("Connector Upgrade Admin");
  await page.locator("#email").fill("connector-upgrade@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/", { timeout: 15_000 });

  await page.goto("/settings/connections");

  await expect(
    page.getByText("Host Connector 0.3.4 is available", { exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel("Host Connector upgrade command")).toHaveText(
    upgradeCommand,
  );
  await expect(
    page.getByRole("button", { name: "Copy connector upgrade command" }),
  ).toBeVisible();
  await expect(
    page.getByText(/without changing the existing pairing or settings/u),
  ).toBeVisible();
});

/** A workspace the server's connector reaches over SSH, with one chat. */
function seedSshMachineWorkspace(sshAlias: string, path = workspacePath) {
  const db = openE2eDatabase();
  try {
    const connector = db
      .prepare("SELECT id, user_id AS userId FROM host_connectors LIMIT 1")
      .get() as { id: string; userId: string } | undefined;
    if (!connector) throw new Error("Expected a paired Host Connector.");
    const ids = {
      connector: connector.id,
      host: randomUUID(),
      connection: randomUUID(),
      workspace: randomUUID(),
      session: randomUUID(),
    };
    const now = Date.now();
    db.transaction(() => {
      db.prepare(`
        INSERT INTO agent_hosts (
          id, user_id, connector_id, name, transport, ssh_alias
        ) VALUES (?, ?, ?, ?, 'ssh', ?)
      `).run(ids.host, connector.userId, connector.id, sshAlias, sshAlias);
      db.prepare(`
        INSERT INTO agent_connections (
          id, host_id, provider, executable, shell_mode,
          detected_version, last_validated_at, created_at, updated_at
        ) VALUES (?, ?, 'pi', 'pi', 'login', 'test', ?, ?, ?)
      `).run(ids.connection, ids.host, now, now, now);
      db.prepare(`
        INSERT INTO agent_workspaces (
          id, connection_id, path, name, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?)
      `).run(ids.workspace, ids.connection, path, workspaceName, now, now);
      db.prepare(`
        INSERT INTO agent_sessions (
          id, workspace_id, provider_session_id, provider_session_path,
          name, first_message, message_count, provider_created_at,
          provider_modified_at, last_synced_at, created_at, updated_at
        ) VALUES (?, ?, 'laptop-native', '/tmp/laptop-native.jsonl', 'Laptop chat', NULL, 1, ?, ?, ?, ?, ?)
      `).run(ids.session, ids.workspace, now, now, now, now, now);
    })();
    return ids;
  } finally {
    db.close();
  }
}

/** Reserved for names that resolve nowhere, so no real machine is touched. */
const SSH_MACHINE = "laptop.invalid";

test("moves a machine reached over SSH onto the connector installed on it", async ({
  page,
}, testInfo) => {
  test.setTimeout(90_000);
  await page.goto(await setupUrl());
  await page.locator("#name").fill("Machines Admin");
  await page.locator("#email").fill("machines-admin@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/", { timeout: 15_000 });

  await startHostConnector(page, testInfo);
  const seeded = seedSshMachineWorkspace(SSH_MACHINE);
  await page.reload();

  // One connector that reaches another machine over SSH: both are listed.
  await expect(page.getByRole("heading", { name: "Machines" })).toBeVisible();
  await expect(
    page.getByText("Over SSH from Playwright host", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText(`ssh ${SSH_MACHINE}`, { exact: true })).toBeVisible();

  // The connector that reaches the machine runs the installer there. This
  // name can never resolve, so the installer runs nowhere and the failure is
  // reported with the command to run by hand.
  await page.getByRole("button", { name: "Install connector" }).click();
  await expect(
    page.getByText(/The Host Connector install on laptop\.invalid failed/u),
  ).toBeVisible({ timeout: 30_000 });
  await expect(
    page.getByText(
      "You can also run the install command in a terminal on laptop.invalid (Linux or macOS):",
      { exact: true },
    ),
  ).toBeVisible();
  const command = await page
    .getByLabel("Host Connector install command")
    .textContent();
  // Another computer dials an address it can open, and the machine keeps the
  // name it is known by.
  expect(command).toContain("--server 'https://overtchat.e2e.test'");
  expect(command).toContain(`--name '${SSH_MACHINE}'`);
  const pairCode = /--pair-code '([^']+)'/u.exec(command ?? "")?.[1];
  if (!pairCode) {
    throw new Error(`Install command has no pair code: ${command}`);
  }

  await launchHostConnector(page, testInfo, {
    pairCode,
    name: SSH_MACHINE,
    directory: "laptop",
  });

  await expect(page.getByText(`${SSH_MACHINE} connected`, { exact: true })).toBeVisible({
    timeout: 15_000,
  });
  await expect(
    page.getByText("2 machines · 2 online", { exact: true }),
  ).toBeVisible();
  // The command and the SSH entry are gone; the workspace is on the machine.
  await expect(page.getByLabel("Host Connector install command")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Install connector" })).toHaveCount(0);
  await expect(page.getByText(`ssh ${SSH_MACHINE}`, { exact: true })).toHaveCount(0);
  await expect(page.getByTitle(workspacePath, { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: `Add workspace on ${SSH_MACHINE}` }),
  ).toBeVisible();

  const db = openE2eDatabase();
  try {
    const host = db
      .prepare(
        "SELECT connector_id AS connectorId, name, transport, ssh_alias AS sshAlias FROM agent_hosts WHERE id = ?",
      )
      .get(seeded.host) as {
      connectorId: string;
      name: string;
      transport: string;
      sshAlias: string | null;
    };
    expect(host).toMatchObject({
      name: SSH_MACHINE,
      transport: "local",
      sshAlias: null,
    });
    expect(host.connectorId).not.toBe(seeded.connector);
    // Its workspace and chat are the rows they were.
    expect(
      db
        .prepare("SELECT workspace_id AS workspaceId FROM agent_sessions WHERE id = ?")
        .get(seeded.session),
    ).toEqual({ workspaceId: seeded.workspace });
  } finally {
    db.close();
  }

  // Another machine can be added beside the two.
  await page.getByRole("button", { name: "Add a machine" }).click();
  await expect(
    page.getByText("Install Host Connector", { exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel("Host Connector install command")).not.toContainText(
    "--name",
  );
});

test("offers no command for a machine that cannot have a connector", async ({
  page,
}, testInfo) => {
  test.setTimeout(90_000);
  const windows =
    "laptop.invalid runs Windows, where a Host Connector cannot be installed yet. It keeps working over SSH.";
  // The machine in this test is not a Windows one, so the install's failure
  // is reported the way the connector reports one that is.
  await page.route("**/api/host-connectors", async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const response = await route.fetch();
    const body = (await response.json()) as {
      installs: { status: string; error: string | null; unsupported?: boolean }[];
    };
    for (const install of body.installs) {
      if (install.status !== "failed") continue;
      install.error = windows;
      install.unsupported = true;
    }
    await route.fulfill({ response, json: body });
  });
  await page.goto(await setupUrl());
  await page.locator("#name").fill("Windows Machine Admin");
  await page.locator("#email").fill("windows-machine-admin@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/", { timeout: 15_000 });

  await startHostConnector(page, testInfo);
  seedSshMachineWorkspace(SSH_MACHINE);
  await page.reload();

  await page.getByRole("button", { name: "Install connector" }).click();
  await expect(
    page.getByText(/Host Connector is not available on Windows yet/u),
  ).toBeVisible({ timeout: 30_000 });
  // Nothing to run by hand, nothing to wait for and nothing to try again: it
  // stays an SSH machine.
  await expect(
    page.getByRole("button", { name: "Install connector" }),
  ).toHaveCount(0);
  await expect(page.getByLabel("Host Connector install command")).toHaveCount(0);
  await expect(page.getByText("Waiting for connection…")).toHaveCount(0);
  await expect(
    page.getByText(/You can also run the install command/u),
  ).toHaveCount(0);
  await expect(page.getByText(`ssh ${SSH_MACHINE}`, { exact: true })).toBeVisible();

  // Adding a folder on such a machine carries on over SSH without asking.
  await page.getByRole("button", { name: "Add workspace" }).click();
  const dialog = page.getByRole("dialog", { name: "Add workspace" });
  await dialog
    .getByLabel("Workspace machine")
    .getByText("SSH host", { exact: true })
    .click();
  await dialog.getByRole("button", { name: "Add manually" }).click();
  await dialog.getByLabel("SSH alias").fill("desk.invalid");
  await dialog.getByRole("button", { name: "Use host" }).click();
  await expect(dialog.getByText(windows, { exact: true })).toBeVisible({
    timeout: 30_000,
  });
  await expect(dialog.getByText("ssh desk.invalid", { exact: true })).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "Continue over SSH" }),
  ).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Try again" })).toHaveCount(0);
});

test("offers no install for a machine whose workspaces are on Windows", async ({
  page,
}, testInfo) => {
  test.setTimeout(90_000);
  await page.goto(await setupUrl());
  await page.locator("#name").fill("Windows Workspace Admin");
  await page
    .locator("#email")
    .fill("windows-workspace-admin@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/", { timeout: 15_000 });

  await startHostConnector(page, testInfo);
  seedSshMachineWorkspace(SSH_MACHINE, "C:\\Users\\me\\project");
  await page.reload();

  await expect(
    page.getByText(/Host Connector is not available on Windows yet/u),
  ).toBeVisible({ timeout: 30_000 });
  await expect(
    page.getByRole("button", { name: "Install connector" }),
  ).toHaveCount(0);
});

test("offers SSH for a new machine whose connector cannot be installed", async ({
  page,
}, testInfo) => {
  test.setTimeout(90_000);
  await page.goto(await setupUrl());
  await page.locator("#name").fill("New Machine Admin");
  await page.locator("#email").fill("new-machine-admin@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/", { timeout: 15_000 });

  await startHostConnector(page, testInfo);
  await page.getByRole("button", { name: "Add workspace" }).click();
  const dialog = page.getByRole("dialog", { name: "Add workspace" });
  await dialog
    .getByLabel("Workspace machine")
    .getByText("SSH host", { exact: true })
    .click();
  await dialog.getByRole("button", { name: "Add manually" }).click();
  await dialog.getByLabel("SSH alias").fill(SSH_MACHINE);
  await dialog.getByRole("button", { name: "Use host" }).click();

  // A machine nothing runs on yet gets a connector of its own first. This
  // name can never resolve, so the install fails and SSH is what is left.
  await expect(
    dialog.getByText(/The Host Connector install on laptop\.invalid failed/u),
  ).toBeVisible({ timeout: 30_000 });
  await expect(dialog.getByRole("button", { name: "Try again" })).toBeVisible();
  // Nothing is browsed on a machine that is not set up either way.
  await expect(dialog.getByText(`ssh ${SSH_MACHINE}`, { exact: true })).toHaveCount(0);

  await dialog.getByRole("button", { name: "Continue over SSH" }).click();

  await expect(dialog.getByText(`ssh ${SSH_MACHINE}`, { exact: true })).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "Continue over SSH" }),
  ).toHaveCount(0);
});

test("updates a connector from the machine list and shows machines linked over SSH", async ({
  page,
}) => {
  const upgrade = {
    version: "0.3.4",
    command:
      "curl --proto '=https' --tlsv1.2 -fsSL https://overtchat.com/install/connector/0.3.4 | sh -s -- --upgrade",
  };
  let update: { status: string; error: string | null } = {
    status: "available",
    error: null,
  };
  const updateRequests: string[] = [];
  await page.route("**/api/host-connectors/update**", async (route) => {
    updateRequests.push(new URL(route.request().url()).searchParams.get("id") ?? "");
    update = { status: "running", error: null };
    await route.fulfill({ status: 202 });
  });
  await page.route("**/api/host-connectors", async (route) => {
    const connector = {
      managed: false,
      version: "0.3.4",
      lastSeenAt: Date.now(),
      online: true,
      upgrade: null,
      via: null,
      update: null,
    };
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        connectors: [
          { ...connector, id: "server", name: "Home server" },
          {
            ...connector,
            id: "laptop",
            name: "Laptop",
            version: "0.2.0",
            upgrade,
            update,
          },
          {
            ...connector,
            id: "nas",
            name: "nas",
            via: {
              connectorId: "server",
              sshAlias: "nas",
              link: { state: "up", error: null },
            },
          },
          {
            ...connector,
            id: "desktop",
            name: "desktop",
            online: false,
            via: {
              connectorId: "server",
              sshAlias: "desktop",
              link: {
                state: "down",
                error: "ssh: connect to host desktop port 22: No route to host",
              },
            },
          },
        ],
        installs: [],
      }),
    });
  });
  await page.goto(await setupUrl());
  await page.locator("#name").fill("Connector Update Admin");
  await page.locator("#email").fill("connector-update@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/", { timeout: 15_000 });

  await page.goto("/settings/connections");

  // Machines set up over SSH say which connector keeps them reachable, and
  // why one of them is not.
  await expect(
    page.getByText(/Through Home server over SSH/u).first(),
  ).toBeVisible();
  await expect(
    page.getByText(
      /Home server cannot reach desktop over SSH and keeps trying\.\s*ssh: connect to host desktop port 22: No route to host/u,
    ),
  ).toBeVisible();
  // Their upgrades are the linking connector's work, so only the one
  // installed by hand has a button, and no command to copy beside it.
  await expect(
    page.getByText("Host Connector 0.3.4 is available", { exact: true }),
  ).toHaveCount(1);
  await expect(page.getByLabel("Host Connector upgrade command")).toHaveCount(0);

  await page.getByRole("button", { name: "Update", exact: true }).click();
  const confirm = page.getByRole("alertdialog", { name: "Update Laptop?" });
  await expect(confirm).toContainText(
    "This updates the Host Connector on Laptop to 0.3.4 and restarts it. Agents running there are interrupted.",
  );
  expect(updateRequests).toEqual([]);
  await confirm.getByRole("button", { name: "Update", exact: true }).click();

  await expect(confirm).toBeHidden();
  await expect(page.getByRole("button", { name: "Updating…" })).toBeDisabled();
  expect(updateRequests).toEqual(["laptop"]);

  // A failed update says why and leaves the command as the way out.
  update = { status: "failed", error: "The Host Connector update failed: no network." };
  await expect(
    page.getByText("The Host Connector update failed: no network.", { exact: true }),
  ).toBeVisible({ timeout: 15_000 });
  await expect(
    page.getByText("You can also run the update in a terminal on Laptop:", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.getByLabel("Host Connector upgrade command")).toHaveText(
    upgrade.command,
  );
});

test("shows the consolidated Add workspace flow after setup", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await page.goto(await setupUrl());
  await page.locator("#name").fill("Agent Setup E2E Admin");
  await page
    .locator("#email")
    .fill("agent-setup-admin@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/", { timeout: 15_000 });

  await startHostConnector(page, testInfo);
  await expect(page.getByText("Local agents and SSH")).toBeVisible();
  await page.getByRole("button", { name: "Add workspace" }).click();

  const dialog = page.getByRole("dialog", { name: "Add workspace" });
  await expect(dialog).toBeVisible();
  const location = dialog.getByLabel("Workspace machine");
  // A paired connector's own machine goes by the connector's name.
  await expect(location).toContainText("Playwright host");
  await expect(location).toContainText("SSH host");
  await expect(dialog.getByText("2. Project folder", { exact: true })).toBeVisible();
  await expect(dialog.getByText("3. Agent", { exact: true })).toHaveCount(0);
  await expect(dialog.getByTitle(os.homedir(), { exact: true })).toBeVisible();
  await expect(dialog.getByText("Agents are automatic", { exact: true })).toBeVisible();
  const configureManually = dialog.getByRole("button", {
    name: "Configure manually",
  });
  await expect(configureManually).toBeEnabled();
  await configureManually.click();
  await expect(
    dialog.getByRole("button", { name: "Use automatic detection", exact: true }),
  ).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "Add workspace", exact: true }),
  ).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("add-agent-dialog-desktop.png"),
    fullPage: true,
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: testInfo.outputPath("add-agent-dialog-mobile.png"),
    fullPage: true,
  });
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <=
        document.documentElement.clientWidth,
    ),
  ).toBe(true);
});

test("groups providers by directory, filters chats, refreshes globally, and opens inline launch controls", async ({
  page,
}, testInfo) => {
  test.setTimeout(90_000);
  await page.goto(await setupUrl());
  await page.locator("#name").fill("Workspace UX E2E Admin");
  await page
    .locator("#email")
    .fill("workspace-ux-admin@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/", { timeout: 15_000 });

  await startHostConnector(page, testInfo);
  const workspaceIds = seedMixedProviderWorkspace();
  let releaseCatalog: () => void = () => undefined;
  const catalogGate = new Promise<void>((resolve) => {
    releaseCatalog = resolve;
  });
  let sessionCreateRequests = 0;
  page.on("request", (request) => {
    if (
      request.method() === "POST" &&
      /\/api\/agent-workspaces\/[^/]+\/sessions$/u.test(
        new URL(request.url()).pathname,
      )
    ) {
      sessionCreateRequests += 1;
    }
  });
  await page.route("**/api/agent-connections/discover", async (route) => {
    const target = route.request().postDataJSON();
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        snapshot: {
          target,
          providers: [
            {
              provider: "pi",
              status: "unavailable",
            },
            {
              provider: "omp",
              status: "ready",
              executable: "omp",
              version: "test",
              shellMode: "interactive",
            },
            {
              provider: "codex",
              status: "ready",
              executable: "codex",
              version: "test",
              shellMode: "interactive",
            },
            {
              provider: "opencode",
              status: "unavailable",
            },
          ],
          refreshedAt: Date.now(),
        },
        installations: [
          {
            provider: "codex",
            executable: "codex",
            version: "test",
            shellMode: "interactive",
          },
          {
            provider: "omp",
            executable: "omp",
            version: "test",
            shellMode: "interactive",
          },
        ],
      }),
    });
  });
  await page.route(
    /\/api\/agent-workspaces\/[^/]+\/catalog(?:\?.*)?$/u,
    async (route) => {
      await catalogGate;
      const url = new URL(route.request().url());
      const id = url.pathname.split("/").at(-2);
      const provider =
        url.searchParams.get("provider") ??
        (id === workspaceIds.codex ? "codex" : "omp");
      await route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({
          provider,
          models: [
            {
              provider,
              id: `${provider}-model`,
              label: `${provider} model`,
              isDefault: true,
              api: provider,
              baseUrl: "",
              reasoning: true,
              input: ["text"],
              contextWindow: null,
              maxTokens: null,
              thinkingOptions: [
                { id: "high", label: "High", isDefault: true },
              ],
              cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
            },
          ],
          modes: [
            {
              id: "full",
              label: "Full access",
              description: "Full workspace access",
            },
          ],
          defaultModeId: "full",
        }),
      });
    },
  );
  await page.route(/\/api\/agent-workspaces\/[^/]+$/u, async (route) => {
    const workspaceId = new URL(route.request().url()).pathname
      .split("/")
      .at(-1);
    if (
      route.request().method() === "POST" &&
      (workspaceId === workspaceIds.codex || workspaceId === workspaceIds.omp)
    ) {
      await route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({ sessions: [] }),
      });
      return;
    }
    await route.continue();
  });
  await page.route("**/api/agent-workspaces/sync", async (route) => {
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        result: {
          providers: 2,
          created: 0,
          refreshed: 2,
          failures: [],
        },
      }),
    });
  });

  await page.goto("/agents");
  await expect(
    page.getByRole("button", { name: "Agent list options" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Add workspace" }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: `Expand ${workspaceName}` })
    .click();
  const workspaces = page.getByRole("list", { name: "Agent workspaces", exact: true });
  await expect(workspaces.getByRole("link", { name: "Codex sidebar chat" })).toBeVisible();
  await expect(workspaces.getByRole("link", { name: "OMP sidebar chat" })).toBeVisible();

  await page.getByRole("button", { name: "Agent list options" }).click();
  await expect(
    page.getByRole("menuitem", { name: "Add workspace…", exact: true }),
  ).toHaveAttribute("href", "/settings/connections?add=1");
  await page.getByRole("menuitem", { name: "Filter by agent" }).hover();
  await expect(
    page.getByRole("menuitemradio", { name: "All agents" }),
  ).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("workspace-options-menu.png"),
    fullPage: true,
    animations: "disabled",
  });
  await page.getByRole("menuitemradio", { name: "Codex" }).click();
  await expect(workspaces.getByRole("link", { name: "Codex sidebar chat" })).toBeVisible();
  await expect(workspaces.getByRole("link", { name: "OMP sidebar chat" })).toHaveCount(0);
  await expect(
    page.getByRole("button", {
      name: "Agent list options, filtered by Codex",
    }),
  ).toBeVisible();
  await page
    .getByRole("button", {
      name: "Agent list options, filtered by Codex",
    })
    .click();
  await page.getByRole("menuitem", { name: "Filter by agent" }).hover();
  await page.getByRole("menuitemradio", { name: "All agents" }).click();
  await page.screenshot({
    path: testInfo.outputPath("workspace-leading-provider-logos.png"),
    fullPage: true,
    animations: "disabled",
  });

  await page.getByRole("button", { name: "Agent list options" }).click();
  await page.getByRole("menuitem", { name: "Refresh sessions" }).click();
  await expect(page.getByText("Sessions refreshed", { exact: true })).toBeVisible();

  await page
    .getByRole("button", { name: `New session in ${workspaceName}` })
    .click();
  const dialog = page.getByRole("dialog", { name: "Choose an agent" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(workspaceIds.codex, { exact: true })).toHaveCount(0);
  await dialog
    .getByRole("button", { name: "Start Codex session" })
    .click();
  await page.waitForURL(
    (url) =>
      url.pathname === "/agents/new" &&
      url.searchParams.get("provider") === "codex",
  );
  await expect(page.getByRole("heading", { name: "New Codex session" })).toBeVisible();
  const composer = page.getByTestId("agent-composer");
  await expect(
    composer.getByRole("button", {
      name: "Model defaults are still loading",
    }),
  ).toBeVisible();
  // Typing is open while the catalog loads; only sending waits on it.
  await expect(composer.getByRole("combobox")).toBeEnabled();
  await composer.getByRole("combobox").fill("Ready when I choose to send");
  await expect(composer.getByRole("button", { name: "Send message", exact: true })).toBeDisabled();
  expect(sessionCreateRequests).toBe(0);

  releaseCatalog();
  await expect(composer.getByRole("button", { name: "Send message", exact: true })).toBeEnabled();
  await expect(composer.getByRole("combobox")).toHaveValue("Ready when I choose to send");
  expect(sessionCreateRequests).toBe(0);
  await expect(composer.getByTestId("agent-model-effort-trigger")).toBeVisible();
  await expect(composer.getByTestId("agent-access-mode-trigger")).toBeVisible();

  await page.screenshot({
    path: testInfo.outputPath("workspace-inline-launch.png"),
    fullPage: true,
  });
});

test("connect local Pi, attach a workspace, and open a native session", async ({
  page,
}, testInfo) => {
  test.skip(
    process.env.RUN_PI_E2E !== "1",
    "Set RUN_PI_E2E=1 on a machine with Pi installed.",
  );

  const browserErrors: string[] = [];
  page.on("pageerror", (error) => browserErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") browserErrors.push(message.text());
  });

  await test.step("create the administrator", async () => {
    await page.goto(await setupUrl());
    await page.locator("#name").fill("Pi E2E Admin");
    await page
      .locator("#email")
      .fill("pi-admin@overtchat-test.local");
    await page.locator("#password").fill("test-password-123");
    await page.getByRole("button", { name: "Create account" }).click();
    await page.waitForURL("**/", { timeout: 15_000 });
  });

  await test.step("add the local Pi workspace", async () => {
    await startHostConnector(page, testInfo);
    await page.route("**/api/agent-connections/ssh-hosts*", async (route) => {
      await route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({
          hosts: [
            {
              alias: "docease-linode",
              hostname: "104.237.153.169",
              port: 22,
              username: "root",
            },
            {
              alias: "test-server",
              hostname: "10.0.0.91",
              port: 2222,
              username: "developer",
            },
          ],
        }),
      });
    });
    await page.route(
      "**/api/agent-connections/discover",
      async (route) => {
        const target = route.request().postDataJSON() as {
          transport?: string;
        };
        if (target.transport !== "ssh") {
          await route.continue();
          return;
        }
        await route.fulfill({
          contentType: "application/json",
          body: JSON.stringify({
            snapshot: {
              target: route.request().postDataJSON(),
              providers: [
                {
                  provider: "pi",
                  status: "ready",
                  executable: "/usr/local/bin/pi",
                  version: "0.42.3",
                  shellMode: "interactive",
                },
                { provider: "omp", status: "unavailable" },
                { provider: "codex", status: "unavailable" },
                { provider: "opencode", status: "unavailable" },
              ],
              refreshedAt: Date.now(),
            },
            installations: [
              {
                provider: "pi",
                executable: "/usr/local/bin/pi",
                version: "0.42.3",
                shellMode: "interactive",
              },
            ],
          }),
        });
      },
    );
    await page.route(
      "**/api/agent-connections/directories",
      async (route) => {
        const body = route.request().postDataJSON() as {
          target?: { transport?: string };
        };
        if (body.target?.transport !== "ssh") {
          await route.continue();
          return;
        }
        await route.fulfill({
          contentType: "application/json",
          body: JSON.stringify({
            directory: {
              path: os.homedir(),
              parent: path.dirname(os.homedir()),
              directories: [],
            },
          }),
        });
      },
    );
    await expect(
      page.getByRole("heading", { name: /Agents Beta/ }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Add workspace" }).click();
    const dialog = page.getByRole("dialog", { name: "Add workspace" });
    const location = dialog.getByLabel("Workspace machine");
    await location.getByText("SSH host", { exact: true }).click();
    await expect(
      page.getByRole("button", { name: /docease-linode.*104\.237\.153\.169/ }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: /test-server.*10\.0\.0\.91:2222/ })
      .click();
    await expect(dialog.getByText("ssh test-server", { exact: true })).toBeVisible();
    await expect(dialog.getByText("Pi", { exact: true })).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath("pi-ssh-picker.png"),
      fullPage: true,
    });
    await dialog.getByRole("button", { name: "Change host" }).click();
    await dialog.getByRole("button", { name: "Add manually" }).click();
    await expect(dialog.getByLabel("SSH alias")).toBeVisible();
    await expect(
      dialog.getByRole("button", { name: "SSH config" }),
    ).toBeVisible();
    await location.getByText("Playwright host", { exact: true }).click();
    await expect(dialog.getByLabel("Workspace machine")).toContainText(
      "Playwright host",
    );
    await enterWorkspacePath(dialog, workspacePath);
    await expect(dialog.getByText("Pi", { exact: true })).toBeVisible({
      timeout: 30_000,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({
      path: testInfo.outputPath("pi-connection-dialog-mobile.png"),
      fullPage: true,
    });
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <=
          document.documentElement.clientWidth,
      ),
    ).toBe(true);
    await page.setViewportSize({ width: 1280, height: 720 });
    await dialog
      .getByRole("button", { name: "Add workspace", exact: true })
      .click();
    await expect(page.getByText("Agent workspace added")).toBeVisible({
      timeout: 150_000,
    });
    await expect(page.getByTitle(workspacePath)).toBeVisible();
  });

  await test.step("open a native Pi session from the sidebar hierarchy", async () => {
    await page
      .getByRole("button", { name: `Expand ${workspaceName}`, exact: true })
      .click();
    await page
      .getByRole("button", {
        name: `New session in ${workspaceName}`,
        exact: true,
      })
      .click();
    await openAgentDraft(page, "Pi", "pi");
    await expect(page.getByRole("heading", { name: "New Pi session" })).toBeVisible();
    const draftComposer = page.getByTestId("agent-composer");
    await expect(draftComposer.getByTestId("agent-model-effort-trigger")).toBeVisible({
      timeout: 30_000,
    });
    await draftComposer.getByRole("combobox").fill("/name Initial Pi Session");
    await draftComposer.getByRole("combobox").press("Enter");
    await page.waitForURL(
      (url) => url.pathname.startsWith("/agents/") && url.pathname !== "/agents/new",
      { timeout: 150_000 },
    );
    await expect(page.getByText("New Pi session")).toBeVisible({
      timeout: 150_000,
    });
    await expect(
      page.getByTestId("agent-composer").getByRole("combobox"),
    ).toBeVisible();
    await expect(page.getByLabel("Session actions")).toBeVisible();
    await page.getByLabel("Session actions").click();
    await expect(
      page.getByRole("menuitem", { name: "Session usage" }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
  });

  await test.step("select and execute a built-in slash command", async () => {
    const composer = page.getByTestId("agent-composer").getByRole("combobox");
    await composer.fill("/na");
    const nameCommand = page.getByRole("option", {
      name: /\/name.*Set the session name.*Built-in/,
    });
    await expect(nameCommand).toBeVisible();
    await composer.press("Enter");
    await expect(composer).toHaveValue("/name ");
    await composer.fill("/name Slash Command Session");
    await composer.press("Enter");
    await expect(page).toHaveTitle("Slash Command Session · Pi", {
      timeout: 30_000,
    });
    await expect(page.getByText("Session renamed")).toBeVisible();
    await composer.fill("/autocompact off");
    await composer.press("Enter");
    await expect(page.getByText("Auto-compaction disabled")).toBeVisible();

    const previousUrl = page.url();
    await composer.fill("/new");
    await composer.press("Enter");
    await page.waitForURL(
      (url) =>
        url.pathname.startsWith("/agents/") && url.href !== previousUrl,
      { timeout: 30_000 },
    );
    await expect(page.getByText("New Pi session")).toBeVisible();
  });

  await test.step("limit and expand workspace sessions in the sidebar", async () => {
    seedSidebarSessions(12);
    await page.reload();
    const showMore = page.getByRole("button", {
      name: /Show \d+ more/,
    });
    await expect(showMore).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Sidebar fixture 12" }),
    ).not.toBeVisible();
    await showMore.click();
    await expect(
      page.getByRole("link", { name: "Sidebar fixture 12" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Show less" }).click();
    await expect(
      page.getByRole("link", { name: "Sidebar fixture 12" }),
    ).not.toBeVisible();
  });

  await test.step("rename the native session and verify responsive layout", async () => {
    await page.getByLabel("Session actions").click();
    await page.getByRole("menuitem", { name: "Rename session" }).click();
    const rename = page.getByRole("dialog", { name: "Rename session" });
    await rename.getByLabel("Name").fill("Pi E2E Session");
    await rename.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Session renamed")).toBeVisible();

    await page.screenshot({
      path: testInfo.outputPath("pi-connections-desktop.png"),
      fullPage: true,
    });
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <=
          document.documentElement.clientWidth,
      ),
    ).toBe(true);

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(
      page.getByTestId("agent-composer").getByRole("combobox"),
    ).toBeVisible();
    await page.getByLabel("Open sidebar").click();
    await expect(
      page
        .getByRole("heading", { name: "Workspaces", exact: true })
        .filter({ visible: true })
        .first(),
    ).toBeVisible();
    await expect(
      page
        .getByRole("link", { name: "Pi E2E Session", exact: true })
        .filter({ visible: true })
        .first(),
    ).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath("pi-connections-mobile.png"),
      fullPage: true,
    });
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <=
          document.documentElement.clientWidth,
      ),
    ).toBe(true);
  });

  expect(browserErrors).toEqual([]);
});

test("connect local Oh My Pi and use its native commands", async ({
  page,
}, testInfo) => {
  test.skip(
    process.env.RUN_OMP_E2E !== "1",
    "Set RUN_OMP_E2E=1 on a machine with Oh My Pi installed.",
  );

  const browserErrors: string[] = [];
  page.on("pageerror", (error) => browserErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") browserErrors.push(message.text());
  });

  await page.goto(await setupUrl());
  await page.locator("#name").fill("OMP E2E Admin");
  await page.locator("#email").fill("omp-admin@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/", { timeout: 15_000 });

  await startHostConnector(page, testInfo);
  await page.getByRole("button", { name: "Add workspace" }).click();
  const dialog = page.getByRole("dialog", { name: "Add workspace" });
  await enterWorkspacePath(dialog, workspacePath);
  await expect(dialog.getByText("Oh My Pi", { exact: true })).toBeVisible({
    timeout: 30_000,
  });
  await page.screenshot({
    path: testInfo.outputPath("omp-detected-installation.png"),
    fullPage: true,
  });
  await dialog
    .getByRole("button", { name: "Add workspace", exact: true })
    .click();
  await expect(page.getByText("Agent workspace added")).toBeVisible({
    timeout: 150_000,
  });

  await page
    .getByRole("button", { name: `Expand ${workspaceName}`, exact: true })
    .click();
  await page
    .getByRole("button", {
      name: `New session in ${workspaceName}`,
      exact: true,
    })
    .click();
  await openAgentDraft(page, "Oh My Pi", "omp");
  await expect(page.getByRole("heading", { name: "New Oh My Pi session" })).toBeVisible();
  const draftComposer = page.getByTestId("agent-composer");
  await expect(draftComposer.getByTestId("agent-model-effort-trigger")).toBeVisible({
    timeout: 30_000,
  });
  await draftComposer.getByRole("combobox").fill("/model");
  await draftComposer.getByRole("combobox").press("Enter");
  await page.waitForURL(
    (url) => url.pathname.startsWith("/agents/") && url.pathname !== "/agents/new",
    { timeout: 150_000 },
  );
  await expect(page.getByText("New Oh My Pi session")).toBeVisible({
    timeout: 150_000,
  });

  const composer = page.getByTestId("agent-composer").getByRole("combobox");
  await expect(page.getByText(/Current model:/)).toBeVisible({
    timeout: 30_000,
  });

  const previousUrl = page.url();
  await composer.fill("/new");
  await composer.press("Enter");
  await page.waitForURL(
    (url) =>
      url.pathname.startsWith("/agents/") && url.href !== previousUrl,
    { timeout: 30_000 },
  );
  await expect(page.getByText("New Oh My Pi session")).toBeVisible();
  expect(browserErrors).toEqual([]);
});

test("connect local Codex and resume a native thread", async ({
  page,
}, testInfo) => {
  test.setTimeout(360_000);
  test.skip(
    process.env.RUN_CODEX_E2E !== "1",
    "Set RUN_CODEX_E2E=1 on a machine with Codex installed and signed in.",
  );

  const browserErrors: string[] = [];
  page.on("pageerror", (error) => browserErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") browserErrors.push(message.text());
  });

  await page.goto(await setupUrl());
  await page.locator("#name").fill("Codex E2E Admin");
  await page
    .locator("#email")
    .fill("codex-admin@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/", { timeout: 15_000 });

  await startHostConnector(page, testInfo);
  await page.getByRole("button", { name: "Add workspace" }).click();
  const dialog = page.getByRole("dialog", { name: "Add workspace" });
  await enterWorkspacePath(dialog, workspacePath);
  await expect(dialog.getByText("Codex", { exact: true })).toBeVisible({
    timeout: 30_000,
  });
  await dialog
    .getByRole("button", { name: "Add workspace", exact: true })
    .click();
  await expect(page.getByText("Agent workspace added")).toBeVisible({
    timeout: 150_000,
  });

  await page
    .getByRole("button", { name: `Expand ${workspaceName}`, exact: true })
    .click();
  await page
    .getByRole("button", {
      name: `New session in ${workspaceName}`,
      exact: true,
    })
    .click();
  await openAgentDraft(page, "Codex", "codex");
  await expect(page.getByRole("heading", { name: "New Codex session" })).toBeVisible();
  const draftComposer = page.getByTestId("agent-composer");
  await expect(draftComposer.getByTestId("agent-model-effort-trigger")).toBeVisible({
    timeout: 30_000,
  });
  await draftComposer.getByRole("combobox").fill("/name Codex E2E Session");
  await draftComposer.getByRole("combobox").press("Enter");
  await page.waitForURL(
    (url) => url.pathname.startsWith("/agents/") && url.pathname !== "/agents/new",
    { timeout: 150_000 },
  );
  await expect(page.getByText("New Codex session")).toBeVisible({
    timeout: 150_000,
  });

  const composer = page.getByTestId("agent-composer").getByRole("combobox");
  await composer.fill("/usage");
  await composer.press("Enter");
  const usageDialog = page.getByRole("dialog", { name: "Codex usage" });
  await expect(usageDialog).toBeVisible({ timeout: 30_000 });
  await usageDialog.getByRole("button", { name: "Done" }).click();

  const prompt =
    "Respond with exactly OVERTCHAT_CODEX_E2E_OK and nothing else.";
  await composer.fill(prompt);
  await composer.press("Enter");
  await expect(
    page.getByText("OVERTCHAT_CODEX_E2E_OK", { exact: true }),
  ).toBeVisible({ timeout: 150_000 });
  await expect(composer).toBeEnabled({ timeout: 30_000 });
  await expect(composer).toHaveValue("");
  await expect(
    page.locator("main").getByText(prompt, { exact: true }),
  ).toBeVisible();

  await page.reload();
  await expect(
    page.locator("main").getByText(prompt, { exact: true }),
  ).toBeVisible({ timeout: 60_000 });
  await expect(
    page.getByText("OVERTCHAT_CODEX_E2E_OK", { exact: true }),
  ).toBeVisible({ timeout: 60_000 });

  const sourceUrl = page.url();
  await page
    .getByRole("button", { name: "Fork from this response" })
    .click();
  await page.waitForURL(
    (url) =>
      url.pathname.startsWith("/agents/") && url.href !== sourceUrl,
    { timeout: 30_000 },
  );
  await expect(
    page.locator("main").getByText(prompt, { exact: true }),
  ).toBeVisible({ timeout: 60_000 });
  await expect(
    page.getByText("OVERTCHAT_CODEX_E2E_OK", { exact: true }),
  ).toBeVisible({ timeout: 60_000 });
  await page.screenshot({
    path: testInfo.outputPath("codex-forked-session-desktop.png"),
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(
    page.getByRole("button", { name: "Edit from this message" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Fork from this response" }),
  ).toBeVisible();
  const editBounds = await page
    .getByRole("button", { name: "Edit from this message" })
    .boundingBox();
  expect(editBounds).not.toBeNull();
  expect(editBounds!.x).toBeGreaterThanOrEqual(0);
  expect(editBounds!.x + editBounds!.width).toBeLessThanOrEqual(390);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: testInfo.outputPath("codex-forked-session-mobile.png"),
    fullPage: true,
  });

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(sourceUrl);
  await page
    .getByRole("button", { name: "Edit from this message" })
    .click();
  await expect(composer).toHaveValue(prompt, { timeout: 30_000 });
  await expect(page).toHaveURL(sourceUrl);
  await expect(composer).toBeFocused();
  await expect
    .poll(() =>
      composer.evaluate((element) => {
        const textarea = element as HTMLTextAreaElement;
        return [textarea.selectionStart, textarea.selectionEnd];
      }),
    )
    .toEqual([prompt.length, prompt.length]);
  await expect(
    page.getByRole("region", { name: "Read-only Codex session" }),
  ).toHaveCount(0);
  await expect(
    page.getByTestId("agent-message-list").getByText(prompt, { exact: true }),
  ).toHaveCount(0);
  await expect(
    page
      .getByTestId("agent-message-list")
      .getByText("OVERTCHAT_CODEX_E2E_OK", { exact: true }),
  ).toHaveCount(0);
  await composer.press("Enter");
  await expect(
    page.getByText("OVERTCHAT_CODEX_E2E_OK", { exact: true }),
  ).toBeVisible({ timeout: 150_000 });
  await expect(composer).toBeEnabled({ timeout: 30_000 });
  expect(browserErrors).toEqual([]);
});

test("connect to Oh My Pi through an existing SSH alias", async ({
  page,
}, testInfo) => {
  test.setTimeout(180_000);
  test.skip(
    process.env.RUN_OMP_SSH_E2E !== "1",
    "Set RUN_OMP_SSH_E2E=1 on a machine with a working OMP SSH alias.",
  );

  const sshAlias = process.env.OMP_SSH_ALIAS ?? "macbook";
  const remoteWorkspace =
    process.env.OMP_SSH_WORKSPACE ?? "/Users/yash";
  const browserErrors: string[] = [];
  page.on("pageerror", (error) => browserErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") browserErrors.push(message.text());
  });

  await page.goto(await setupUrl());
  await page.locator("#name").fill("OMP SSH E2E Admin");
  await page
    .locator("#email")
    .fill("omp-ssh-admin@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/", { timeout: 15_000 });

  await startHostConnector(page, testInfo);
  await page.getByRole("button", { name: "Add workspace" }).click();
  const dialog = page.getByRole("dialog", { name: "Add workspace" });
  await dialog
    .getByLabel("Workspace machine")
    .getByText("SSH host", { exact: true })
    .click();

  const sshHost = dialog
    .getByRole("button")
    .filter({ hasText: sshAlias })
    .first();
  await expect(sshHost).toBeVisible({ timeout: 30_000 });
  await sshHost.click();
  await enterWorkspacePath(dialog, remoteWorkspace);
  await expect(dialog.getByText("Oh My Pi", { exact: true })).toBeVisible({
    timeout: 30_000,
  });
  await dialog
    .getByRole("button", { name: "Add workspace", exact: true })
    .click();
  await expect(page.getByText("Agent workspace added")).toBeVisible({
    timeout: 150_000,
  });
  await expect(
    page.getByTitle(remoteWorkspace, { exact: true }),
  ).toBeVisible();

  const remoteWorkspaceName = path.basename(remoteWorkspace);
  await page
    .getByRole("button", {
      name: `Expand ${remoteWorkspaceName}`,
      exact: true,
    })
    .click();
  await page
    .getByRole("button", {
      name: `New session in ${remoteWorkspaceName}`,
      exact: true,
    })
    .click();
  await openAgentDraft(page, "Oh My Pi", "omp");
  await expect(page.getByRole("heading", { name: "New Oh My Pi session" })).toBeVisible();
  const draftComposer = page.getByTestId("agent-composer");
  await expect(draftComposer.getByTestId("agent-model-effort-trigger")).toBeVisible({
    timeout: 30_000,
  });
  await draftComposer.getByRole("combobox").fill("/model");
  await draftComposer.getByRole("combobox").press("Enter");
  await page.waitForURL(
    (url) => url.pathname.startsWith("/agents/") && url.pathname !== "/agents/new",
    { timeout: 150_000 },
  );
  await expect(page.getByText("New Oh My Pi session")).toBeVisible({
    timeout: 150_000,
  });

  const composer = page.getByTestId("agent-composer").getByRole("combobox");
  await expect(page.getByText(/Current model:/)).toBeVisible({
    timeout: 30_000,
  });

  const previousUrl = page.url();
  await composer.fill("/new");
  await composer.press("Enter");
  await page.waitForURL(
    (url) =>
      url.pathname.startsWith("/agents/") && url.href !== previousUrl,
    { timeout: 30_000 },
  );
  await expect(page.getByText("New Oh My Pi session")).toBeVisible();
  expect(browserErrors).toEqual([]);
});
