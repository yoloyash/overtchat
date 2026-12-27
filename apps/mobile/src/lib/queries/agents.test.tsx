import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { parseHTML } from "linkedom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { AgentSessionStream } from "@/lib/agents/stream";
import type { NetworkState } from "expo-network";
import { snapshot } from "@/lib/agents/test-fixtures";
import { attachDeviceCache } from "./deviceCache";
import { MAX_ENTRY_CHARS, type DeviceCacheStorage } from "./deviceCacheStore";
import { queryKeys } from "./keys";
import {
  useAgentSession,
  useAgentConnections,
  useMarkAgentSessionSeen,
  useSetAgentSessionRead,
} from "./agents";

type StreamOptions = ConstructorParameters<typeof AgentSessionStream>[0];
const mocks = vi.hoisted(() => ({
  options: undefined as StreamOptions | undefined,
  foreground: true,
  start: vi.fn(),
  stop: vi.fn(),
  reconnect: vi.fn(),
  fetch: vi.fn(),
  networkListener: undefined as ((state: NetworkState) => void) | undefined,
}));
vi.mock("react-native", () => ({
  AppState: {
    get currentState() {
      return mocks.foreground ? "active" : "background";
    },
    addEventListener: () => ({ remove: vi.fn() }),
  },
}));
vi.mock("expo-router/react-navigation", () => ({ useIsFocused: () => true }));
vi.mock("expo-sqlite", () => ({
  openDatabaseAsync: vi.fn(),
  deleteDatabaseAsync: vi.fn(),
}));
vi.mock("expo-network", () => ({
  addNetworkStateListener: (listener: (state: NetworkState) => void) => {
    mocks.networkListener = listener;
    return {
      remove: () => {
        mocks.networkListener = undefined;
      },
    };
  },
}));
vi.mock("@/lib/api", () => ({ getApiBase: () => "https://chat.example" }));
vi.mock("@/lib/agents/api", () => ({
  agentFetch: mocks.fetch,
  agentJson: mocks.fetch,
}));
vi.mock("@/lib/agents/stream", () => ({
  AgentSessionStream: class {
    constructor(options: StreamOptions) {
      mocks.options = options;
    }
    start = mocks.start;
    stop = mocks.stop;
    reconnect = mocks.reconnect;
  },
}));

let root: Root;
let container: HTMLElement;
let client: QueryClient;
let consoleError: ReturnType<typeof vi.spyOn>;
const key = queryKeys.agentSession("https://chat.example", "session");
function Probe() {
  const session = useAgentSession("session");
  return <div>{session.snapshot?.status ?? "empty"}</div>;
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.foreground = true;
  mocks.options = undefined;
  const { window } = parseHTML(
    '<html><body><div id="root"></div></body></html>',
  );
  for (const [key, value] of Object.entries({
    window,
    document: window.document,
    navigator: window.navigator,
    HTMLElement: window.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  }))
    vi.stubGlobal(key, value);
  container = window.document.getElementById("root") as unknown as HTMLElement;
  root = createRoot(container);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(async () => {
  await act(async () => root.unmount());
  client.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
async function mount() {
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <Probe />
      </QueryClientProvider>,
    ),
  );
}
async function flushNotifications() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 10));
  });
}

it("observes stream replicas through real React Query without a missing-queryFn diagnostic or a competing fetch", async () => {
  await mount();
  expect(container.textContent).toBe("empty");
  expect(mocks.start).toHaveBeenCalledTimes(1);
  expect(consoleError).not.toHaveBeenCalled();

  await act(async () =>
    mocks.options!.onReplica({
      snapshot: snapshot("running"),
      cursor: { epoch: "epoch", sequence: 1 },
    }),
  );
  await flushNotifications();
  expect(container.textContent).toBe("running");
  await act(async () => {
    await client.invalidateQueries({ queryKey: key });
    await client.refetchQueries({ queryKey: key });
  });
  expect(mocks.fetch).not.toHaveBeenCalled();
  expect(client.getQueryState(key)?.fetchStatus).toBe("idle");
  expect(consoleError).not.toHaveBeenCalled();
});

/** A device's storage, kept in memory. */
function memoryStorage() {
  const entries = new Map<string, string>();
  const writes: string[] = [];
  const storage: DeviceCacheStorage = {
    getItem: async (key) => entries.get(key) ?? null,
    setItem: async (key, value) => {
      writes.push(key);
      entries.set(key, value);
    },
    removeItem: async (key) => void entries.delete(key),
    keys: async () => [...entries.keys()],
  };
  return { writes, storage };
}

