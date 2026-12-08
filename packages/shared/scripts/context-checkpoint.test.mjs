import assert from "node:assert/strict";
import { test } from "node:test";
import {
  contextCheckpointMarkers,
  readContextCheckpointMetadata,
  readContextTokenEstimate,
} from "../src/context-checkpoint.ts";

const stats = {
  beforeTokens: 48_000,
  afterTokens: 6_100,
  budgetTokens: 102_400,
};

function message(id, role, metadata) {
  return { id, role, ...(metadata ? { metadata } : {}) };
}

test("reads version 1 and version 2 checkpoints", () => {
  assert.deepEqual(
    readContextCheckpointMetadata({
      contextCheckpoint: {
        version: 1,
        summary: "Old summary",
        boundaryMessageId: "u1",
      },
    }),
    { version: 1, summary: "Old summary", boundaryMessageId: "u1" },
  );
  assert.deepEqual(
    readContextCheckpointMetadata({
      contextCheckpoint: {
        version: 2,
        summary: "New summary",
        boundaryMessageId: "u1",
        stats,
      },
    }),
    { version: 2, summary: "New summary", boundaryMessageId: "u1", stats },
  );
});

test("rejects malformed checkpoints and drops invalid stats", () => {
  assert.equal(readContextCheckpointMetadata(undefined), null);
  assert.equal(
    readContextCheckpointMetadata({
      contextCheckpoint: {
        version: 3,
        summary: "x",
        boundaryMessageId: "u1",
      },
    }),
    null,
  );
  assert.equal(
    readContextCheckpointMetadata({
      contextCheckpoint: {
        version: 2,
        summary: " ",
        boundaryMessageId: "u1",
      },
    }),
    null,
  );
  assert.equal(
    readContextCheckpointMetadata({
      contextCheckpoint: {
        version: 2,
        summary: "x",
        boundaryMessageId: "u1",
        stats: { ...stats, budgetTokens: 0 },
      },
    })?.stats,
    undefined,
  );
});

test("places a marker at the checkpoint boundary and keeps the manual flag", () => {
  const messages = [
    message("u1", "user"),
    message("a1", "assistant"),
    message("u2", "user"),
    message("a2", "assistant", {
      contextStatus: "manual-compacted",
      contextCheckpoint: {
        version: 2,
        summary: "Summary",
        boundaryMessageId: "u2",
        stats,
      },
    }),
  ];
  const markers = contextCheckpointMarkers(messages);
  assert.deepEqual([...markers.keys()], ["u2"]);
  const marker = markers.get("u2");
  assert.ok(marker);
  assert.equal(marker.boundaryIndex, 2);
  assert.equal(marker.ownerIndex, 3);
  assert.equal(marker.manual, true);
  assert.equal(marker.checkpoint.summary, "Summary");
});

test("keeps the card on the owning reply when the boundary is not loaded", () => {
  const messages = [
    message("u1", "user"),
    message("a1", "assistant", {
      contextStatus: "compacted",
      contextCheckpoint: {
        version: 2,
        summary: "Summary",
        boundaryMessageId: "older-than-history",
        stats,
      },
    }),
    message("u2", "user"),
    message("a2", "assistant"),
  ];
  const markers = contextCheckpointMarkers(messages);
  assert.deepEqual([...markers.keys()], ["a1"]);
  const marker = markers.get("a1");
  assert.ok(marker);
  assert.equal(marker.boundaryIndex, null);
  assert.equal(marker.ownerIndex, 1);
  assert.equal(marker.manual, false);
});

test("ignores checkpoints whose boundary is not a user message or comes later", () => {
  const checkpoint = (boundaryMessageId) => ({
    version: 2,
    summary: "Summary",
    boundaryMessageId,
    stats,
  });
  assert.equal(
    contextCheckpointMarkers([
      message("a1", "assistant"),
      message("u1", "user"),
      message("a2", "assistant", {
        contextCheckpoint: checkpoint("a1"),
      }),
    ]).size,
    0,
  );
  assert.equal(
    contextCheckpointMarkers([
      message("u1", "user"),
      message("a1", "assistant", { contextCheckpoint: checkpoint("u2") }),
      message("u2", "user"),
    ]).size,
    0,
  );
});

test("reads the saved context token estimate", () => {
  assert.equal(
    readContextTokenEstimate({ contextEstimate: { estimatedInputTokens: 6_100 } }),
    6_100,
  );
  assert.equal(
    readContextTokenEstimate({ contextEstimate: { estimatedInputTokens: 0 } }),
    null,
  );
  assert.equal(readContextTokenEstimate({}), null);
});
