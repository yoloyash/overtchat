import type { UIMessage } from "ai";
import { describe, expect, it } from "vitest";
import {
  createContextCheckpoint,
  restoreContextCheckpoint,
} from "./context-checkpoint";
import { copyMessagesForFork, forkTitle } from "./fork";

function message(
  id: string,
  role: UIMessage["role"],
  text: string,
  metadata?: Record<string, unknown>,
): UIMessage {
  return {
    id,
    role,
    parts: [{ type: "text", text }],
    ...(metadata ? { metadata } : {}),
  };
}

function numberedIds() {
  let next = 0;
  return () => `copy-${++next}`;
}

describe("forkTitle", () => {
  it("marks the title of the chat it came from", () => {
    expect(forkTitle("Trip plan")).toBe("Trip plan (fork)");
    expect(forkTitle("Trip plan (fork)")).toBe("Trip plan (fork) (fork)");
  });

  it("leaves a chat without a title untitled", () => {
    expect(forkTitle(null)).toBeNull();
    expect(forkTitle("   ")).toBeNull();
  });

  it("keeps the mark within the title limit", () => {
    const title = forkTitle("x".repeat(200));
    expect(title).toHaveLength(200);
    expect(title?.endsWith(" (fork)")).toBe(true);
  });
});

describe("copyMessagesForFork", () => {
  it("gives every message a new ID and keeps the rest", () => {
    const source = [
      message("q1", "user", "Question"),
      message("a1", "assistant", "Answer", { stats: { totalTokens: 12 } }),
    ];
    const copies = copyMessagesForFork(source, numberedIds());

    expect(copies).toEqual([
      { id: "copy-1", role: "user", parts: source[0].parts },
      {
        id: "copy-2",
        role: "assistant",
        parts: source[1].parts,
        metadata: { stats: { totalTokens: 12 } },
      },
    ]);
    expect(source.map(({ id }) => id)).toEqual(["q1", "a1"]);
  });

  it("points a submitted interface action at the copy of its message", () => {
    const action = { messageId: "a1", toolCallId: "call", message: "Chosen" };
    const copies = copyMessagesForFork(
      [
        message("q1", "user", "Question"),
        message("a1", "assistant", "Pick one"),
        message("q2", "user", "Chosen", { openuiAction: action }),
        message("a2", "assistant", "Done"),
      ],
      numberedIds(),
    );

    expect(copies[2].metadata).toEqual({
      openuiAction: { ...action, messageId: "copy-2" },
    });
  });

  it("drops an interface action whose message is not in the copy", () => {
    const copies = copyMessagesForFork(
      [
        message("q1", "user", "Chosen", {
          openuiAction: { messageId: "gone", toolCallId: "call", message: "Chosen" },
          responseStyle: "voice-v1",
        }),
        message("a1", "assistant", "Done"),
      ],
      numberedIds(),
    );

    expect(copies[0].metadata).toEqual({ responseStyle: "voice-v1" });
  });

  it("carries a context checkpoint so the copy still starts from its summary", () => {
    const source = [
      message("q1", "user", "Old question"),
      message("a1", "assistant", "Old answer"),
      message("q2", "user", "New question"),
    ];
    source.push(
      message("a2", "assistant", "New answer", {
        contextCheckpoint: createContextCheckpoint(source, "q2", "Summary", {
          beforeTokens: 9_000,
          afterTokens: 1_200,
          budgetTokens: 10_000,
        }),
      }),
    );
    expect(restoreContextCheckpoint(source).checkpoint?.summary).toBe("Summary");

    const copies = copyMessagesForFork(source, numberedIds());
    const restored = restoreContextCheckpoint(copies);

    expect(restored.checkpoint).toMatchObject({
      summary: "Summary",
      boundaryMessageId: "copy-3",
      stats: {
        beforeTokens: 9_000,
        afterTokens: 1_200,
        budgetTokens: 10_000,
      },
    });
    expect(restored.messages.map(({ id }) => id)).toEqual(["copy-3", "copy-4"]);
  });

  it("drops a checkpoint that did not hold in the source", () => {
    const copies = copyMessagesForFork(
      [
        message("q1", "user", "Old question"),
        message("a1", "assistant", "Old answer"),
        message("q2", "user", "New question"),
        message("a2", "assistant", "New answer", {
          contextCheckpoint: {
            version: 1,
            summary: "Summary",
            boundaryMessageId: "q2",
            prefixHash: "not-the-hash",
          },
        }),
      ],
      numberedIds(),
    );

    expect(copies[3].metadata).toEqual({});
    expect(restoreContextCheckpoint(copies).checkpoint).toBeUndefined();
  });
});