it("shows the session the device saved and starts the stream from its cursor", async () => {
  const { storage } = memoryStorage();
  const saved = { snapshot: snapshot("idle"), cursor: { epoch: "epoch", sequence: 7 } };
  const earlier = new QueryClient();
  earlier.setQueryData(key, saved);
  await attachDeviceCache(earlier, "server\nuser", storage).save(key);
  await flushNotifications();
  earlier.clear();

  attachDeviceCache(client, "server\nuser", storage);
  await mount();
  await flushNotifications();
  expect(container.textContent).toBe("idle");
  expect(mocks.start).toHaveBeenCalledTimes(1);
  expect(mocks.options!.initial).toEqual(saved);
  expect(mocks.fetch).not.toHaveBeenCalled();
});

it("starts the stream with nothing when the device has no usable copy", async () => {
  const { storage } = memoryStorage();
  // Another session's replica under this session's key.
  const earlier = new QueryClient();
  earlier.setQueryData(key, {
    snapshot: { ...snapshot("idle"), sessionId: "other" },
    cursor: null,
  });
  await attachDeviceCache(earlier, "server\nuser", storage).save(key);
  await flushNotifications();
  earlier.clear();

  attachDeviceCache(client, "server\nuser", storage);
  await mount();
  await flushNotifications();
  expect(container.textContent).toBe("empty");
  expect(mocks.start).toHaveBeenCalledTimes(1);
  expect(mocks.options!.initial).toBeUndefined();
});

it("saves the session at most once a second while rows arrive, and when it is left", async () => {
  const { writes, storage } = memoryStorage();
  attachDeviceCache(client, "server\nuser", storage);
  await mount();
  await flushNotifications();
  const replica = (status: "running" | "idle", sequence: number) => ({
    snapshot: snapshot(status),
    cursor: { epoch: "epoch", sequence },
  });
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const pass = (ms: number) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  await act(async () => mocks.options!.onReplica(replica("running", 1)));
  await pass(400);
  await act(async () => mocks.options!.onReplica(replica("running", 2)));
  await pass(400);
  expect(writes).toHaveLength(0);
  // One write a second after the first row, holding the newest.
  await pass(200);
  expect(writes).toHaveLength(1);
  expect(JSON.stringify(await storage.getItem(writes[0]))).toContain("sequence\\\":2");

  // A quiet session writes nothing more.
  await pass(5_000);
  expect(writes).toHaveLength(1);

  // Left with a row the timer had not yet saved.
  await act(async () => mocks.options!.onReplica(replica("idle", 3)));
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <div />
      </QueryClientProvider>,
    ),
  );
  await pass(0);
  expect(mocks.stop).toHaveBeenCalledTimes(1);
  expect(writes).toHaveLength(2);
  await pass(5_000);
  expect(writes).toHaveLength(2);
  vi.useRealTimers();
});

it("drops the copy of a session the server no longer has", async () => {
  const { writes, storage } = memoryStorage();
  const earlier = new QueryClient();
  earlier.setQueryData(key, { snapshot: snapshot("idle"), cursor: null });
  await attachDeviceCache(earlier, "server\nuser", storage).save(key);
  earlier.clear();
  expect(await storage.keys()).toHaveLength(1);

  attachDeviceCache(client, "server\nuser", storage);
  await mount();
  await flushNotifications();
  await act(async () => mocks.options!.onGone!());
  await flushNotifications();
  expect(await storage.keys()).toHaveLength(0);

  // Leaving the session does not write it back.
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <div />
      </QueryClientProvider>,
    ),
  );
  await flushNotifications();
  expect(await storage.keys()).toHaveLength(0);
  expect(writes).toHaveLength(1);
});

it("stops saving a session that has grown too large to keep", async () => {
  const { writes, storage } = memoryStorage();
  const saves = vi.spyOn(JSON, "stringify");
  attachDeviceCache(client, "server\nuser", storage);
  await mount();
  await flushNotifications();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const pass = (ms: number) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  const large = (sequence: number) => ({
    snapshot: { ...snapshot("running"), title: "x".repeat(MAX_ENTRY_CHARS) },
    cursor: { epoch: "epoch", sequence },
  });
  await act(async () => mocks.options!.onReplica(large(1)));
  await pass(1_000);
  expect(writes).toHaveLength(0);
  // Written out once, to find it too large.
  const writtenOut = () =>
    saves.mock.results.filter(
      (result) => typeof result.value === "string" && result.value.length > MAX_ENTRY_CHARS,
    ).length;
  expect(writtenOut()).toBe(1);

  // More rows, and leaving: nothing is written out again.
  await act(async () => mocks.options!.onReplica(large(2)));
  await pass(5_000);
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <div />
      </QueryClientProvider>,
    ),
  );
  await pass(0);
  const after = writtenOut();
  saves.mockRestore();
  vi.useRealTimers();
  expect(after).toBe(1);
});

