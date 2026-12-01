import { act } from "react";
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

describe("web chat generation", () => {
  let root: Root;
  const originalGlobals = new Map<PropertyKey, PropertyDescriptor | undefined>();
  let fake: ReturnType<typeof fakeTransport>;
  let messages: UIMessage[];
  let reconnecting: boolean;
  const resumeStream = vi.fn<(options?: { body?: object }) => Promise<void>>();
  let reconnect: () => void;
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
    resumeOnMount = false,
  }: {
    status: string;
    enabled?: boolean;
    resumeOnMount?: boolean;
  }) {
    const result = useChatGeneration({
      chatId: "chat",
      transport: fake.transport,
      status,
      enabled,
      resumeOnMount,
      stopLocalStream: () => {},
      resumeStream,
      clearError,
      setMessages,
      onSettled,
    });
    reconnecting = result.reconnecting;
    reconnect = result.reconnect;
    return null;
  }
  const render = (props: Parameters<typeof Probe>[0]) =>
    act(async () => root.render(<Probe {...props} />));
  const setVisibility = (value: "visible" | "hidden") =>
    act(async () => {
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        value,
      });
      document.dispatchEvent(new Event("visibilitychange"));
    });

  beforeEach(() => {
    vi.useFakeTimers();
    const { window } = parseHTML(
      '<!doctype html><html><body><div id="root"></div></body></html>',
    );
    Object.defineProperty(window.document, "visibilityState", {
      configurable: true,
      value: "visible",
    });
    for (const [key, value] of Object.entries({
      window,
      document: window.document,
      navigator: window.navigator,
      HTMLElement: window.HTMLElement,
      Event: window.Event,
      IS_REACT_ACT_ENVIRONMENT: true,
    })) {
      originalGlobals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
      Object.defineProperty(globalThis, key, {
        configurable: true,
        writable: true,
        value,
      });
    }
    root = createRoot(window.document.getElementById("root") as HTMLElement);
    fake = fakeTransport();
    messages = [];
    reconnecting = false;
    resumeStream.mockReset().mockResolvedValue(undefined);
    clearError.mockReset();
    onSettled.mockReset();
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    vi.restoreAllMocks();
    vi.useRealTimers();
    for (const [key, descriptor] of originalGlobals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
    originalGlobals.clear();
  });

  describe("joining a reply that runs without this view", () => {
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

    it("leaves a chat alone that has nothing saved to join", async () => {
      await render({ status: "ready", resumeOnMount: false });
      expect(fake.control.find).not.toHaveBeenCalled();

      await render({ status: "ready", resumeOnMount: true, enabled: false });
      await setVisibility("visible");
      await act(async () => window.dispatchEvent(new Event("online")));
      expect(fake.control.find).not.toHaveBeenCalled();
    });

    it("asks when the page is looked at again or the network returns", async () => {
      fake.control.find.mockResolvedValue(null);
      await render({ status: "ready" });
      expect(fake.control.find).not.toHaveBeenCalled();

      await setVisibility("hidden");
      expect(fake.control.find).not.toHaveBeenCalled();
      await setVisibility("visible");
      expect(fake.control.find).toHaveBeenCalledTimes(1);
      await act(async () => window.dispatchEvent(new Event("online")));
      expect(fake.control.find).toHaveBeenCalledTimes(2);
    });

    it.each(["submitted", "streaming", "error"])(
      "does not ask while the chat is %s",
      async (status) => {
        await render({ status });

        await setVisibility("visible");
        await act(async () => window.dispatchEvent(new Event("online")));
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

    it("asks one question at a time, and stops asking when the view goes", async () => {
      fake.control.find.mockReturnValue(new Promise(() => {}));
      await render({ status: "ready", resumeOnMount: true });
      await act(async () => window.dispatchEvent(new Event("online")));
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
      await act(async () => window.dispatchEvent(new Event("online")));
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

      // The reader learns how the reply ended just before it closes.
      await act(async () => fake.settle(ended()));
      expect(messages).toEqual([partial]);
      expect(onSettled).not.toHaveBeenCalled();

      await render({ status: "ready" });
      expect(messages).toEqual([saved]);
      expect(onSettled).toHaveBeenCalledOnce();
      // An error the reply ended with stays for the person to read.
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

    it("adds a reply none of which had arrived", async () => {
      const question = {
        id: "user",
        role: "user" as const,
        parts: [{ type: "text" as const, text: "Question" }],
      };
      messages = [question];
      await render({ status: "ready" });

      await act(async () => fake.settle(ended()));
      expect(messages).toEqual([question, saved]);
    });

    it("leaves the messages alone when nothing was saved", async () => {
      messages = [partial];
      await render({ status: "ready" });

      await act(async () =>
        fake.settle(ended({ status: "aborted", responseMessage: undefined })),
      );
      expect(messages).toEqual([partial]);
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
  });

  describe("the reconnecting notice", () => {
    it("appears when a reply's connection stays broken for two seconds", async () => {
      await render({ status: "streaming" });
      expect(reconnecting).toBe(false);

      await act(async () => fake.connect("reconnecting"));
      await act(async () => vi.advanceTimersByTimeAsync(1_999));
      expect(reconnecting).toBe(false);
      await act(async () => vi.advanceTimersByTimeAsync(1));
      expect(reconnecting).toBe(true);

      await act(async () => fake.connect("connected"));
      expect(reconnecting).toBe(false);
    });

    it("stays away for a break that mends quickly", async () => {
      await render({ status: "streaming" });

      await act(async () => fake.connect("reconnecting"));
      await act(async () => vi.advanceTimersByTimeAsync(1_500));
      await act(async () => fake.connect("connected"));
      await act(async () => vi.advanceTimersByTimeAsync(10_000));
      expect(reconnecting).toBe(false);

      // The next break is timed from its own start.
      await act(async () => fake.connect("reconnecting"));
      await act(async () => vi.advanceTimersByTimeAsync(1_999));
      expect(reconnecting).toBe(false);
    });

    it("is only about a reply in progress", async () => {
      await render({ status: "ready" });

      await act(async () => fake.connect("reconnecting"));
      await act(async () => vi.advanceTimersByTimeAsync(10_000));
      expect(reconnecting).toBe(false);
    });
  });
});
