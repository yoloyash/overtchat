import assert from "node:assert/strict";
import { test } from "node:test";
import {
  formatMcpToolValue,
  mcpToolValueSummary,
} from "../src/mcp-tool-presentation.ts";

test("summarizes structured MCP results without serializing them", () => {
  const result = {
    structuredContent: {
      success: true,
      entities: Array.from({ length: 43 }, () => ({
        toJSON() {
          assert.fail("the preview serialized a result object");
        },
      })),
    },
  };
  assert.equal(mcpToolValueSummary(result, true), "success: true · entities: [43]");
});

test("drops only duplicate text and keeps other MCP blocks and metadata", () => {
  const structuredContent = { entities: ["climate.living_room"] };
  const note = { type: "text", text: "Some rooms do not have a sensor." };
  const link = { type: "resource_link", uri: "file:///report.json", name: "Report" };
  const image = { type: "image", data: "AA==", mimeType: "image/png" };
  const result = {
    structuredContent,
    _meta: { cursor: "next" },
    content: [{ type: "text", text: JSON.stringify(structuredContent) }, note, link, image],
  };
  assert.deepEqual(JSON.parse(formatMcpToolValue(result, true)), {
    structuredContent,
    _meta: { cursor: "next" },
    content: [note, link, image],
  });
  assert.equal(result.content.length, 4);
});

test("renders legacy JSON with indentation, but leaves tool input intact", () => {
  const value = { content: [{ type: "text", text: '{"entities":[1,2]}' }] };
  assert.equal(mcpToolValueSummary(value, true), "entities: [2]");
  assert.deepEqual(JSON.parse(formatMcpToolValue(value, true)), {
    content: [{ type: "text", text: { entities: [1, 2] } }],
  });
  assert.deepEqual(JSON.parse(formatMcpToolValue(value, false)), value);
});