it("does not start a stream for a session left while its copy was being read", async () => {
  let release!: () => void;
  const storage: DeviceCacheStorage = {
    getItem: () => new Promise((resolve) => (release = () => resolve(null))),
    setItem: async () => {},
    removeItem: async () => {},
    keys: async () => [],
  };
  attachDeviceCache(client, "server\nuser", storage);
  await mount();
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <div />
      </QueryClientProvider>,
    ),
  );
  release();
  await flushNotifications();
  expect(mocks.start).not.toHaveBeenCalled();
});

it("renders an existing replica while backgrounded without fetching or opening a stream", async () => {
  mocks.foreground = false;
  client.setQueryData(key, {
    snapshot: snapshot(),
    cursor: { epoch: "epoch", sequence: 1 },
  });
  await mount();
  expect(container.textContent).toBe("idle");
  expect(mocks.start).not.toHaveBeenCalled();
  expect(mocks.fetch).not.toHaveBeenCalled();
  expect(consoleError).not.toHaveBeenCalled();
});

it("keeps the subscription through initial and repeated online network notifications", async () => {
  await mount();
  const online = {
    type: "WIFI",
    isConnected: true,
    isInternetReachable: true,
  } as NetworkState;
  await act(async () => {
    for (let i = 0; i < 5; i++) mocks.networkListener!(online);
    mocks.networkListener!({ ...online, isInternetReachable: undefined });
    mocks.networkListener!({});
    mocks.networkListener!(online);
  });
  expect(mocks.start).toHaveBeenCalledTimes(1);
  expect(mocks.reconnect).not.toHaveBeenCalled();
});

it("reconnects once when the network returns or switches transport", async () => {
  await mount();
  const online = {
    type: "WIFI",
    isConnected: true,
    isInternetReachable: true,
  } as NetworkState;
  await act(async () => {
    mocks.networkListener!({ isConnected: false, isInternetReachable: false });
    mocks.networkListener!({});
    mocks.networkListener!(online);
    mocks.networkListener!(online);
  });
  expect(mocks.reconnect).toHaveBeenCalledTimes(1);
  await act(async () => {
    mocks.networkListener!({ ...online, type: "CELLULAR" } as NetworkState);
    mocks.networkListener!({ ...online, type: "CELLULAR" } as NetworkState);
  });
  expect(mocks.reconnect).toHaveBeenCalledTimes(2);
  await act(async () => {
    mocks.networkListener!({ ...online, isInternetReachable: false });
    mocks.networkListener!(online);
    mocks.networkListener!(online);
  });
  expect(mocks.reconnect).toHaveBeenCalledTimes(3);
});

it("shows pull-to-refresh progress only for an explicit refresh", async () => {
  let connections!: ReturnType<typeof useAgentConnections>;
  function ConnectionsProbe() {
    connections = useAgentConnections();
    return null;
  }
  mocks.fetch.mockResolvedValue({ connections: [] });
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <ConnectionsProbe />
      </QueryClientProvider>,
    ),
  );
  await flushNotifications();
  let finish!: (value: unknown) => void;
  mocks.fetch.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  let request!: Promise<unknown>;
  await act(async () => {
    request = connections.refetch();
  });
  await flushNotifications();
  expect(connections.isFetching).toBe(true);
  expect(connections.refreshing).toBe(false);
  await act(async () => {
    finish({ connections: [] });
    await request;
  });
  await act(async () => {
    request = connections.refresh();
  });
  expect(connections.refreshing).toBe(true);
  await act(async () => {
    finish({ connections: [] });
    await request;
  });
  expect(connections.refreshing).toBe(false);
});

