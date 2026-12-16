import { describe, expect, it } from "vitest";
import type { AgentRuntimeSnapshot } from "./agents";
import {
  agentHistoryAnchor,
  agentHistoryBefore,
  agentHistoryOffset,
  agentHistoryPage,
  isAgentHistorySearch,
  omitRuntimeEventImageData,
  omitSnapshotImageData,
  omitToolResultImageData,
  omitTranscriptImageData,
  windowAgentSnapshot,
} from "./transcript";
import { prependAgentHistoryPage } from "./replica";

function snapshot(): AgentRuntimeSnapshot {
  return {
    sessionId: "session",
    status: "idle",
    messages: Array.from({ length: 35 }, (_, index) => [
      {
        id: `user-${index}`,
        role: "user",
        overtchatTurnId: `turn-${index}`,
        content: `prompt-${index}`,
      },
      {
        id: `answer-${index}`,
        role: "assistant",
        overtchatTurnId: `turn-${index}`,
        content: `answer-${index}`,
      },
    ]).flat(),
  } as AgentRuntimeSnapshot;
}

describe("agent transcript windows", () => {
  it("loads the latest ten prompts and reconstructs all history with stable cursors", () => {
    const original = snapshot();
    const cursor = { epoch: "epoch", sequence: 7 };
    let replica = {
      snapshot: windowAgentSnapshot(original, cursor.epoch),
      cursor,
    };
    expect(replica.snapshot.messages).toEqual(original.messages.slice(50));
    let pages = 0;
    while (replica.snapshot.history?.beforeCursor) {
      const page = agentHistoryPage(
        original,
        cursor,
        replica.snapshot.history.beforeCursor,
      );
      replica = prependAgentHistoryPage(replica, page) as typeof replica;
      pages++;
    }
    expect(pages).toBe(3);
    expect(replica.snapshot.messages).toEqual(original.messages);
    expect(original.history).toBeUndefined();
    expect(original.messages).toHaveLength(70);
  });

  it("retains a whole native turn with more than ten steered user messages", () => {
    const original = snapshot();
    original.messages = original.messages.map((m) => ({
      ...(m as object),
      overtchatTurnId: "one-native-turn",
    }));
    expect(windowAgentSnapshot(original, "epoch").messages).toEqual(
      original.messages,
    );
  });

  it("does not resurrect history after epoch changes, rewind, or a concurrent reset", () => {
    const original = snapshot();
    const cursor = { epoch: "epoch", sequence: 7 };
    const recent = windowAgentSnapshot(original, cursor.epoch);
    const anchor = recent.history!.beforeCursor!;
    const page = agentHistoryPage(original, cursor, anchor);
    expect(() =>
      agentHistoryPage(original, { ...cursor, epoch: "new" }, anchor),
    ).toThrow("history changed");
    expect(() =>
      agentHistoryPage(
        { ...original, messages: original.messages.slice(5) },
        cursor,
        anchor,
      ),
    ).toThrow("history changed");
    expect(() =>
      prependAgentHistoryPage(
        { snapshot: recent, cursor: { epoch: "new", sequence: 7 } },
        page,
      ),
    ).toThrow("history changed");
    expect(() =>
      prependAgentHistoryPage(
        {
          snapshot: { ...recent, history: { beforeCursor: "another-page" } },
          cursor,
        },
        page,
      ),
    ).toThrow("history changed");
    expect(
      prependAgentHistoryPage(
        { snapshot: recent, cursor: { ...cursor, sequence: 8 } },
        page,
      ).cursor!.sequence,
    ).toBe(8);
  });
});

