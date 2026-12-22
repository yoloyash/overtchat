import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { NotificationResponse } from "expo-notifications";
const mocks = vi.hoisted(() => ({
  userId: "alice" as string | undefined,
  server: "http://server",
  pathname: "/chat",
  segments: ["(authed)", "(drawer)", "chat"],
  cookie: "cookie" as string | undefined,
  last: null as NotificationResponse | null,
  listener: undefined as ((response: NotificationResponse) => void) | undefined,
  received: undefined as
    | ((notification: NotificationResponse["notification"]) => void)
    | undefined,
  invalidate: vi.fn(),
  showSignIn: vi.fn(),
  navigate: vi.fn(),
  dismissTo: vi.fn(),
  sync: vi.fn(),
  intro: vi.fn(),
  active: vi.fn(),
  clearActive: vi.fn(),
  remove: vi.fn(),
  token: undefined as ((token: { type: string; data: unknown }) => void) | undefined,
}));
vi.mock("expo-notifications", () => ({
  DEFAULT_ACTION_IDENTIFIER: "default",
  getLastNotificationResponse: () => mocks.last,
  clearLastNotificationResponse: () => {
    mocks.last = null;
  },
  addPushTokenListener: (listener: typeof mocks.token) => {
    mocks.token = listener;
    return { remove: vi.fn() };
  },
  addNotificationResponseReceivedListener: (
    listener: typeof mocks.listener,
  ) => {
    mocks.listener = listener;
    return { remove: mocks.remove };
  },
  addNotificationReceivedListener: (listener: typeof mocks.received) => {
    mocks.received = listener;
    return { remove: vi.fn() };
  },
}));
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: mocks.invalidate }),
}));
vi.mock("@/lib/queries/signInRequests", () => ({
  showSignInRequest: mocks.showSignIn,
}));
vi.mock("expo-network", () => ({
  addNetworkStateListener: () => ({ remove: vi.fn() }),
}));
vi.mock("react-native", () => ({
  AppState: {
    currentState: "active",
    addEventListener: () => ({ remove: vi.fn() }),
  },
}));
vi.mock("expo-router", () => ({
  router: { navigate: mocks.navigate, dismissTo: mocks.dismissTo },
  usePathname: () => mocks.pathname,
  useSegments: () => mocks.segments,
}));
vi.mock("@/lib/auth/client", () => ({
  getAuthClient: () => ({
    useSession: () => ({
      data: mocks.userId ? { user: { id: mocks.userId } } : null,
    }),
  }),
}));
vi.mock("@/lib/api", () => ({
  getApiBase: () => mocks.server,
  getAuthCookie: () => "cookie",
}));
vi.mock("@/lib/auth/useAuthCookie", () => ({ useAuthCookie: () => mocks.cookie }));
vi.mock("./client", () => ({
  notificationSettings: ({
    server,
    userId,
  }: {
    server: string;
    userId: string;
  }) => ({ id: `${server}:${userId}` }),
  syncNotifications: mocks.sync,
  showNotificationIntro: mocks.intro,
  setActiveNotificationScope: mocks.active,
  clearActiveNotificationScope: mocks.clearActive,
}));
import { useNotifications } from "./useNotifications";
let root: Root;
const chat = {
  activeChatId: "current",
  isNewChat: false,
  activeProjectId: null,
  openChat: vi.fn(),
  startNewChat: vi.fn(),
};
function Probe() {
  useNotifications(chat);
  return null;
}
function notification(
  kind = "chat",
  registrationId = "http://server:alice",
): NotificationResponse {
  return {
    actionIdentifier: "default",
    notification: {
      date: Date.now(),
      request: {
        identifier: `${kind}-push`,
        trigger: { type: "push" },
        content: {
          title: "Ready",
          subtitle: null,
          body: null,
          categoryIdentifier: null,
          sound: null,
          image: null,
          threadIdentifier: null,
          data: {
            kind,
            registrationId,
            targetId: "target",
            notificationId: "push",
          },
        },
      },
    },
  };
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.userId = "alice";
  mocks.cookie = "cookie";
  mocks.server = "http://server";
  mocks.pathname = "/chat";
  mocks.segments = ["(authed)", "(drawer)", "chat"];
  mocks.last = null;
  mocks.listener = undefined;
  mocks.sync.mockResolvedValue(undefined);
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
  root = createRoot(
    window.document.getElementById("root") as unknown as HTMLElement,
  );
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});
async function render() {
  await act(async () => root.render(<Probe />));
}
it("waits for the asynchronous cookie before syncing or consuming a cold-start notification", async () => {
  mocks.cookie = undefined;
  mocks.last = notification();
  await render();
  expect(mocks.sync).not.toHaveBeenCalled();
  expect(mocks.navigate).not.toHaveBeenCalled();
  mocks.cookie = "cookie";
  await render();
  expect(mocks.sync).toHaveBeenCalled();
  expect(mocks.navigate).toHaveBeenCalledTimes(1);
});
it("opens the persisted chat on a cold notification launch and consumes it once", async () => {
  mocks.last = notification();
  await render();
  expect(chat.openChat).toHaveBeenCalledExactlyOnceWith("target");
  expect(mocks.navigate).toHaveBeenCalledExactlyOnceWith("/chat");
  expect(mocks.last).toBeNull();
  await act(async () => mocks.listener?.(notification()));
  expect(mocks.navigate).toHaveBeenCalledTimes(1);
});
it("opens an agent on a cold launch, before the route under the layout is known", async () => {
  mocks.segments = ["(authed)"];
  mocks.last = notification("agent");
  await render();
  expect(mocks.navigate).toHaveBeenCalledExactlyOnceWith({
    pathname: "/agent/[id]",
    params: { id: "target" },
  });
  expect(mocks.dismissTo).not.toHaveBeenCalled();
});
it("opens an agent on a warm notification tap", async () => {
  await render();
  await act(async () => mocks.listener?.(notification("agent")));
  expect(mocks.navigate).toHaveBeenCalledExactlyOnceWith({
    pathname: "/agent/[id]",
    params: { id: "target" },
  });
  expect(chat.openChat).not.toHaveBeenCalled();
});
it("returns to the drawer under a stacked screen instead of opening a second one", async () => {
  mocks.segments = ["(authed)", "settings", "index"];
  await render();
  await act(async () => mocks.listener?.(notification()));
  expect(chat.openChat).toHaveBeenCalledExactlyOnceWith("target");
  expect(mocks.dismissTo).toHaveBeenCalledExactlyOnceWith("/chat");
  mocks.segments = ["(authed)", "search"];
  await render();
  await act(async () => mocks.listener?.(notification("agent")));
  expect(mocks.dismissTo).toHaveBeenLastCalledWith({
    pathname: "/agent/[id]",
    params: { id: "target" },
  });
  expect(mocks.navigate).not.toHaveBeenCalled();
});
it("waits for authentication before handling a cold-start notification", async () => {
  mocks.userId = undefined;
  mocks.last = notification();
  await render();
  expect(mocks.navigate).not.toHaveBeenCalled();
  mocks.userId = "alice";
  await render();
  expect(mocks.navigate).toHaveBeenCalledTimes(1);
});
it("does not navigate for a different server/account and cleans up on sign-out", async () => {
  mocks.last = notification("chat", "other-server:alice");
  await render();
  expect(mocks.navigate).not.toHaveBeenCalled();
  mocks.userId = undefined;
  await render();
  expect(mocks.remove).toHaveBeenCalled();
  expect(mocks.clearActive).toHaveBeenCalled();
});

