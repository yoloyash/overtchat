import type { ReplyLifecycle } from "@overtchat/shared";
import { AppState } from "react-native";
import * as Network from "expo-network";

type Listener = (change: { reconnect: boolean }) => void;

// What the phone tells the reply reader. The system takes the sockets of an
// app in the background within seconds, so the reader holds no connection
// there and makes a new one when the app is back in front. A network that
// returns after being away means the same: the old connection is gone.

const listeners = new Set<Listener>();
let stopWatching: (() => void) | null = null;

function notify() {
  for (const listener of [...listeners]) listener({ reconnect: true });
}

function watch(): () => void {
  let foreground = AppState.currentState === "active";
  const appState = AppState.addEventListener("change", (state) => {
    const next = state === "active";
    if (next === foreground) return;
    foreground = next;
    notify();
  });

  // Android also reports capability changes while it stays online. Only a
  // network that was away and has returned replaces the connection.
  let online: boolean | undefined;
  let heardFromNetwork = false;
  let stopped = false;
  const isOnline = (state: Network.NetworkState) => {
    if (state.isConnected === false || state.isInternetReachable === false) {
      return false;
    }
    return state.isConnected === true ? true : undefined;
  };
  const network = Network.addNetworkStateListener((state) => {
    heardFromNetwork = true;
    const next = isOnline(state);
    if (next === undefined) return;
    const returned = online === false && next;
    online = next;
    if (returned) notify();
  });
  // Learn of being offline even if the platform reports nothing at first. A
  // late answer must not replace what the listener has heard since.
  void Network.getNetworkStateAsync()
    .then((state) => {
      if (!stopped && !heardFromNetwork) online = isOnline(state);
    })
    .catch(() => undefined);

  return () => {
    stopped = true;
    appState.remove();
    network.remove();
  };
}

export const replyLifecycle: ReplyLifecycle = {
  active: () => AppState.currentState === "active",
  subscribe(listener) {
    listeners.add(listener);
    stopWatching ??= watch();
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0) {
        stopWatching?.();
        stopWatching = null;
      }
    };
  },
};
