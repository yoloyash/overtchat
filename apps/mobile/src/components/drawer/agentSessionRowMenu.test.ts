import { expect, it, vi } from "vitest";
import { i18n } from "@overtchat/shared/i18n";
import type { AgentConnectionListItem } from "@overtchat/agent-bridge";
import type { AgentAttentionItem } from "@/lib/agents/attention";
import { groupWorkspaces } from "@/lib/agents/workspaces";
import {
  agentSessionRowMenuItems,
  type AgentSessionRowMenuInput,
} from "./agentSessionRowMenu";

const group = groupWorkspaces([
  {
    id: "codex",
    provider: "codex",
    executable: "codex",
    detectedVersion: null,
    lastValidatedAt: null,
    host: {
      id: "host",
      connectorId: "connector",
      name: "This machine",
      transport: "local",
      sshAlias: null,
    },
    workspaces: [
      {
        id: "workspace",
        path: "/project",
        name: "Project",
        sessions: [
          {
            id: "session",
            providerSessionId: "native-session",
            name: "Session",
            firstMessage: null,
            messageCount: 2,
            createdAt: 1,
            modifiedAt: 1,
            runtimeStatus: "idle",
            lastTurn: { outcome: "completed", startedAt: 10, endedAt: 40 },
            readTurnEndedAt: 40,
            pinOrder: null,
          },
        ],
      },
    ],
  } satisfies AgentConnectionListItem,
])[0]!;

const entry: AgentAttentionItem = {
  item: group.sessions[0]!,
  group,
  state: "idle",
  since: 1,
};

function menu(overrides: Partial<AgentSessionRowMenuInput> = {}) {
  return agentSessionRowMenuItems(
    {
      entry,
      renameSupported: true,
      onSetRead: vi.fn(),
      onSetPinned: vi.fn(),
      onRename: vi.fn(),
      onOpenWorkspace: vi.fn(),
      ...overrides,
    },
    i18n.t,
  );
}

it("offers rename between pinning and the workspace", () => {
  const onRename = vi.fn();
  const items = menu({ onRename });
  expect(items.map((item) => item.key)).toEqual([
    "read",
    "pin",
    "rename",
    "workspace",
  ]);
  expect(items[2]!.label).toBe("Rename session");
  items[2]!.onSelect();
  expect(onRename).toHaveBeenCalledOnce();
});

it("hides rename when the provider cannot name sessions", () => {
  expect(menu({ renameSupported: false }).map((item) => item.key)).toEqual([
    "read",
    "pin",
    "workspace",
  ]);
});