describe("agent transcript search", () => {
  it("offers exactly the messages a client has not loaded, however many pages it has", () => {
    const original = snapshot();
    const cursor = { epoch: "epoch", sequence: 7 };
    let replica = {
      snapshot: windowAgentSnapshot(original, cursor.epoch),
      cursor,
    };
    expect(agentHistoryOffset(original)).toBe(0);
    while (replica.snapshot.history?.beforeCursor) {
      const anchor = replica.snapshot.history.beforeCursor;
      const offset = agentHistoryOffset(replica.snapshot);
      expect(agentHistoryAnchor(anchor)).toEqual({
        epoch: cursor.epoch,
        before: offset,
      });
      // The loaded window starts where the unloaded messages end.
      expect(original.messages.slice(offset)).toEqual(
        replica.snapshot.messages,
      );
      expect(agentHistoryBefore(original, cursor, anchor)).toEqual(
        original.messages.slice(0, offset),
      );
      replica = prependAgentHistoryPage(
        replica,
        agentHistoryPage(original, cursor, anchor),
      ) as typeof replica;
    }
    expect(agentHistoryOffset(replica.snapshot)).toBe(0);
  });

  it("refuses an anchor from a transcript that has since changed", () => {
    const original = snapshot();
    const cursor = { epoch: "epoch", sequence: 7 };
    const anchor = windowAgentSnapshot(original, cursor.epoch).history!
      .beforeCursor!;
    expect(() =>
      agentHistoryBefore(original, { ...cursor, epoch: "new" }, anchor),
    ).toThrow("history changed");
    expect(() =>
      agentHistoryBefore(
        { ...original, messages: original.messages.slice(5) },
        cursor,
        anchor,
      ),
    ).toThrow("history changed");
    // An anchor this connector never wrote is refused the same way.
    for (const unreadable of ["not json", "null", "7", "{}"]) {
      expect(() => agentHistoryBefore(original, cursor, unreadable)).toThrow(
        "history changed",
      );
    }
  });

  it("reads an unreadable anchor as nothing unloaded", () => {
    const original = snapshot();
    for (const beforeCursor of [
      "not json",
      "null",
      '{"epoch":"epoch","before":-3}',
      '{"before":4}',
      "{}",
    ]) {
      expect(agentHistoryAnchor(beforeCursor)).toBeNull();
      expect(
        agentHistoryOffset({ ...original, history: { beforeCursor } }),
      ).toBe(0);
    }
    expect(agentHistoryAnchor(null)).toBeNull();
  });

  it("accepts only ordered matches with a positive count", () => {
    const search = {
      sessionId: "session",
      cursor: { epoch: "epoch", sequence: 7 },
      anchor: "anchor",
      matches: [
        { index: 2, count: 1 },
        { index: 9, count: 3 },
      ],
      truncated: false,
    };
    expect(isAgentHistorySearch(search)).toBe(true);
    expect(isAgentHistorySearch({ ...search, matches: [] })).toBe(true);
    for (const matches of [
      [{ index: 9, count: 1 }, { index: 2, count: 1 }],
      [{ index: 2, count: 1 }, { index: 2, count: 1 }],
      [{ index: 2, count: 0 }],
      [{ index: -1, count: 1 }],
      [{ index: 1.5, count: 1 }],
      [null],
    ]) {
      expect(isAgentHistorySearch({ ...search, matches })).toBe(false);
    }
    expect(isAgentHistorySearch({ ...search, truncated: undefined })).toBe(false);
    expect(isAgentHistorySearch({ ...search, cursor: null })).toBe(false);
  });
});


describe("tool result images", () => {
  const bytes = "QUJD".repeat(2_048);
  const nested = {
    type: "image",
    source: { type: "base64", media_type: "image/png", data: bytes },
  };
  const flat = { type: "image", mimeType: "image/jpeg", data: bytes };
  const result = (content: unknown) => ({
    role: "toolResult",
    toolCallId: "call",
    toolName: "Read",
    content,
  });

  it("keeps each image's place and type without its bytes", () => {
    expect(
      omitToolResultImageData([
        { type: "text", text: "before" },
        nested,
        flat,
        { type: "image", data: bytes },
      ]),
    ).toEqual([
      { type: "text", text: "before" },
      { type: "image", mimeType: "image/png" },
      { type: "image", mimeType: "image/jpeg" },
      { type: "image" },
    ]);
  });

  it("returns what it was given when there is nothing to leave out", () => {
    const content = [
      { type: "text", text: "output" },
      { type: "image", mimeType: "image/png" },
      { type: "image", mimeType: "image/png", url: "/api/uploads/one" },
    ];
    expect(omitToolResultImageData(content)).toBe(content);
    expect(omitToolResultImageData("output")).toBe("output");
    const messages = [result(content), { role: "assistant", content: [] }];
    expect(omitTranscriptImageData(messages)).toBe(messages);
    const event = { type: "tool_execution_end", result: { content } };
    expect(omitRuntimeEventImageData(event)).toBe(event);
  });

  it("leaves an image a person attached in their message", () => {
    const asked = { role: "user", content: [{ type: "text", text: "Look" }, flat] };
    const answered = result([flat]);
    const bounded = omitTranscriptImageData([asked, answered]);
    expect(bounded[0]).toBe(asked);
    expect(bounded[1]).toEqual(result([{ type: "image", mimeType: "image/jpeg" }]));

    const saved = { ...snapshot(), messages: [asked, answered] };
    expect(omitSnapshotImageData(saved).messages).toEqual(bounded);
    expect(omitSnapshotImageData(snapshot())).toEqual(snapshot());
  });

  it("covers every place a provider event carries a tool result", () => {
    const marker = { type: "image", mimeType: "image/png" };
    expect(
      omitRuntimeEventImageData({
        type: "tool_execution_update",
        toolCallId: "call",
        partialResult: { content: [nested], details: { lines: 3 } },
      }),
    ).toEqual({
      type: "tool_execution_update",
      toolCallId: "call",
      partialResult: { content: [marker], details: { lines: 3 } },
    });
    expect(
      omitRuntimeEventImageData({
        type: "tool_execution_end",
        result: { content: [nested] },
      }),
    ).toEqual({ type: "tool_execution_end", result: { content: [marker] } });
    expect(
      omitRuntimeEventImageData({ type: "message_end", message: result([nested]) }),
    ).toEqual({ type: "message_end", message: result([marker]) });
    expect(
      omitRuntimeEventImageData({
        type: "turn_end",
        message: { role: "assistant", content: [] },
        toolResults: [result([nested])],
      }),
    ).toEqual({
      type: "turn_end",
      message: { role: "assistant", content: [] },
      toolResults: [result([marker])],
    });
    expect(
      omitRuntimeEventImageData({
        type: "agent_end",
        messages: [result([nested])],
      }),
    ).toEqual({ type: "agent_end", messages: [result([marker])] });
  });
});