it("introduces notifications only once the login is available", async () => {
  mocks.userId = undefined;
  await render();
  expect(mocks.intro).not.toHaveBeenCalled();
  mocks.userId = "alice";
  await render();
  expect(mocks.intro).toHaveBeenCalledExactlyOnceWith({
    server: "http://server",
    userId: "alice",
    cookie: "cookie",
  });
});

it("opens a sign-in request from its notification, even one seen before", async () => {
  await render();
  await act(async () => mocks.listener?.(notification("sign-in")));
  expect(mocks.showSignIn).toHaveBeenCalledExactlyOnceWith("target", {
    again: true,
  });
  expect(mocks.navigate).not.toHaveBeenCalled();
});

it("checks for a sign-in request as soon as one arrives in the foreground", async () => {
  await render();
  await act(async () => mocks.received?.(notification("sign-in").notification));
  expect(mocks.invalidate).toHaveBeenCalledExactlyOnceWith({
    queryKey: ["sign-in-requests", "http://server"],
  });
  await act(async () => mocks.received?.(notification("chat").notification));
  await act(async () =>
    mocks.received?.(notification("sign-in", "other-server:alice").notification),
  );
  expect(mocks.invalidate).toHaveBeenCalledTimes(1);
});
it("registers again only when the push service reports a different token", async () => {
  await render();
  expect(mocks.sync).toHaveBeenCalledTimes(1);
  // Each sync fetches the token, and fetching reports it again.
  mocks.sync.mockImplementation(async () => {
    mocks.token!({ type: "android", data: "device-token" });
  });
  await act(async () => mocks.token!({ type: "android", data: "device-token" }));
  expect(mocks.sync).toHaveBeenCalledTimes(2);
  await act(async () => mocks.token!({ type: "android", data: "device-token" }));
  expect(mocks.sync).toHaveBeenCalledTimes(2);
  // The service rolled the token: that is worth telling the server.
  mocks.sync.mockResolvedValue(undefined);
  await act(async () => mocks.token!({ type: "android", data: "rolled-token" }));
  expect(mocks.sync).toHaveBeenCalledTimes(3);
  // Registered with the token as reported, so it is not fetched again.
  expect(mocks.sync).toHaveBeenLastCalledWith(
    { server: "http://server", userId: "alice", cookie: "cookie" },
    { type: "android", data: "rolled-token" },
  );
});
