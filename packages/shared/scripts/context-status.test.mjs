import assert from "node:assert/strict";
import { test } from "node:test";
import {
  contextCompactionMarker,
  contextCompactionText,
} from "../src/context-status.ts";

const t = (key, values) => (values ? `${key} ${JSON.stringify(values)}` : key);
const checkpoint = { version: 1, summary: " The launch code is ORCHID-47. ", boundaryMessageId: "u2" };
const stats = { beforeTokens: 48200, afterTokens: 6100 };

test("a reply that compacted is marked with its numbers and summary", () => {
  assert.deepEqual(
    contextCompactionMarker({
      contextStatus: "compacted",
      contextCompaction: stats,
      contextCheckpoint: checkpoint,
    }),
    { state: "auto", stats, summary: "The launch code is ORCHID-47." },
  );
  assert.deepEqual(contextCompactionMarker({ contextStatus: "manual-compacted" }), {
    state: "manual",
  });
});

test("a reply that only carries an earlier checkpoint is not marked", () => {
  assert.equal(contextCompactionMarker({ contextCheckpoint: checkpoint }), null);
  assert.equal(contextCompactionMarker(undefined), null);
  assert.equal(contextCompactionMarker({ contextStatus: "manual-compacting" }), null);
});

test("a compaction that shortened tool results alone is still marked", () => {
  assert.deepEqual(
    contextCompactionMarker({ contextStatus: "compacted", contextCompaction: stats }),
    { state: "auto", stats },
  );
});

test("the streaming reply is marked from its live status", () => {
  assert.deepEqual(contextCompactionMarker(undefined, "compacting"), { state: "running" });
  assert.deepEqual(contextCompactionMarker(undefined, "manual-compacting"), { state: "running" });
  assert.deepEqual(contextCompactionMarker(undefined, "compacted"), { state: "auto" });
  // A continued reply that compacts again shows the new run.
  assert.deepEqual(
    contextCompactionMarker({ contextStatus: "compacted", contextCompaction: stats }, "compacting"),
    { state: "running" },
  );
  // Metadata that arrived during the stream adds the numbers.
  assert.deepEqual(
    contextCompactionMarker({ contextStatus: "compacted", contextCompaction: stats }, "compacted"),
    { state: "auto", stats },
  );
});

test("numbers that do not describe a reduction are left out", () => {
  for (const contextCompaction of [
    { beforeTokens: 100, afterTokens: 100 },
    { beforeTokens: 100, afterTokens: -1 },
    { beforeTokens: "100", afterTokens: 10 },
    { beforeTokens: Infinity, afterTokens: 10 },
    null,
  ]) {
    assert.deepEqual(contextCompactionMarker({ contextStatus: "compacted", contextCompaction }), {
      state: "auto",
    });
  }
});

test("the wording matches the agent compaction divider", () => {
  assert.deepEqual(contextCompactionText({ state: "running" }, t, "en-US"), {
    label: "agents.compaction.running",
    detail: null,
  });
  assert.deepEqual(contextCompactionText({ state: "auto", stats }, t, "en-US"), {
    label: "agents.compaction.auto",
    detail: 'agents.compaction.tokensBeforeAfter {"before":"48,200","after":"6,100"}',
  });
  assert.equal(contextCompactionText({ state: "manual" }, t, "en-US").label, "agents.compaction.manual");
});
