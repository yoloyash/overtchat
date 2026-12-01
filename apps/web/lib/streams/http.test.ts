import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ after: vi.fn() }));

import { replyStreamResponse, wantsReplyReceipt } from "./http";
import { publishReply, resetReplyEventsForTests } from "./reply-events";

const send = (accept?: string) =>
  new Request("http://server.test/api/chat", {
    method: "POST",
    headers: accept === undefined ? {} : { Accept: accept },
  });

describe("wantsReplyReceipt", () => {
  it.each(["application/json", "Application/JSON", "application/json; q=1", " application/json , */*"])(
    "is asked for by %j",
    (accept) => {
      expect(wantsReplyReceipt(send(accept))).toBe(true);
    },
  );

  it.each([undefined, "", "*/*", "text/event-stream", "text/event-stream, application/json", "application/jsonl"])(
    "is not asked for by %j",
    (accept) => {
      expect(wantsReplyReceipt(send(accept))).toBe(false);
    },
  );
});

describe("replyStreamResponse", () => {
  beforeEach(() => {
    resetReplyEventsForTests();
  });

  it("is null for a reply this process does not hold", () => {
    expect(replyStreamResponse("reply")).toBeNull();
  });

  it("streams the numbered events as a UI message event stream", async () => {
    let source!: ReadableStreamDefaultController<string>;
    const published = publishReply(
      "reply",
      new ReadableStream<string>({
        start(controller) {
          source = controller;
        },
      }),
    );
    source.enqueue('data: {"type":"start"}\n\n');
    source.enqueue('data: {"type":"text-delta","delta":"héllo"}\n\n');
    await new Promise((resolve) => setTimeout(resolve, 0));
    const fromStart = replyStreamResponse("reply")!;
    const afterFirst = replyStreamResponse("reply", 1)!;
    source.enqueue("data: [DONE]\n\n");
    source.close();
    await published;

    expect(fromStart.status).toBe(200);
    expect(fromStart.headers.get("Content-Type")).toBe("text/event-stream");
    expect(fromStart.headers.get("Cache-Control")).toBe("no-cache");
    expect(fromStart.headers.get("Content-Encoding")).toBe("none");
    expect(fromStart.headers.get("X-Accel-Buffering")).toBe("no");
    expect(fromStart.headers.get("X-OvertChat-Stream-Id")).toBe("reply");
    await expect(fromStart.text()).resolves.toBe(
      ":\n\n" +
        'id: 1\ndata: {"type":"start"}\n\n' +
        'id: 2\ndata: {"type":"text-delta","delta":"héllo"}\n\n' +
        "id: 3\ndata: [DONE]\n\n",
    );
    await expect(afterFirst.text()).resolves.toBe(
      ":\n\n" +
        'id: 2\ndata: {"type":"text-delta","delta":"héllo"}\n\n' +
        "id: 3\ndata: [DONE]\n\n",
    );
  });
});
