import { convertToModelMessages, type UIMessage } from "ai";
import { describe, expect, it } from "vitest";
import { withReplayableToolCalls } from "./tool-replay";

type Part = UIMessage["parts"][number];

function assistant(...parts: unknown[]): UIMessage {
  return { id: "assistant-1", role: "assistant", parts: parts as Part[] };
}

const truncated = '{"title":"Lamp","type":"html","content":"<!doctype html><h1>La';

async function replayedInputs(messages: UIMessage[]) {
  const converted = await convertToModelMessages(withReplayableToolCalls(messages));
  return converted.flatMap((message) =>
    typeof message.content === "string"
      ? []
      : message.content.flatMap((part) =>
          part.type === "tool-call" ? [part.input] : [],
        ),
  );
}

describe("withReplayableToolCalls", () => {
  it("replays a call whose arguments were cut off with empty arguments", async () => {
    const messages = [
      assistant({
        type: "tool-create_document",
        toolCallId: "call-1",
        state: "output-error",
        input: undefined,
        rawInput: truncated,
        errorText: "Something went wrong.",
      }),
    ];

    expect(await replayedInputs(messages)).toEqual([{}]);
    // The saved error still answers the call.
    const converted = await convertToModelMessages(withReplayableToolCalls(messages));
    expect(converted.at(-1)).toMatchObject({
      role: "tool",
      content: [
        {
          type: "tool-result",
          toolCallId: "call-1",
          output: { type: "error-text", value: "Something went wrong." },
        },
      ],
    });
  });

  it("covers calls saved with the unparsed text as their input", async () => {
    expect(
      await replayedInputs([
        assistant(
          {
            type: "dynamic-tool",
            toolName: "search_issues",
            toolCallId: "call-1",
            state: "output-error",
            input: truncated,
            errorText: "Something went wrong.",
          },
          {
            type: "tool-create_document",
            toolCallId: "call-2",
            state: "output-error",
            input: truncated,
            errorText: "Something went wrong.",
          },
        ),
      ]),
    ).toEqual([{}, {}]);
  });

  it("covers arguments that parsed to something other than an object", async () => {
    expect(
      await replayedInputs([
        assistant(
          {
            type: "tool-create_document",
            toolCallId: "call-1",
            state: "output-error",
            input: undefined,
            rawInput: ["Lamp"],
            errorText: "Something went wrong.",
          },
          {
            type: "tool-create_document",
            toolCallId: "call-2",
            state: "output-error",
            input: undefined,
            errorText: "Something went wrong.",
          },
        ),
      ]),
    ).toEqual([{}, {}]);
  });

  it("keeps arguments a tool's schema refused", async () => {
    const messages = [
      assistant({
        type: "tool-show_ui",
        toolCallId: "call-1",
        state: "output-error",
        input: undefined,
        rawInput: { ui: "root = Card()" },
        errorText: "Something went wrong.",
      }),
    ];

    expect(withReplayableToolCalls(messages)).toEqual(messages);
    expect(withReplayableToolCalls(messages)[0]).toBe(messages[0]);
    expect(await replayedInputs(messages)).toEqual([{ ui: "root = Card()" }]);
  });

  it("keeps the arguments of a call that ran and failed", async () => {
    const messages = [
      assistant({
        type: "tool-update_document",
        toolCallId: "call-1",
        state: "output-error",
        input: { id: "lamp", edits: [] },
        errorText: "Document not found.",
      }),
    ];

    expect(withReplayableToolCalls(messages)[0]).toBe(messages[0]);
    expect(await replayedInputs(messages)).toEqual([{ id: "lamp", edits: [] }]);
  });

  it("leaves other messages and parts alone", () => {
    const messages: UIMessage[] = [
      { id: "user-1", role: "user", parts: [{ type: "text", text: truncated }] },
      assistant(
        { type: "text", text: "Here it is." },
        {
          type: "tool-create_document",
          toolCallId: "call-1",
          state: "output-available",
          input: { title: "Lamp", type: "html", content: "<h1>Lamp</h1>" },
          output: { id: "lamp" },
        },
      ),
    ];

    const result = withReplayableToolCalls(messages);
    expect(result[0]).toBe(messages[0]);
    expect(result[1]).toBe(messages[1]);
  });
});
