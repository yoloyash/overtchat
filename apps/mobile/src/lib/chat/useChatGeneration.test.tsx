import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import type {
  ChatGenerationState,
  ChatReplyTransport,
  ReplyConnection,
} from "@overtchat/shared";
import type { UIMessage } from "ai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useChatGeneration } from "./useChatGeneration";

const mocks = vi.hoisted(() => ({
  active: true,
  listeners: new Set<(change: { reconnect: boolean }) => void>(),
  fetch: vi.fn(),
}));
vi.mock("@/lib/chat/replyLifecycle", () => ({
  replyLifecycle: {
    active: () => mocks.active,
    subscribe(listener: (change: { reconnect: boolean }) => void) {
      mocks.listeners.add(listener);
      return () => mocks.listeners.delete(listener);
    },
  },
}));
vi.mock("@/lib/api", () => ({ authFetch: mocks.fetch }));

/** The parts of the transport the hook listens to, driven by the test. */
function fakeTransport() {
  let connection: ReplyConnection = "connected";
  const connectionListeners = new Set<() => void>();
  const settledListeners = new Set<(state: ChatGenerationState) => void>();
  const control = {
    /** A send awaiting its answer, or a reply being read. */
    busy: false,
    /** What the server says the chat's reply is doing. */
    find: vi.fn<
      (chatId: string, signal: AbortSignal) => Promise<ChatGenerationState | null>
    >(),
  };
  return {
    control,
    transport: {
      get busy() {
        return control.busy;
      },
      find: control.find,
      getConnection: () => connection,
      subscribeConnection(listener: () => void) {
        connectionListeners.add(listener);
        return () => connectionListeners.delete(listener);
      },
      onSettled(listener: (state: ChatGenerationState) => void) {
        settledListeners.add(listener);
        return () => settledListeners.delete(listener);
      },
    } as unknown as ChatReplyTransport,
    connect(next: ReplyConnection) {
      connection = next;
      for (const listener of [...connectionListeners]) listener();
    },
    settle(state: ChatGenerationState) {
      for (const listener of [...settledListeners]) listener(state);
    },
  };
}

const partial = {
  id: "assistant",
  role: "assistant" as const,
  parts: [{ type: "text" as const, text: "The first half" }],
};
const saved = {
  id: "assistant",
  role: "assistant" as const,
  parts: [{ type: "text" as const, text: "The first half and the second." }],
};
const running: ChatGenerationState = {
  active: true,
  streamId: "reply",
  status: "running",
  startedAt: 1,
  completedAt: null,
};
const ended = (
  overrides: Partial<ChatGenerationState> = {},
): ChatGenerationState => ({
  active: false,
  streamId: "reply",
  status: "complete",
  startedAt: 1,
  completedAt: 2,
  responseMessage: saved,
  ...overrides,
});

