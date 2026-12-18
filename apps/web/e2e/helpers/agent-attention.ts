import type { Page } from "@playwright/test";
import type {
  AgentConnectionListItem,
  AgentSessionDirectoryEntry,
  AgentSessionListItem,
} from "@overtchat/agent-bridge";
import {
  withAgentSessionPin,
  type AgentSessionPinChange,
} from "@overtchat/shared/agent-attention";
import { setupUrl } from "./database";

/** Agents in every attention state, for specs that script the session list. */
const now = Date.now();

function session(
  id: string,
  name: string,
  overrides: Partial<AgentSessionListItem> = {},
): AgentSessionListItem {
  return {
    id,
    providerSessionId: `native-${id}`,
    name,
    firstMessage: null,
    messageCount: 2,
    createdAt: now - 3_600_000,
    modifiedAt: now - 3_600_000,
    runtimeStatus: "idle",
    pinOrder: null,
    ...overrides,
  };
}

export function agentAttentionFixture(): AgentConnectionListItem[] {
  return [
    {
      id: "codex",
      provider: "codex",
      executable: "codex",
      detectedVersion: "1.0",
      lastValidatedAt: null,
      host: {
        id: "local-host",
        connectorId: "connector",
        name: "This machine",
        transport: "local",
        sshAlias: null,
      },
      workspaces: [
        {
          id: "codex-app",
          name: "app",
          path: "/srv/app",
          sessions: [
            session("approval", "Upgrade the parser", {
              runtimeStatus: "running",
              turnStartedAt: now - 120_000,
              attention: {
                kind: "approval",
                id: "request",
                requestedAt: now - 60_000,
                title: "Allow Bash",
                detail: "npm ci",
              },
            }),
            session("failed", "Fix the flaky test", {
              lastTurn: {
                outcome: "failed",
                startedAt: now - 600_000,
                endedAt: now - 500_000,
                error: "Rate limit reached",
              },
            }),
            session("working", "Write the docs", {
              runtimeStatus: "running",
              turnStartedAt: now - 75_000,
            }),
          ],
        },
        { id: "codex-site", name: "site", path: "/srv/site", sessions: [] },
      ],
    },
    {
      id: "omp",
      provider: "omp",
      executable: "omp",
      detectedVersion: "1.0",
      lastValidatedAt: null,
      // Every connection has its own host row, even on the same machine.
      host: {
        id: "omp-host",
        connectorId: "connector",
        name: "This machine",
        transport: "local",
        sshAlias: null,
      },
      // The same folder as codex-site, reachable with another agent.
      workspaces: [
        { id: "omp-site", name: "site", path: "/srv/site", sessions: [] },
      ],
    },
    {
      id: "claude",
      provider: "claude",
      executable: "claude",
      detectedVersion: "1.0",
      lastValidatedAt: null,
      host: {
        id: "ssh-host",
        connectorId: "connector",
        name: "home-server",
        transport: "ssh",
        sshAlias: "home-server",
      },
      workspaces: [
        // A folder of the same name on another machine.
        { id: "claude-site", name: "site", path: "/srv/site", sessions: [] },
        {
          id: "claude-api",
          name: "api",
          path: "/srv/api",
          sessions: [
            session("ready", "Add pagination", {
              firstMessage: "Page through /items with a cursor",
              lastTurn: {
                outcome: "completed",
                startedAt: now - 300_000,
                endedAt: now - 240_000,
                preview: "Added cursor pagination to /items.",
              },
            }),
            session("seen", "Old refactor", {
              lastTurn: {
                outcome: "completed",
                startedAt: now - 7_200_000,
                endedAt: now - 7_000_000,
              },
              readTurnEndedAt: now - 7_000_000,
            }),
          ],
        },
      ],
    },
  ];
}

function directory(
  connections: AgentConnectionListItem[],
): AgentSessionDirectoryEntry[] {
  return connections.flatMap((connection) =>
    connection.workspaces.flatMap((workspace) =>
      workspace.sessions.map((item) => ({
        sessionId: item.id,
        runtimeStatus: item.runtimeStatus,
        turnStartedAt: item.turnStartedAt ?? null,
        attention: item.attention ?? null,
        lastTurn: item.lastTurn ?? null,
      })),
    ),
  );
}

