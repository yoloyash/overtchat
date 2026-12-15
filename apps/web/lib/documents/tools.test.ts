import type { UIMessage } from "ai";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DocumentOutput, ReadDocumentOutput } from "@overtchat/shared";

const mocks = vi.hoisted(() => ({
  uploads: new Map<string, { extractedText: string | null; truncated: boolean }>(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db/uploads", () => ({
  getUpload: vi.fn(async (id: string, userId: string) =>
    userId === "user" ? (mocks.uploads.get(id) ?? null) : null,
  ),
}));

import { createDocumentTools, DOCUMENT_TOOL_ORDER, DOCUMENT_TOOL_PROMPT } from "./tools";

const options = { toolCallId: "call", messages: [], abortSignal: undefined, context: {} };

function settled<T>(value: T | AsyncIterable<T>): T {
  return value as T;
}

function tools(messages: UIMessage[] = [], chunkTokens?: number) {
  return createDocumentTools({ userId: "user", messages, chunkTokens });
}

async function create(
  documentTools: ReturnType<typeof tools>,
  input: Parameters<NonNullable<ReturnType<typeof tools>["create_document"]["execute"]>>[0],
): Promise<DocumentOutput> {
  return settled(await documentTools.create_document.execute!(input, options));
}

async function update(
  documentTools: ReturnType<typeof tools>,
  input: Parameters<NonNullable<ReturnType<typeof tools>["update_document"]["execute"]>>[0],
): Promise<DocumentOutput> {
  return settled(await documentTools.update_document.execute!(input, options));
}

async function read(
  documentTools: ReturnType<typeof tools>,
  input: Parameters<NonNullable<ReturnType<typeof tools>["read_document"]["execute"]>>[0],
): Promise<ReadDocumentOutput> {
  return settled(await documentTools.read_document.execute!(input, options));
}

/** What the model is shown for a read, as when history is replayed. */
async function readText(
  documentTools: ReturnType<typeof tools>,
  output: ReadDocumentOutput,
): Promise<string> {
  const result = await documentTools.read_document.toModelOutput!({
    toolCallId: "read",
    input: { id: output.id },
    output,
  });
  return (result as { value: string }).value;
}

/** A page long enough that its script is far past what a failed edit shows. */
function longPage(): string {
  const styles = Array.from(
    { length: 1_500 },
    (_, index) => `.rule-${index} { margin: ${index}px; }`,
  ).join("\n");
  return `<style>\n${styles}\n</style>\n<script>\nfunction polyPerim(points) {\n  let total = 0;\n  for (const [a, b] of pairs(points)) total += distance(a, b);\n  return total;\n}\n</script>\n`;
}

function savedVersion(
  output: DocumentOutput,
  toolCallId: string,
  type: "create" | "update" = "create",
): UIMessage {
  return {
    id: `message-${toolCallId}`,
    role: "assistant",
    parts: [
      {
        type: `tool-${type}_document`,
        toolCallId,
        state: "output-available",
        input: {},
        output,
      } as UIMessage["parts"][number],
    ],
  };
}

describe("document tools", () => {
  beforeEach(() => {
    mocks.uploads.clear();
  });

  it("exposes create, update and read and describes when to use them", () => {
    expect(Object.keys(tools())).toEqual([...DOCUMENT_TOOL_ORDER]);
    expect(DOCUMENT_TOOL_PROMPT).toContain("create_document");
    expect(DOCUMENT_TOOL_PROMPT).toContain("update_document");
    expect(DOCUMENT_TOOL_PROMPT).toContain("read_document");
  });

  it("creates versioned documents with readable, unique ids", async () => {
    const documentTools = tools();
    const first = await create(documentTools, {
      title: "Q3 Launch Plan!",
      type: "markdown",
      content: "# Plan",
    });
    expect(first).toEqual({
      id: "q3-launch-plan",
      title: "Q3 Launch Plan!",
      type: "markdown",
      version: 1,
      content: "# Plan",
    });
    const second = await create(documentTools, {
      title: "Q3 launch plan",
      type: "code",
      language: "python",
      content: "print('hi')",
    });
    expect(second).toMatchObject({ id: "q3-launch-plan-2", language: "python" });
    const accented = await create(documentTools, {
      title: "Résumé — Ünïcode ✓",
      type: "html",
      language: "ignored",
      content: "<p>hi</p>",
    });
    expect(accented.id).toBe("resume-unicode");
    expect(accented).not.toHaveProperty("language");
    const symbols = await create(documentTools, { title: "✓✓✓", type: "svg", content: "<svg/>" });
    expect(symbols.id).toBe("document");
    expect(
      await documentTools.create_document.toModelOutput!({
        toolCallId: "c",
        input: { title: "x", type: "markdown" },
        output: first,
      }),
    ).toEqual({
      type: "text",
      value:
        'Created document "q3-launch-plan" ("Q3 Launch Plan!", version 1). It is shown beside the chat; use this id to update it.',
    });
  });

  it("requires exactly one source and limits size", async () => {
    await expect(
      create(tools(), { title: "Empty", type: "markdown" }),
    ).rejects.toThrow("Provide exactly one of content or from_file.");
    await expect(
      create(tools(), { title: "Both", type: "markdown", content: "a", from_file: "a.md" }),
    ).rejects.toThrow("Provide exactly one of content or from_file.");
  });

  it("starts from an attached text file", async () => {
    mocks.uploads.set("notes", { extractedText: "# Notes\nDraft", truncated: false });
    mocks.uploads.set("huge", { extractedText: "cut", truncated: true });
    const history: UIMessage[] = [
      {
        id: "u1",
        role: "user",
        parts: [
          { type: "file", url: "/api/uploads/notes", mediaType: "text/markdown", filename: "notes.md" },
          { type: "file", url: "/api/uploads/huge", mediaType: "text/plain", filename: "huge.txt" },
          { type: "file", url: "/api/uploads/pic", mediaType: "image/png", filename: "pic.png" },
        ],
      },
    ];
    const documentTools = tools(history);
    await expect(
      create(documentTools, { title: "Notes", type: "markdown", from_file: "NOTES.md" }),
    ).resolves.toMatchObject({ content: "# Notes\nDraft", version: 1 });
    await expect(
      create(documentTools, { title: "Pic", type: "markdown", from_file: "pic.png" }),
    ).rejects.toThrow('No text file named "pic.png" is attached to this conversation. Attached documents: "notes.md", "huge.txt".');
    await expect(
      create(documentTools, { title: "Huge", type: "markdown", from_file: "huge.txt" }),
    ).rejects.toThrow("longer than the extraction limit");
    await expect(
      create(tools(), { title: "None", type: "markdown", from_file: "x.md" }),
    ).rejects.toThrow("No text files are attached to this conversation.");
  });

  it("applies exact edits in order as the next version", async () => {
    const documentTools = tools();
    await create(documentTools, {
      title: "Letter",
      type: "markdown",
      content: "Dear Sam,\nThe meeting is on Monday.\nBest,\nAlex",
    });
    const revised = await update(documentTools, {
      id: "letter",
      edits: [
        { find: "Monday", replace: "Tuesday" },
        { find: "on Tuesday", replace: "on Tuesday at 10am" },
      ],
    });
    expect(revised).toMatchObject({
      id: "letter",
      title: "Letter",
      version: 2,
      content: "Dear Sam,\nThe meeting is on Tuesday at 10am.\nBest,\nAlex",
    });
    const renamed = await update(documentTools, { id: "Letter", title: "Letter to Sam" });
    expect(renamed).toMatchObject({ version: 3, title: "Letter to Sam", content: revised.content });
    const rewritten = await update(documentTools, { id: "letter", content: "Hi Sam" });
    expect(rewritten).toMatchObject({ version: 4, title: "Letter to Sam", content: "Hi Sam" });
    expect(
      await documentTools.update_document.toModelOutput!({
        toolCallId: "c",
        input: { id: "letter" },
        output: rewritten,
      }),
    ).toEqual({ type: "text", value: 'Updated document "letter" to version 4.' });
  });

  it("rejects ambiguous or missing edits without changing the document", async () => {
    const documentTools = tools();
    await create(documentTools, {
      title: "List",
      type: "markdown",
      content: "- item\n- item\n- other",
    });
    await expect(
      update(documentTools, { id: "list", edits: [{ find: "item", replace: "x" }] }),
    ).rejects.toThrow(
      'Edit 1: the find text occurs 2 times in "list". No edits were applied. Include surrounding text so it matches exactly once.',
    );
    await expect(
      update(documentTools, {
        id: "list",
        edits: [
          { find: "other", replace: "last" },
          { find: "missing", replace: "x" },
        ],
      }),
    ).rejects.toThrow(
      'Edit 2: the find text does not occur in "list" after the earlier edits of this call. No edits were applied. Copy the find text exactly from the text at that point:\n<content>\n- item\n- item\n- last\n</content>',
    );
    await expect(
      update(documentTools, { id: "list", edits: [{ find: "missing", replace: "x" }] }),
    ).rejects.toThrow(
      'Edit 1: the find text does not occur in "list". No edits were applied. Copy the find text exactly from the latest version:\n<content>\n- item\n- item\n- other\n</content>',
    );
    const next = await update(documentTools, {
      id: "list",
      edits: [{ find: "- other", replace: "- final" }],
    });
    expect(next).toMatchObject({ version: 2, content: "- item\n- item\n- final" });
  });

  it("shows the closest text when an edit misses in a long document", async () => {
    const documentTools = tools();
    const content = longPage();
    await create(documentTools, { title: "Page", type: "html", content });
    // Remembered with other indentation and one line that was never there.
    const error = await update(documentTools, {
      id: "page",
      edits: [
        {
          find: "function polyPerim(points) {\n    let total = 0;\n    let count = 0;\n    for (const [a, b] of pairs(points)) total += distance(a, b);\n    return total;",
          replace: "function polyPerim() {",
        },
      ],
    }).catch((caught: Error) => caught.message);
    const [, start, end] = /at characters (\d+) to (\d+):/.exec(String(error))!;
    expect(error).toContain(
      `:\n<content>\n${content.slice(Number(start), Number(end))}\n</content>\nCopy the find text exactly from it, or read more of the document with read_document.`,
    );
    expect(content.slice(Number(start), Number(end))).toContain(
      "function polyPerim(points) {\n  let total = 0;\n  for (const [a, b] of pairs(points)) total += distance(a, b);\n  return total;\n}",
    );
    expect(error).not.toContain(".rule-0 ");
    expect(String(error).length).toBeLessThan(1_500);
    // The offset it names is one read_document accepts.
    const shown = await read(documentTools, { id: "page", offset: Number(start) });
    expect(await readText(documentTools, shown)).toContain("function polyPerim(points) {");
  });

  it("points to read_document when nothing in a long document is close", async () => {
    const documentTools = tools();
    await create(documentTools, { title: "Page", type: "html", content: longPage() });
    await expect(
      update(documentTools, {
        id: "page",
        edits: [{ find: "function h2h(left, right) {", replace: "x" }],
      }),
    ).rejects.toThrow(
      'Edit 1: the find text does not occur in "page". No edits were applied. Read the document with read_document, then copy the find text exactly.',
    );
    // A line found all over the document says nothing about where.
    await create(documentTools, {
      title: "List",
      type: "html",
      content: "<li>entry</li>\n".repeat(400),
    });
    await expect(
      update(documentTools, {
        id: "list",
        edits: [{ find: "<li>entry</li>\n<li>another</li>", replace: "x" }],
      }),
    ).rejects.toThrow("Read the document with read_document");
  });

  it("says when a missed edit looks already applied", async () => {
    const documentTools = tools();
    await create(documentTools, { title: "Page", type: "html", content: longPage() });
    const edit = {
      find: "function polyPerim(points) {\n  let total = 0;",
      replace: "function polyPerim(points) {\n  let total = 1;",
    };
    await update(documentTools, { id: "page", edits: [edit] });
    await expect(update(documentTools, { id: "page", edits: [edit] })).rejects.toThrow(
      "The replacement text is already there, so this edit may already be applied. The closest text, at characters",
    );
  });

  it("reads the latest version in chunks", async () => {
    const documentTools = tools([], 1_000);
    const content = longPage();
    await create(documentTools, { title: "Page", type: "html", content });
    const first = await read(documentTools, { id: "Page" });
    expect(first).toMatchObject({
      id: "page",
      title: "Page",
      version: 1,
      offset: 0,
      totalCharacters: content.length,
      nextOffset: first.end,
    });
    expect(first.end).toBeGreaterThan(0);
    expect(first.end).toBeLessThan(content.length);
    expect(await readText(documentTools, first)).toBe(
      `"page", version 1: characters 0 to ${first.end} of ${content.length}.\n<content>\n${content.slice(0, first.end)}\n</content>\nMore text follows. Continue with read_document offset ${first.end}.`,
    );
    // A stored read holds the range, not the text.
    expect(JSON.stringify(first)).not.toContain(".rule-0");

    await update(documentTools, {
      id: "page",
      edits: [{ find: "return total;", replace: "return total * 2;" }],
    });
    const tail = await read(documentTools, { id: "page", offset: content.length - 40 });
    expect(tail).toMatchObject({ version: 2, end: content.length + 4 });
    expect(tail.nextOffset).toBeUndefined();
    expect(await readText(documentTools, tail)).toContain(
      "return total * 2;\n}\n</script>\n\n</content>\nEnd of document.",
    );
    await expect(read(documentTools, { id: "page", offset: 999_999 })).rejects.toThrow(
      `Offset 999999 is past the end of "page", which has ${content.length + 4} characters.`,
    );
    await expect(read(documentTools, { id: "nope" })).rejects.toThrow(
      'No document has the id "nope". Documents in this conversation: "page".',
    );
  });

  it("replays a read of an earlier version from history", async () => {
    const documentTools = tools([
      savedVersion(
        { id: "notes", title: "Notes", type: "markdown", version: 1, content: "first draft" },
        "one",
      ),
      savedVersion(
        { id: "notes", title: "Notes", type: "markdown", version: 2, content: "second draft" },
        "two",
        "update",
      ),
    ]);
    const earlier: ReadDocumentOutput = {
      id: "notes",
      title: "Notes",
      version: 1,
      offset: 0,
      end: 11,
      totalCharacters: 11,
    };
    expect(await readText(documentTools, earlier)).toBe(
      '"notes", version 1: characters 0 to 11 of 11.\n<content>\nfirst draft\n</content>\nEnd of document.',
    );
    expect(await read(documentTools, { id: "notes" })).toMatchObject({ version: 2, end: 12 });
    expect(
      await documentTools.read_document.toModelOutput!({
        toolCallId: "read",
        input: { id: "notes" },
        output: { ...earlier, version: 7 },
      }),
    ).toEqual({
      type: "error-text",
      value: 'Version 7 of "notes" is no longer available.',
    });
    expect(
      await documentTools.read_document.toModelOutput!({
        toolCallId: "read",
        input: { id: "notes" },
        output: { id: "notes" } as never,
      }),
    ).toEqual({ type: "error-text", value: "This document read is unavailable." });
  });

  it("validates update requests", async () => {
    const documentTools = tools();
    await create(documentTools, { title: "A", type: "markdown", content: "a" });
    await expect(update(documentTools, { id: "a" })).rejects.toThrow(
      "Provide edits, content, or a new title.",
    );
    await expect(
      update(documentTools, { id: "a", content: "b", edits: [{ find: "a", replace: "b" }] }),
    ).rejects.toThrow("Provide edits or content, not both.");
    await expect(update(documentTools, { id: "missing", content: "x" })).rejects.toThrow(
      'No document has the id "missing". Documents in this conversation: "a".',
    );
    await expect(update(tools(), { id: "a", content: "x" })).rejects.toThrow(
      "This conversation has no documents yet. Use create_document first.",
    );
    await expect(
      update(documentTools, { id: "a", content: "x".repeat(400_001) }),
    ).rejects.toThrow("Documents are limited to 400000 characters.");
  });

  it("continues from the latest saved version in history", async () => {
    const v1 = { id: "plan", title: "Plan", type: "markdown" as const, version: 1, content: "one" };
    const v2 = { ...v1, version: 2, content: "two" };
    const documentTools = tools([savedVersion(v1, "c1"), savedVersion(v2, "c2", "update")]);
    const next = await update(documentTools, { id: "plan", edits: [{ find: "two", replace: "three" }] });
    expect(next).toEqual({ ...v1, version: 3, content: "three" });
    expect(next).not.toHaveProperty("messageId");
    const created = await create(documentTools, { title: "Plan", type: "markdown", content: "new" });
    expect(created.id).toBe("plan-2");
  });

  it("saves Markdown documents without web citation anchors", async () => {
    const documentTools = tools();
    const created = await create(documentTools, {
      title: "Report",
      type: "markdown",
      content: "Fast.\\ue202turn0search3 Cheap.\ue202turn1search0",
    });
    expect(created.content).toBe("Fast. Cheap.");

    // The model still remembers the anchors it wrote.
    const edited = await update(documentTools, {
      id: "report",
      edits: [
        { find: "Fast.\\ue202turn0search3", replace: "Quick.\\ue202turn0search3" },
      ],
    });
    expect(edited.content).toBe("Quick. Cheap.");
    const replaced = await update(documentTools, {
      id: "report",
      content: "Slow.\ue202turn0search0",
    });
    expect(replaced.content).toBe("Slow.");
    await expect(
      update(documentTools, {
        id: "report",
        edits: [{ find: "\\ue202turn0search0", replace: "" }],
      }),
    ).rejects.toThrow(/Edit 1: the find text does not occur/);

    const code = await create(documentTools, {
      title: "Parser",
      type: "code",
      language: "ts",
      content: 'const marker = "\\ue202turn0search0";',
    });
    expect(code.content).toBe('const marker = "\\ue202turn0search0";');
  });

  it("cleans a version saved with anchors before it is revised", async () => {
    const saved = {
      id: "plan",
      title: "Plan",
      type: "markdown" as const,
      version: 1,
      content: "One.\ue202turn0search0 Two.",
    };
    const next = await update(tools([savedVersion(saved, "c1")]), {
      id: "plan",
      edits: [{ find: "Two.", replace: "Three." }],
    });
    expect(next.content).toBe("One. Three.");
  });

  it("applies parallel revisions one after another", async () => {
    const documentTools = tools();
    await create(documentTools, { title: "Count", type: "markdown", content: "0" });
    const [a, b, c] = await Promise.all([
      update(documentTools, { id: "count", edits: [{ find: "0", replace: "1" }] }),
      update(documentTools, { id: "count", edits: [{ find: "1", replace: "2" }] }),
      update(documentTools, { id: "count", edits: [{ find: "9", replace: "x" }] }).catch((error: Error) => error),
    ]);
    expect([a.version, a.content, b.version, b.content]).toEqual([2, "1", 3, "2"]);
    expect(c).toBeInstanceOf(Error);
    await expect(
      update(documentTools, { id: "count", edits: [{ find: "2", replace: "3" }] }),
    ).resolves.toMatchObject({ version: 4, content: "3" });
  });

  it("rejects malformed stored outputs during replay", async () => {
    expect(
      await tools().update_document.toModelOutput!({
        toolCallId: "c",
        input: { id: "x" },
        output: { id: "x" } as never,
      }),
    ).toEqual({ type: "error-text", value: "This document is unavailable." });
  });
});
