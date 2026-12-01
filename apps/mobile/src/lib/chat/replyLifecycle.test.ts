import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NetworkState } from "expo-network";
import type { ReplyLifecycle } from "@overtchat/shared";

const mocks = vi.hoisted(() => ({
  appState: "active",
  appListeners: new Set<(state: string) => void>(),
  networkListeners: new Set<(state: NetworkState) => void>(),
  networkState: vi.fn(),
}));
vi.mock("react-native", () => ({
  AppState: {
    get currentState() {
      return mocks.appState;
    },
    addEventListener: (_event: string, listener: (state: string) => void) => {
      mocks.appListeners.add(listener);
      return { remove: () => mocks.appListeners.delete(listener) };
    },
  },
}));
vi.mock("expo-network", () => ({
  getNetworkStateAsync: mocks.networkState,
  addNetworkStateListener: (listener: (state: NetworkState) => void) => {
    mocks.networkListeners.add(listener);
    return { remove: () => mocks.networkListeners.delete(listener) };
  },
}));

const network = (connected: boolean, reachable = connected): NetworkState => ({
  isConnected: connected,
  isInternetReachable: reachable,
});
function emitApp(state: string) {
  mocks.appState = state;
  for (const listener of [...mocks.appListeners]) listener(state);
}
function emitNetwork(state: NetworkState) {
  for (const listener of [...mocks.networkListeners]) listener(state);
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("the phone's reply lifecycle", () => {
  let lifecycle: ReplyLifecycle;
  let changes: Array<{ reconnect: boolean }>;
  let unsubscribe: () => void;

  beforeEach(async () => {
    vi.resetModules();
    mocks.appState = "active";
    mocks.appListeners.clear();
    mocks.networkListeners.clear();
    mocks.networkState.mockReset().mockResolvedValue(network(true));
    ({ replyLifecycle: lifecycle } = await import("./replyLifecycle"));
    changes = [];
    unsubscribe = lifecycle.subscribe((change) => changes.push(change));
    await settle();
  });
  afterEach(() => unsubscribe());

  it("lets the reader use the network only while the app is in front", () => {
    expect(lifecycle.active()).toBe(true);
    emitApp("background");
    expect(lifecycle.active()).toBe(false);
    emitApp("inactive");
    expect(lifecycle.active()).toBe(false);
    emitApp("active");
    expect(lifecycle.active()).toBe(true);
  });

  it("has the connection replaced when the app leaves and when it returns", () => {
    emitApp("background");
    expect(changes).toEqual([{ reconnect: true }]);

    emitApp("active");
    expect(changes).toEqual([{ reconnect: true }, { reconnect: true }]);
  });

  it("reports one change for a way out that passes through two states", () => {
    emitApp("inactive");
    emitApp("background");
    emitApp("background");
    expect(changes).toHaveLength(1);

    emitApp("active");
    emitApp("active");
    expect(changes).toHaveLength(2);
  });

  it("ignores repeated reports of a network that stayed online", () => {
    for (let index = 0; index < 5; index += 1) emitNetwork(network(true));

    expect(changes).toEqual([]);
  });

  it("has the connection replaced once per return of the network, or of its reach", () => {
    emitNetwork(network(false));
    expect(changes).toEqual([]);
    emitNetwork(network(true));
    emitNetwork(network(true));
    expect(changes).toHaveLength(1);

    emitNetwork(network(true, false));
    emitNetwork(network(true));
    expect(changes).toHaveLength(2);
  });

  it("learns of being offline when the platform reports nothing at first", async () => {
    unsubscribe();
    mocks.networkState.mockResolvedValue(network(false));
    unsubscribe = lifecycle.subscribe((change) => changes.push(change));
    await settle();

    emitNetwork(network(true));
    expect(changes).toHaveLength(1);
  });

  it("does not take an unknown network state for a loss", () => {
    emitNetwork({});
    emitNetwork(network(true));
    expect(changes).toEqual([]);

    emitNetwork(network(false));
    emitNetwork({});
    emitNetwork(network(true));
    expect(changes).toHaveLength(1);
  });

  it("does not let a late first answer undo a newer report of being offline", async () => {
    unsubscribe();
    let finish!: (state: NetworkState) => void;
    mocks.networkState.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    unsubscribe = lifecycle.subscribe((change) => changes.push(change));
    emitNetwork(network(false));
    finish(network(true));
    await settle();

    emitNetwork(network(true));
    expect(changes).toHaveLength(1);
  });

  it("keeps listening when the first answer fails", async () => {
    unsubscribe();
    mocks.networkState.mockRejectedValue(new Error("unavailable"));
    unsubscribe = lifecycle.subscribe((change) => changes.push(change));
    await settle();

    emitNetwork(network(false));
    emitNetwork(network(true));
    expect(changes).toHaveLength(1);
  });

  it("watches the phone once for all its listeners, and only while there are any", () => {
    const others: number[] = [];
    const first = lifecycle.subscribe(() => others.push(1));
    const second = lifecycle.subscribe(() => others.push(2));
    expect(mocks.appListeners.size).toBe(1);
    expect(mocks.networkListeners.size).toBe(1);

    emitApp("background");
    expect(others).toEqual([1, 2]);
    expect(changes).toHaveLength(1);

    first();
    second();
    unsubscribe();
    expect(mocks.appListeners.size).toBe(0);
    expect(mocks.networkListeners.size).toBe(0);

    unsubscribe = lifecycle.subscribe((change) => changes.push(change));
    expect(mocks.appListeners.size).toBe(1);
    // It starts from where the app is now, not from where it last looked.
    emitApp("background");
    expect(changes).toHaveLength(1);
    emitApp("active");
    expect(changes).toHaveLength(2);
  });
});