describe("mobile chat generation", () => {
  let root: Root;
  let fake: ReturnType<typeof fakeTransport>;
  let messages: UIMessage[];
  let reconnecting: boolean;
  let generation: ReturnType<typeof useChatGeneration>["generation"];
  const resumeStream = vi.fn<(options?: { body?: object }) => Promise<void>>();
  let reconnect: () => void;
  const stopLocalStream = vi.fn();
  const clearError = vi.fn();
  const onSettled = vi.fn();
  const setMessages = (
    update: UIMessage[] | ((current: UIMessage[]) => UIMessage[]),
  ) => {
    messages = typeof update === "function" ? update(messages) : update;
  };

  function Probe({
    status,
    enabled = true,
    suspended = false,
    resumeOnMount = false,
  }: {
    status: string;
    enabled?: boolean;
    suspended?: boolean;
    resumeOnMount?: boolean;
  }) {
    const result = useChatGeneration({
      baseURL: "https://chat.example",
      chatId: "chat",
      transport: fake.transport,
      status,
      enabled,
      suspended,
      resumeOnMount,
      stopLocalStream,
      resumeStream,
      clearError,
      setMessages,
      onSettled,
    });
    reconnecting = result.reconnecting;
    generation = result.generation;
    reconnect = result.reconnect;
    return null;
  }
  const render = (props: Parameters<typeof Probe>[0]) =>
    act(async () => root.render(<Probe {...props} />));
  /** The app leaves or returns, or the network comes back. */
  const change = (active: boolean) =>
    act(async () => {
      mocks.active = active;
      for (const listener of [...mocks.listeners]) listener({ reconnect: true });
    });

  beforeEach(() => {
    vi.useFakeTimers();
    mocks.active = true;
    mocks.listeners.clear();
    mocks.fetch.mockReset();
    const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
    vi.stubGlobal("window", window);
    vi.stubGlobal("document", window.document);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    root = createRoot(
      window.document.getElementById("root") as unknown as HTMLElement,
    );
    fake = fakeTransport();
    messages = [];
    reconnecting = false;
    resumeStream.mockReset().mockResolvedValue(undefined);
    stopLocalStream.mockReset();
    clearError.mockReset();
    onSettled.mockReset();
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  describe("joining a reply that runs without this screen", () => {
    it("joins the reply the server says is running when a saved chat is opened", async () => {
      fake.control.find.mockResolvedValue(running);

      await render({ status: "ready", resumeOnMount: true });

      expect(fake.control.find).toHaveBeenCalledWith("chat", expect.any(AbortSignal));
      // Named, so the chat reads that reply without asking again.
      expect(resumeStream).toHaveBeenCalledExactlyOnceWith({
        body: { streamId: "reply" },
      });
    });

    it("takes the saved message of a reply that has ended, and leaves the chat be", async () => {
      fake.control.find.mockResolvedValue(ended());

      await render({ status: "ready", resumeOnMount: true });

      expect(messages).toEqual([saved]);
      expect(onSettled).toHaveBeenCalledOnce();
      expect(resumeStream).not.toHaveBeenCalled();
    });

    it("does nothing for a chat the server does not have", async () => {
      fake.control.find.mockResolvedValue(null);

      await render({ status: "ready", resumeOnMount: true });

      expect(resumeStream).not.toHaveBeenCalled();
      expect(onSettled).not.toHaveBeenCalled();
    });

    it("leaves a chat alone that has nothing saved, or that voice is using", async () => {
      fake.control.find.mockResolvedValue(null);
      await render({ status: "ready", resumeOnMount: true, enabled: false });
      await change(true);
      expect(fake.control.find).not.toHaveBeenCalled();
      expect(mocks.listeners.size).toBe(0);

      await render({ status: "ready", resumeOnMount: true, suspended: true });
      await change(true);
      expect(fake.control.find).not.toHaveBeenCalled();

      // Voice has ended: the chat is looked after again.
      await render({ status: "ready", resumeOnMount: true });
      expect(fake.control.find).toHaveBeenCalledOnce();
    });

    it("stops listening when the screen goes", async () => {
      await render({ status: "ready" });
      expect(mocks.listeners.size).toBe(1);

      await act(async () => root.render(null));
      expect(mocks.listeners.size).toBe(0);
    });

    it("asks when the app comes back or the network returns", async () => {
      fake.control.find.mockResolvedValue(null);
      await render({ status: "ready" });
      expect(fake.control.find).not.toHaveBeenCalled();

      await change(false);
      expect(fake.control.find).not.toHaveBeenCalled();
      await change(true);
      expect(fake.control.find).toHaveBeenCalledTimes(1);
      await change(true);
      expect(fake.control.find).toHaveBeenCalledTimes(2);
    });

    it.each(["submitted", "streaming", "error"])(
      "does not ask while the chat is %s",
      async (status) => {
        await render({ status });

        await change(true);
        expect(fake.control.find).not.toHaveBeenCalled();
      },
    );

    it("does not ask while a message is being sent or a reply read", async () => {
      fake.control.busy = true;

      await render({ status: "ready", resumeOnMount: true });

      expect(fake.control.find).not.toHaveBeenCalled();
    });

    it("leaves the chat alone when a message was sent while the server was asked", async () => {
      let answer!: (state: ChatGenerationState) => void;
      fake.control.find.mockReturnValue(
        new Promise((resolve) => {
          answer = resolve;
        }),
      );
      await render({ status: "ready", resumeOnMount: true });

      // Telling the chat to join now would leave it idle in mid-send.
      await render({ status: "submitted" });
      await act(async () => answer(running));
      expect(resumeStream).not.toHaveBeenCalled();
    });

    it("leaves the chat alone when the transport took up a send meanwhile", async () => {
      let answer!: (state: ChatGenerationState) => void;
      fake.control.find.mockReturnValue(
        new Promise((resolve) => {
          answer = resolve;
        }),
      );
      await render({ status: "ready", resumeOnMount: true });

      fake.control.busy = true;
      await act(async () => answer(running));
      expect(resumeStream).not.toHaveBeenCalled();
    });

    it("asks one question at a time, and stops asking when the screen goes", async () => {
      fake.control.find.mockReturnValue(new Promise(() => {}));
      await render({ status: "ready", resumeOnMount: true });
      await change(true);
      expect(fake.control.find).toHaveBeenCalledOnce();
      const signal = fake.control.find.mock.calls[0][1];
      expect(signal.aborted).toBe(false);

      await act(async () => root.render(null));
      expect(signal.aborted).toBe(true);
    });

    it("is not thrown by a question or a join that fails", async () => {
      fake.control.find.mockRejectedValueOnce(new Error("stopped"));
      await render({ status: "ready", resumeOnMount: true });
      await act(async () => Promise.resolve());

      fake.control.find.mockResolvedValue(running);
      resumeStream.mockRejectedValue(new Error("stopped"));
      await change(true);
      expect(resumeStream).toHaveBeenCalledOnce();
    });

    it("looks again when the person asks, an error or not", async () => {
      fake.control.find.mockResolvedValue(running);
      await render({ status: "error" });

      await act(async () => reconnect());

      expect(clearError).toHaveBeenCalledOnce();
      expect(resumeStream).toHaveBeenCalledExactlyOnceWith({
        body: { streamId: "reply" },
      });
    });
  });

  describe("a reply that ended out of sight", () => {
    it("takes the saved message once the chat has finished reading", async () => {
      messages = [partial];
      await render({ status: "streaming" });

      await act(async () => fake.settle(ended()));
      expect(messages).toEqual([partial]);
      expect(onSettled).not.toHaveBeenCalled();

      await render({ status: "ready" });
      expect(messages).toEqual([saved]);
      expect(onSettled).toHaveBeenCalledOnce();
      expect(clearError).not.toHaveBeenCalled();
    });

    it("takes the saved part of a reply that failed, under its error", async () => {
      messages = [partial];
      await render({ status: "streaming" });
      await act(async () =>
        fake.settle(ended({ status: "error", error: "The provider failed." })),
      );

      await render({ status: "error" });
      expect(messages).toEqual([saved]);
      expect(clearError).not.toHaveBeenCalled();
    });

    it("takes it at once when the chat is not reading", async () => {
      await render({ status: "ready" });

      await act(async () => fake.settle(ended()));
      expect(messages).toEqual([saved]);
      expect(onSettled).toHaveBeenCalledOnce();
    });

    it("applies each ending once", async () => {
      await render({ status: "streaming" });
      await act(async () => fake.settle(ended()));
      await render({ status: "ready" });
      await render({ status: "submitted" });
      await render({ status: "ready" });

      expect(onSettled).toHaveBeenCalledOnce();
    });

    it("asks after the reply that is running by now", async () => {
      fake.control.find.mockResolvedValue({ ...running, streamId: "newer" });
      await render({ status: "ready" });

      await act(async () =>
        fake.settle(
          ended({
            active: true,
            status: "running",
            streamId: "newer",
            responseMessage: undefined,
          }),
        ),
      );
      expect(resumeStream).toHaveBeenCalledExactlyOnceWith({
        body: { streamId: "newer" },
      });
    });

    it("is not heard while voice is using the chat", async () => {
      messages = [partial];
      await render({ status: "ready", suspended: true });

      await act(async () => fake.settle(ended()));
      expect(messages).toEqual([partial]);
      expect(onSettled).not.toHaveBeenCalled();
    });
  });

  describe("the queue and the Stop button", () => {
    it("asks the server through the session's fetch", async () => {
      mocks.fetch.mockResolvedValue(Response.json(ended()));
      await render({ status: "ready" });

      await act(async () => {
        await generation.cancel();
      });

      expect(mocks.fetch).toHaveBeenCalledWith(
        "https://chat.example/api/chat/chat/stream/status",
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
      expect(stopLocalStream).toHaveBeenCalledOnce();
      expect(messages).toEqual([saved]);
      // A reply the person stopped leaves no error behind.
      expect(clearError).toHaveBeenCalledOnce();
      expect(onSettled).toHaveBeenCalledOnce();
    });

    it("cannot be used while voice is using the chat", async () => {
      await render({ status: "ready", suspended: true });

      await expect(generation.cancel()).rejects.toThrow("detached");
      expect(mocks.fetch).not.toHaveBeenCalled();
    });
  });

  describe("the reconnecting notice", () => {
    it("appears when a reply's connection stays broken for two seconds", async () => {
      await render({ status: "streaming" });

      await act(async () => fake.connect("reconnecting"));
      await act(async () => vi.advanceTimersByTimeAsync(1_999));
      expect(reconnecting).toBe(false);
      await act(async () => vi.advanceTimersByTimeAsync(1));
      expect(reconnecting).toBe(true);

      await act(async () => fake.connect("connected"));
      expect(reconnecting).toBe(false);
    });

    it("stays away for a break that mends quickly, and when no reply is running", async () => {
      await render({ status: "streaming" });
      await act(async () => fake.connect("reconnecting"));
      await act(async () => vi.advanceTimersByTimeAsync(1_500));
      await act(async () => fake.connect("connected"));
      await act(async () => vi.advanceTimersByTimeAsync(10_000));
      expect(reconnecting).toBe(false);

      await render({ status: "ready" });
      await act(async () => fake.connect("reconnecting"));
      await act(async () => vi.advanceTimersByTimeAsync(10_000));
      expect(reconnecting).toBe(false);
    });
  });
});
