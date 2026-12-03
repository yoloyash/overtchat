import { describe, expect, it, vi } from "vitest";
import { createSseParser, type SseEvent } from "@overtchat/shared";

function parsed(chunks: Iterable<string>): SseEvent[] {
  const events: SseEvent[] = [];
  const parse = createSseParser((event) => events.push(event));
  for (const chunk of chunks) parse(chunk);
  return events;
}

describe("server-sent event parser", () => {
  it("reads numbered events and skips comments and unknown fields", () => {
    expect(
      parsed([
        ": keepalive\n\n",
        'id: 1\ndata: {"a":1}\n\n',
        "event: ignored\nretry: 5\nid: 2\ndata: two\n\n",
        "data: [DONE]\n\n",
      ]),
    ).toEqual([
      { id: "1", data: '{"a":1}' },
      { id: "2", data: "two" },
      { id: undefined, data: "[DONE]" },
    ]);
  });

  it("joins the data lines of one event", () => {
    expect(parsed(["id: 7\r\ndata: {\r\ndata: \"ok\": true}\r\n\r\n"])).toEqual([
      { id: "7", data: '{\n"ok": true}' },
    ]);
  });

  it("gives each event only its own id", () => {
    expect(parsed(["id: 1\ndata: one\n\ndata: two\n\n"])).toEqual([
      { id: "1", data: "one" },
      { id: undefined, data: "two" },
    ]);
  });

  it("keeps partial lines across many small chunks", () => {
    const stream = "id: 1\r\ndata: one\r\n\r\nid: 2\ndata: two\ndata: three\n\n";

    expect(parsed(stream)).toEqual([
      { id: "1", data: "one" },
      { id: "2", data: "two\nthree" },
    ]);
  });

  it("treats a lone CR as a line ending once the next chunk arrives", () => {
    expect(parsed(["data: one\r", "\r", "data: t", "wo", "\r\n\r\n"])).toEqual([
      { id: undefined, data: "one" },
      { id: undefined, data: "two" },
    ]);
  });

  it("does not dispatch an incomplete event, or one with no data", () => {
    const received = vi.fn();
    const parse = createSseParser(received);
    parse("id: 1\ndata: unfinished");
    parse("\n");
    expect(received).not.toHaveBeenCalled();

    parse("\nid: 2\n\n");
    expect(received.mock.calls).toEqual([[{ id: "1", data: "unfinished" }]]);
  });

  it("reads an event that arrives in thousands of pieces", () => {
    const text = "x".repeat(200_000);
    const pieces = [`id: 1\ndata: `];
    for (let index = 0; index < text.length; index += 50) {
      pieces.push(text.slice(index, index + 50));
    }
    pieces.push("\n\n");

    expect(parsed(pieces)).toEqual([{ id: "1", data: text }]);
  });
});
