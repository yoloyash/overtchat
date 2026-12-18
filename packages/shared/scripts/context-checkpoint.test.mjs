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

const ckpt = (boundaryMessageId) => ({
  version: 2,
  summary: "Summary",
  boundaryMessageId,
  stats,
});

test("places the card on the reply that compacted and keeps the manual flag", () => {
  const messages = [
    message("u1", "user"),
    message("a1", "assistant"),
    message("u2", "user"),
    message("a2", "assistant", {
      contextStatus: "manual-compacted",
      contextCheckpoint: ckpt("u2"),
    }),
  ];
  const markers = contextCheckpointMarkers(messages);
  assert.deepEqual([...markers.keys()], ["a2"]);
  const marker = markers.get("a2");
  assert.equal(marker.boundaryIndex, 2);
  assert.equal(marker.ownerIndex, 3);
  assert.equal(marker.manual, true);
});

test("later replies that only carry the checkpoint get no card", () => {
  const markers = contextCheckpointMarkers([
    message("u1", "user"),
    message("a1", "assistant"),
    message("u2", "user"),
    message("a2", "assistant", {
      contextStatus: "compacted",
      contextCheckpoint: ckpt("u2"),
    }),
    message("u3", "user"),
    message("a3", "assistant", { contextCheckpoint: ckpt("u2") }),
  ]);
  assert.deepEqual([...markers.keys()], ["a2"]);
  assert.equal(markers.get("a2").manual, false);
});

test("keeps the card, without a message count, when the boundary is not loaded", () => {
  const markers = contextCheckpointMarkers([
    message("u1", "user"),
    message("a1", "assistant", {
      contextStatus: "compacted",
      contextCheckpoint: ckpt("older-than-history"),
    }),
  ]);
  assert.equal(markers.get("a1").boundaryIndex, null);
});

test("a boundary that is not an earlier user message gives no count", () => {
  const markers = contextCheckpointMarkers([
    message("a0", "assistant"),
    message("u1", "user"),
    message("a1", "assistant", {
      contextStatus: "compacted",
      contextCheckpoint: ckpt("a0"),
    }),
  ]);
  assert.equal(markers.get("a1").boundaryIndex, null);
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