export type AgentPresenceHeartbeat = {
  clientId: string;
  visible: boolean;
  viewing: string | null;
  notify: boolean;
  idleMs?: number;
};

/**
 * Signs in as an admin with the fixture's sessions scripted into the list
 * and event stream. `streamed` is sent after the snapshot, as the server
 * sends an alert; a function is asked again each time the page reconnects,
 * a few seconds after each response ends.
 */
export async function setupAgentAttention(
  page: Page,
  connections = agentAttentionFixture(),
  streamed: string | (() => string) = "",
) {
  const reads: Array<{ sessionId: string; read: boolean }> = [];
  const pins: Array<{ sessionId: string; change: AgentSessionPinChange }> = [];
  const presence: AgentPresenceHeartbeat[] = [];
  await page.context().route((url) => url.pathname === "/api/agent-connections", (route) =>
    route.fulfill({ json: { connections } }),
  );
  await page.context().route("**/api/agent-connections/events*", (route) =>
    route.fulfill({
      contentType: "text/event-stream",
      body: `event: snapshot\ndata: ${JSON.stringify({ sessions: directory(connections) })}\n\n${
        typeof streamed === "function" ? streamed() : streamed
      }`,
    }),
  );
  await page.context().route("**/api/agent-presence", (route) => {
    presence.push(route.request().postDataJSON() as AgentPresenceHeartbeat);
    return route.fulfill({ status: 204 });
  });
  // What each machine has: this machine also has Claude Code, home-server only it.
  await page.context().route("**/api/agent-connections/discover?*", (route) => {
    const target = route.request().postDataJSON() as {
      transport: "local" | "ssh";
    };
    const ready = target.transport === "local" ? ["claude", "codex", "omp"] : ["claude"];
    return route.fulfill({
      json: {
        snapshot: {
          target: { connectorId: "connector", ...target },
          providers: ["claude", "codex", "hermes", "omp", "opencode", "pi"].map((provider) =>
            ready.includes(provider)
              ? { provider, status: "ready", executable: provider, version: "1", shellMode: "login" }
              : { provider, status: "unavailable" },
          ),
          refreshedAt: 1,
        },
      },
    });
  });
  await page
    .context()
    .route("**/api/agent-workspaces/*/git-status", (route) =>
      route.fulfill({ json: { status: { isGit: false } } }),
    );
  await page
    .context()
    .route("**/api/agent-workspaces/*/catalog?*", (route) =>
      route.fulfill({
        json: {
          provider: new URL(route.request().url()).searchParams.get("provider"),
          models: [],
          modes: [],
        },
      }),
    );
  await page.context().route("**/api/agent-sessions/*/read", (route) => {
    const sessionId = new URL(route.request().url()).pathname.split("/").at(-2)!;
    const { read } = route.request().postDataJSON() as { read: boolean };
    reads.push({ sessionId, read });
    for (const item of connections.flatMap((connection) =>
      connection.workspaces.flatMap((workspace) => workspace.sessions),
    )) {
      if (item.id === sessionId && item.lastTurn) {
        item.readTurnEndedAt = read ? item.lastTurn.endedAt : item.lastTurn.endedAt - 1;
      }
    }
    return route.fulfill({ status: 204 });
  });
  await page.context().route("**/api/agent-sessions/*/pin", (route) => {
    const sessionId = new URL(route.request().url()).pathname.split("/").at(-2)!;
    const change = route.request().postDataJSON() as AgentSessionPinChange;
    pins.push({ sessionId, change });
    // The list keeps the order, as the server does.
    connections.splice(
      0,
      connections.length,
      ...withAgentSessionPin(connections, sessionId, change),
    );
    return route.fulfill({ status: 204 });
  });
  await page.goto(await setupUrl());
  await page.locator("#name").fill("Attention Admin");
  await page.locator("#email").fill("attention-admin@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/");
  return { reads, pins, presence };
}

/** Starts the agents sidebar grouped by workspace unless the test regroups it. */
export async function groupAgentsByWorkspace(page: Page) {
  await page.addInitScript((key) => {
    if (localStorage.getItem(key) === null) {
      localStorage.setItem(key, JSON.stringify("workspace"));
    }
  }, "overtchat:agent-sidebar-grouping");
}
