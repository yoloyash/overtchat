import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { parseHTML } from "linkedom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { AgentRuntimeStatus, AgentTurnSummary } from "@overtchat/agent-bridge";

const mocks = vi.hoisted(() => ({
  lastTurn: null as AgentTurnSummary | null,
  fetchConnections: vi.fn(),
  recordAgentTurn: vi.fn(),
  prompt: vi.fn(),
}));
vi.mock("@/lib/api", () => ({ getApiBase: () => "https://chat.example" }));
vi.mock("@/lib/queries/agents", () => ({ fetchAgentConnections: mocks.fetchConnections }));
vi.mock("@/lib/agents/workspaces", () => ({
  groupWorkspaces: (connections: unknown) => connections,
  findAgentSession: (_: unknown, id: string) =>
    id === "session" ? { item: { session: { lastTurn: mocks.lastTurn } } } : null,
}));
vi.mock("@/lib/storeReview", () => ({
  recordAgentTurn: mocks.recordAgentTurn,
  useStoreReviewPrompt: mocks.prompt,
}));

import { useAgentTurnReview } from "./turnReview";

let root: Root;
let client: QueryClient;
function Probe({ status }: { status: AgentRuntimeStatus | undefined }) {
  useAgentTurnReview("session", status, true);
  return null;
}
const draw = (status: AgentRuntimeStatus | undefined) =>
  act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <Probe status={status} />
      </QueryClientProvider>,
    );
    await new Promise((resolve) => setTimeout(resolve, 5));
  });
/** When the rating prompt was last told a reply finished; 0 is never. */
const momentToAsk = () => mocks.prompt.mock.lastCall![0] as number;
const turn = (outcome: AgentTurnSummary["outcome"]): AgentTurnSummary => ({
  outcome,
  startedAt: 1,
  endedAt: 2,
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.lastTurn = null;
  mocks.fetchConnections.mockResolvedValue([]);
  mocks.recordAgentTurn.mockImplementation((t: AgentTurnSummary) => t.outcome === "completed");
  const { document, window } = parseHTML("<!doctype html><html><body><div id='root'></div></body></html>");
  for (const [key, value] of Object.entries({ document, window, IS_REACT_ACT_ENVIRONMENT: true }))
    vi.stubGlobal(key, value);
  root = createRoot(document.getElementById("root") as unknown as HTMLElement);
  client = new QueryClient();
});
afterEach(async () => {
  await act(async () => root.unmount());
  client.clear();
  vi.unstubAllGlobals();
});

it("offers the moment after a turn that finished on screen, by the server's outcome", async () => {
  await draw("running");
  expect(mocks.fetchConnections).not.toHaveBeenCalled();
  mocks.lastTurn = turn("completed");
  await draw("idle");
  expect(mocks.recordAgentTurn).toHaveBeenCalledExactlyOnceWith(mocks.lastTurn);
  expect(momentToAsk()).toBeGreaterThan(0);
});

it.each(["failed", "stopped"] as const)("lets a %s turn pass", async (outcome) => {
  await draw("running");
  mocks.lastTurn = turn(outcome);
  await draw("idle");
  expect(mocks.recordAgentTurn).toHaveBeenCalledTimes(1);
  expect(momentToAsk()).toBe(0);
});

it("counts a turn that finished while away without asking on return", async () => {
  await draw("running");
  await draw(undefined);
  mocks.lastTurn = turn("completed");
  await draw("idle");
  expect(mocks.recordAgentTurn).toHaveBeenCalledTimes(1);
  expect(momentToAsk()).toBe(0);
});

it("does nothing when the list cannot be read", async () => {
  mocks.fetchConnections.mockRejectedValue(new Error("offline"));
  await draw("running");
  await draw("idle");
  expect(mocks.recordAgentTurn).not.toHaveBeenCalled();
  expect(momentToAsk()).toBe(0);
});