it("fetches drawer recents on opening and keeps the cache when closed", async () => {
  let connections!: ReturnType<typeof useAgentConnections>;
  function DrawerProbe({ open }: { open: boolean }) {
    connections = useAgentConnections({ enabled: open });
    return null;
  }
  async function renderDrawer(open: boolean) {
    await act(async () => root.render(
      <QueryClientProvider client={client}>
        <DrawerProbe open={open} />
      </QueryClientProvider>,
    ));
    await flushNotifications();
  }
  mocks.fetch.mockResolvedValue({ connections: [] });
  await renderDrawer(false);
  expect(mocks.fetch).not.toHaveBeenCalled();
  await renderDrawer(true);
  expect(mocks.fetch).toHaveBeenCalled();
  expect(connections.data).toEqual([]);
  const requests = mocks.fetch.mock.calls.length;
  await renderDrawer(false);
  await client.invalidateQueries({ queryKey: queryKeys.agentConnections("https://chat.example") });
  expect(mocks.fetch).toHaveBeenCalledTimes(requests);
  expect(connections.data).toEqual([]);
  await renderDrawer(true);
  expect(mocks.fetch.mock.calls.length).toBeGreaterThan(requests);
});

it("marks the open session seen when it is idle in the foreground, not while it runs", async () => {
  mocks.fetch.mockResolvedValue(new Response(null, { status: 204 }));
  function Seen({ status }: { status: "idle" | "running" | undefined }) {
    useMarkAgentSessionSeen("session", status);
    return null;
  }
  const render = (status: "idle" | "running" | undefined) =>
    act(async () =>
      root.render(
        <QueryClientProvider client={client}>
          <Seen status={status} />
        </QueryClientProvider>,
      ),
    );
  await render(undefined);
  await render("running");
  expect(mocks.fetch).not.toHaveBeenCalled();
  await render("idle");
  expect(mocks.fetch).toHaveBeenCalledExactlyOnceWith(
    "/api/agent-sessions/session/read",
    expect.objectContaining({ method: "PUT", body: JSON.stringify({ read: true }) }),
  );
  // A session opened in the background waits for the foreground.
  await act(async () => root.unmount());
  mocks.foreground = false;
  root = createRoot(container);
  await render("idle");
  expect(mocks.fetch).toHaveBeenCalledTimes(1);
});

it("moves a session's read mark in the cached list at once and reverts it when the server refuses", async () => {
  const listKey = queryKeys.agentConnections("https://chat.example");
  const connections = [
    {
      id: "codex",
      provider: "codex",
      executable: "codex",
      detectedVersion: null,
      lastValidatedAt: null,
      host: { id: "host", connectorId: "connector", name: "Computer", transport: "local", sshAlias: null },
      workspaces: [
        {
          id: "workspace",
          name: "Project",
          path: "/project",
          sessions: [
            {
              id: "session",
              providerSessionId: "native",
              name: "Finished",
              firstMessage: null,
              messageCount: 2,
              createdAt: 1,
              modifiedAt: 1,
              runtimeStatus: "idle",
              lastTurn: { outcome: "completed", startedAt: 10, endedAt: 50 },
              readTurnEndedAt: null,
            },
          ],
        },
      ],
    },
  ];
  client.setQueryData(listKey, connections);
  let setRead!: ReturnType<typeof useSetAgentSessionRead>;
  function ReadProbe() {
    setRead = useSetAgentSessionRead();
    return null;
  }
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <ReadProbe />
      </QueryClientProvider>,
    ),
  );
  const readTurnEndedAt = () =>
    (client.getQueryData(listKey) as typeof connections)[0].workspaces[0].sessions[0].readTurnEndedAt;
  let finish!: (value: unknown) => void;
  mocks.fetch.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
  await act(async () => {
    setRead.mutate({ sessionId: "session", read: true });
  });
  await flushNotifications();
  expect(readTurnEndedAt()).toBe(50);
  expect(mocks.fetch).toHaveBeenCalledWith(
    "/api/agent-sessions/session/read",
    expect.objectContaining({ method: "PUT", body: JSON.stringify({ read: true }) }),
  );
  await act(async () => {
    finish(new Response(null, { status: 204 }));
  });
  await flushNotifications();
  expect(readTurnEndedAt()).toBe(50);

  // Marking unread moves the mark just before the turn; a refusal refetches.
  mocks.fetch.mockRejectedValueOnce(new Error("Refused"));
  mocks.fetch.mockResolvedValue({ connections });
  await act(async () => {
    setRead.mutate({ sessionId: "session", read: false });
  });
  await flushNotifications();
  expect(client.getQueryState(listKey)?.isInvalidated || readTurnEndedAt() === null).toBe(true);
});
