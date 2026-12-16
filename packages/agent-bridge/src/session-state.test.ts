import { describe, expect, it } from "vitest";
import type { AgentRuntimeSnapshot } from "./agents";
import { isAgentRuntimeEnvelope } from "./index";
import { applyAgentRuntimeEnvelope } from "./state";
import {
  AGENT_SESSION_STATE_EVENT,
  agentSessionStateChanges,
  applyAgentSessionState,
  isAgentSessionStateEvent,
} from "./session-state";

function snapshot(patch: Partial<AgentRuntimeSnapshot> = {}): AgentRuntimeSnapshot {
  return {
    sessionId: "session",
    provider: "claude",
    capabilities: { steer: true },
    status: "idle",
    activeTurn: null,
    state: { isStreaming: false, modeId: "default" },
    messages: [{ role: "user", content: "hello", timestamp: 1 }],
    models: [{ id: "one", name: "One" }],
    commands: [{ name: "help", source: "builtin" }],
    queuedMessages: [],
    stats: {
      sessionFile: null,
      sessionId: null,
      userMessages: 1,
      assistantMessages: 0,
      toolCalls: 0,
      toolResults: 0,
      totalMessages: 1,
      tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
      cost: 0,
    },
    ...patch,
  } as AgentRuntimeSnapshot;
}

describe("session state events", () => {
  it("is null when nothing but the rows differs", () => {
    const held = snapshot();
    expect(
      agentSessionStateChanges(held, {
        ...structuredClone(held),
        messages: [],
      }),
    ).toBeNull();
  });

  it("carries the fields and state keys that changed, and always the queue", () => {
    const held = snapshot({
      state: { isStreaming: true, modeId: "default", scratch: 1 },
      error: "Failed.",
    });
    const current = snapshot({
      status: "running",
      activeTurn: { startedAt: 7 },
      state: { isStreaming: true, modeId: "plan", goal: null },
    });

    expect(agentSessionStateChanges(held, current)).toEqual({
      type: AGENT_SESSION_STATE_EVENT,
      session: {
        status: "running",
        activeTurn: { startedAt: 7 },
        error: null,
        queuedMessages: [],
      },
      state: { modeId: "plan", goal: null },
      removedState: ["scratch"],
    });
  });

  it("takes a replica to the current state and leaves its rows and window alone", () => {
    const held = {
      ...snapshot({
        status: "running",
        activeTurn: { startedAt: 7 },
        state: { isStreaming: true, scratch: 1 },
        pendingInteraction: { type: "interaction_request", id: "q", method: "confirm" },
        error: "Failed.",
      }),
      history: { beforeCursor: "older" },
    };
    const current = snapshot({
      commands: [],
      state: { isStreaming: false, sessionName: "Named" },
      readOnly: { reason: "Held elsewhere.", retryable: true },
    });
    const event = agentSessionStateChanges(held, current)!;

    // What a client receives is the event after a trip through JSON.
    const applied = applyAgentRuntimeEnvelope(held, {
      epoch: "epoch",
      sequence: 2,
      type: "runtime_event",
      data: JSON.parse(JSON.stringify(event)),
    })!;

    expect(applied).toEqual({ ...current, messages: held.messages, history: held.history });
    expect(applied.messages).toBe(held.messages);
    expect("error" in applied || "pendingInteraction" in applied).toBe(false);
    expect(agentSessionStateChanges(applied, current)).toBeNull();
  });

  it("sets a turn that ended to null instead of removing the field", () => {
    const held = snapshot({ status: "running", activeTurn: { startedAt: 7 } });
    const event = agentSessionStateChanges(held, snapshot())!;

    expect(event.session).toEqual({
      status: "idle",
      activeTurn: null,
      queuedMessages: [],
    });
    expect(applyAgentSessionState(held, event).activeTurn).toBeNull();
  });

  it("restates the queue, so a replica that set its own is put right", () => {
    const held = snapshot({ status: "running", activeTurn: { startedAt: 7 } });
    const event = agentSessionStateChanges(held, snapshot())!;
    const stale = {
      ...held,
      queuedMessages: [{ id: "sent", message: "Next", status: "sending" }],
    } as AgentRuntimeSnapshot;

    expect(applyAgentSessionState(stale, event).queuedMessages).toEqual([]);
  });

  it("rejects an event whose fields have the wrong shape", () => {
    const envelope = (data: Record<string, unknown>) => ({
      epoch: "epoch",
      sequence: 1,
      type: "runtime_event",
      data: { type: AGENT_SESSION_STATE_EVENT, ...data },
    });
    for (const data of [
      { session: { status: "sleeping" } },
      { session: { status: null } },
      { session: { commands: {} } },
      { session: { activeTurn: { startedAt: "now" } } },
      { session: [] },
      { state: [] },
      { removedState: [1] },
    ]) {
      expect(isAgentSessionStateEvent({ type: AGENT_SESSION_STATE_EVENT, ...data })).toBe(false);
      expect(isAgentRuntimeEnvelope(envelope(data))).toBe(false);
      expect(applyAgentRuntimeEnvelope(snapshot(), envelope(data) as never)).toEqual(snapshot());
    }
    expect(isAgentRuntimeEnvelope(envelope({ session: { error: null }, state: { a: 1 } }))).toBe(true);
  });
});
