import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CHAT_TITLE_POLL_MS } from "@overtchat/shared";
import { parseHTML } from "linkedom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useChats, type ChatListItem } from "./chats";

// The query library decides at import whether it runs on a server, where it
// never polls. A phone has a window; this test environment has none yet.
vi.hoisted(() => {
  (globalThis as { window?: unknown }).window ??= globalThis;
});
const request = vi.hoisted(() => vi.fn<typeof fetch>());
vi.mock("@/lib/api", () => ({
  getApiBase: () => "https://chat.example",
  authFetch: request,
}));

let root: Root;
let client: QueryClient;
let chats: ChatListItem[] | undefined;

function Probe() {
  chats = useChats().data;
  return null;
}

function chat(title: string | null): ChatListItem {
  return {
    id: "chat",
    title,
    kind: "text",
    projectId: null,
    updatedAt: Date.now(),
  };
}

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  request.mockReset();
  const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
  vi.stubGlobal("window", window);
  vi.stubGlobal("document", window.document);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  root = createRoot(window.document.getElementById("root") as unknown as HTMLElement);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});

afterEach(async () => {
  await act(async () => root.unmount());
  client.clear();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("asks for the chat list again until a new chat has its title", async () => {
  request
    .mockImplementationOnce(async () => Response.json({ chats: [chat(null)] }))
    .mockImplementation(async () => Response.json({ chats: [chat("Late Title")] }));

  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <Probe />
      </QueryClientProvider>,
    ),
  );
  await advance(10);
  expect(chats?.[0]?.title).toBeNull();
  expect(request).toHaveBeenCalledTimes(1);

  await advance(CHAT_TITLE_POLL_MS);
  await advance(10);
  expect(chats?.[0]?.title).toBe("Late Title");
  expect(request).toHaveBeenCalledTimes(2);

  await advance(CHAT_TITLE_POLL_MS * 5);
  expect(request).toHaveBeenCalledTimes(2);
});
