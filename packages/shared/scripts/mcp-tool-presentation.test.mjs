import assert from "node:assert/strict";
import { test } from "node:test";
import {
  formatMcpToolInput,
  mcpToolFailed,
  readMcpToolResult,
} from "../src/mcp-tool-presentation.ts";

test("shows text results as written and JSON text indented", () => {
  const prose = "# Heating\n\nRan **6 h** yesterday.";
  assert.deepEqual(
    readMcpToolResult({
      content: [{ type: "text", text: prose }, { type: "text", text: '{"entities":[1,2]}' }],
    }),
    { text: `${prose}\n\n${JSON.stringify({ entities: [1, 2] }, null, 2)}`, images: [] },
  );
});

test("prints structured content once when a text block repeats it", () => {
  const structuredContent = { entities: ["climate.living_room"] };
  const note = { type: "text", text: "Some rooms do not have a sensor." };
  const result = {
    structuredContent,
    _meta: { cursor: "next" },
    content: [{ type: "text", text: JSON.stringify(structuredContent) }, note],
  };
  assert.equal(
    readMcpToolResult(result).text,
    `${JSON.stringify(structuredContent, null, 2)}\n\n${note.text}`,
  );
  assert.equal(result.content.length, 2);
});

test("drops the wrapper some servers put around a plain return value", () => {
  for (const [value, text] of [["sunny", "sunny"], [42, "42"], [[1, 2], "[1,2]"]]) {
    const view = readMcpToolResult({
      structuredContent: { result: value },
      content: [{ type: "text", text }],
    });
    assert.equal(view.text, typeof value === "object" ? JSON.stringify(value, null, 2) : text);
  }
  // A real field named `result` beside unrelated text is kept.
  assert.match(
    readMcpToolResult({
      structuredContent: { result: "ok" },
      content: [{ type: "text", text: "Saved." }],
    }).text,
    /Saved\.\n\n\{\n {2}"result": "ok"\n\}/u,
  );
});

test("returns images apart from the text and keeps other blocks readable", () => {
  const view = readMcpToolResult({
    content: [
      { type: "image", data: "AA==", mimeType: "image/png" },
      { type: "image", data: "PHN2Zz4=", mimeType: "image/svg+xml" },
      { type: "audio", data: "A".repeat(500), mimeType: "audio/wav" },
      { type: "resource", resource: { uri: "file:///notes.md", text: "line 1\nline 2" } },
      { type: "resource_link", uri: "file:///report.json", name: "Report" },
    ],
  });
  assert.deepEqual(view.images, [{ mimeType: "image/png", data: "AA==" }]);
  assert.match(view.text, /image\/svg\+xml/u);
  assert.ok(!view.text.includes("A".repeat(65)));
  assert.match(view.text, /file:\/\/\/notes\.md\nline 1\nline 2/u);
  assert.match(view.text, /"uri": "file:\/\/\/report\.json"/u);
});

test("falls back to indented JSON for other shapes", () => {
  assert.equal(readMcpToolResult("plain").text, "plain");
  assert.equal(readMcpToolResult({ toolResult: 1 }).text, '{\n  "toolResult": 1\n}');
  assert.equal(readMcpToolResult(undefined).text, "");
  assert.equal(formatMcpToolInput({ a: 1 }), '{\n  "a": 1\n}');
  assert.equal(formatMcpToolInput("raw"), "raw");
  assert.equal(formatMcpToolInput(undefined), "");
});

test("counts a result the server marked as an error as failed", () => {
  const output = { isError: true, content: [{ type: "text", text: "Not found" }] };
  assert.equal(mcpToolFailed({ state: "output-available", output }), true);
  assert.equal(mcpToolFailed({ state: "output-error" }), true);
  assert.equal(mcpToolFailed({ state: "output-available", output: { content: [] } }), false);
  assert.equal(mcpToolFailed({ state: "input-available", output }), false);
});
