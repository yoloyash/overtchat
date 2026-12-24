import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ send: vi.fn(), title: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/title", () => ({ awaitedChatTitle: mocks.title }));
vi.mock("./sender", () => ({ sendPushNotification: mocks.send }));
import { notifyChatComplete, notifyScheduledRunFailed } from "./chat";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.send.mockResolvedValue(undefined);
  mocks.title.mockResolvedValue("Balcony solar");
});

describe("chat notifications", () => {
  const parts = [
    { type: "reasoning", text: "Thinking." },
    { type: "text", text: "Three stories today." },
  ];

  it("announces a reply under its chat's title, with its visible text only", async () => {
    await notifyChatComplete("user", "chat", "stream", parts);
    expect(mocks.title).toHaveBeenCalledWith("chat", "user", 5_000);
    expect(mocks.send).toHaveBeenCalledWith({
      userId: "user",
      kind: "chat",
      targetId: "chat",
      eventId: "stream",
      replaces: "reply:chat",
      title: "Your response is ready",
      body: "Tap to view your response.",
      preview: { title: "Balcony solar", body: "Three stories today." },
      channelId: "chat-responses",
    });
    // Lock screens that hide previews show neither the title nor the reply.
    const sent = mocks.send.mock.calls[0][0];
    expect(`${sent.title} ${sent.body}`).not.toMatch(/Balcony|stories/);
  });

  it("still announces a reply whose chat has no title, or whose title cannot be read", async () => {
    mocks.title.mockResolvedValueOnce(null);
    await notifyChatComplete("user", "chat", "stream", parts);
    mocks.title.mockRejectedValueOnce(new Error("database is locked"));
    await notifyChatComplete("user", "chat", "stream", parts);
    for (const [sent] of mocks.send.mock.calls) {
      expect(sent).toMatchObject({
        title: "Your response is ready",
        preview: { body: "Three stories today." },
      });
      expect(sent.preview).not.toHaveProperty("title");
    }
    expect(mocks.send).toHaveBeenCalledTimes(2);
  });

  it("shows a Markdown reply as plain text", async () => {
    await notifyChatComplete("user", "chat", "stream", [
      { type: "text", text: "**Three** stories:\n\n- one\n- `two`" },
    ]);
    expect(mocks.send).toHaveBeenCalledWith(
      expect.objectContaining({
        preview: { title: "Balcony solar", body: "Three stories: one two" },
      }),
    );
  });

  it("names the task when the reply is a scheduled run", async () => {
    await notifyChatComplete("user", "chat", "stream", parts, "Morning news");
    expect(mocks.send).toHaveBeenCalledWith(
      expect.objectContaining({
        targetId: "chat",
        eventId: "stream",
        title: "A scheduled task finished",
        body: "Tap to view the result.",
        preview: { title: "Morning news", body: "Three stories today." },
      }),
    );
    expect(mocks.title).not.toHaveBeenCalled();
  });

  it("says why a scheduled run failed, once per run, when there is a chat to open", async () => {
    const run = {
      userId: "user",
      runId: "run",
      chatId: "chat",
      taskName: "Morning news",
      error: `The provider\n  refused. ${"x".repeat(400)}`,
    };
    await notifyScheduledRunFailed(run);
    const sent = mocks.send.mock.calls[0][0];
    expect(sent).toMatchObject({
      userId: "user",
      kind: "chat",
      targetId: "chat",
      eventId: "scheduled-run-failed:run",
      title: "A scheduled task failed",
      preview: { title: "Failed: Morning news" },
    });
    expect(sent.preview.body).toMatch(/^The provider refused\. x+…$/);
    expect(sent.preview.body).toHaveLength(240);
    // Lock screens show the title and body: neither carries the task or error.
    expect(`${sent.title} ${sent.body}`).not.toMatch(/Morning|provider/);

    mocks.send.mockClear();
    await notifyScheduledRunFailed({ ...run, chatId: null });
    expect(mocks.send).not.toHaveBeenCalled();
  });
});
