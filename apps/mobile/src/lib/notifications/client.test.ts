import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  storage: new Map<string, string>(),
  alert: vi.fn(),
  authFetch: vi.fn(),
  permissions: vi.fn(),
  requestPermissions: vi.fn(),
  token: vi.fn(),
  channel: vi.fn(),
  handler: vi.fn(),
  dismiss: vi.fn(),
  clear: vi.fn(),
  appState: { currentState: "active" },
}));
vi.mock("expo-crypto", () => ({ randomUUID: () => crypto.randomUUID() }));
vi.mock("expo-constants", () => ({
  default: { expoConfig: { extra: { eas: { projectId: "project" } } } },
}));
vi.mock("expo-secure-store", () => ({
  getItem: (key: string) => mocks.storage.get(key) ?? null,
  setItem: (key: string, value: string) => {
    mocks.storage.set(key, value);
  },
}));
vi.mock("react-native", () => ({
  Alert: { alert: mocks.alert },
  AppState: mocks.appState,
  Platform: { OS: "android" },
}));
vi.mock("@/lib/api", () => ({ authFetch: mocks.authFetch }));
vi.mock("expo-notifications", () => ({
  getPermissionsAsync: mocks.permissions,
  requestPermissionsAsync: mocks.requestPermissions,
  getExpoPushTokenAsync: mocks.token,
  setNotificationChannelAsync: mocks.channel,
  setNotificationHandler: mocks.handler,
  AndroidImportance: { HIGH: 4 },
  IosAuthorizationStatus: { PROVISIONAL: 3 },
  dismissAllNotificationsAsync: mocks.dismiss,
  clearLastNotificationResponse: mocks.clear,
}));
import {
  changeNotificationPreferences,
  notificationSettings,
  revokeNotifications,
  setActiveNotificationScope,
  clearActiveNotificationScope,
  syncNotifications,
  showNotificationIntro,
  type NotificationScope,
} from "./client";
const handleNotification = mocks.handler.mock.calls[0][0].handleNotification;
/** Where the app keeps one identity's settings on the device. */
const storageKey = (scope: NotificationScope) =>
  "overtchat.push." +
  JSON.stringify([scope.server, scope.userId])
    .split("")
    .map((char) => char.charCodeAt(0).toString(16).padStart(4, "0"))
    .join("");
let scope: NotificationScope;
beforeEach(() => {
  mocks.storage.clear();
  mocks.alert.mockReset();
  scope = {
    server: `http://server-${crypto.randomUUID()}`,
    userId: "alice",
    cookie: "cookie-alice",
  };
  mocks.authFetch
    .mockReset()
    .mockResolvedValue(new Response(null, { status: 204 }));
  mocks.permissions.mockReset().mockResolvedValue({ granted: true });
  mocks.requestPermissions.mockReset().mockResolvedValue({ granted: true });
  mocks.token.mockReset().mockResolvedValue({ data: "ExpoPushToken[device]" });
  mocks.channel.mockReset().mockResolvedValue(null);
  mocks.dismiss.mockReset().mockResolvedValue(null);
  mocks.clear.mockClear();
  mocks.appState.currentState = "active";
});

describe("per-device push settings", () => {
  it("starts opted out without requesting permission or registering", async () => {
    // Previews are ready for whenever notifications are turned on.
    expect(notificationSettings(scope)).toMatchObject({
      chats: false,
      agents: false,
      previews: true,
    });
    await syncNotifications(scope);
    expect(mocks.permissions).not.toHaveBeenCalled();
    expect(mocks.authFetch).not.toHaveBeenCalled();
  });
  it("asks permission only on opt-in and sends scoped authenticated preferences", async () => {
    mocks.permissions.mockResolvedValue({ granted: false, canAskAgain: true });
    await changeNotificationPreferences(scope, { chats: true });
    expect(mocks.requestPermissions).toHaveBeenCalledTimes(1);
    // Android drops pushes on unknown channels, so the ids never change.
    expect(mocks.channel.mock.calls.map(([id, options]) => [id, options.name])).toEqual([
      ["chat-responses", "Chat responses"],
      ["agent-idle", "Agent activity"],
      ["sign-in-requests", "Sign-in requests"],
    ]);
    expect(notificationSettings(scope).chats).toBe(true);
    const [url, init] = mocks.authFetch.mock.calls[0];
    expect(url).toBe(`${scope.server}/api/push-devices`);
    expect(init.headers.Cookie).toBe("cookie-alice");
    expect(JSON.parse(init.body)).toMatchObject({
      chats: true,
      agents: false,
      previews: true,
      token: "ExpoPushToken[device]",
    });
    expect(JSON.parse(init.body)).not.toHaveProperty("previewsStartOn");
  });
  it("turns previews on once for a device saved while they started off, then keeps its choice", async () => {
    // Settings saved by an app from before previews started on.
    const deviceId = crypto.randomUUID();
    mocks.storage.set(
      storageKey(scope),
      JSON.stringify({
        id: deviceId,
        token: "ExpoPushToken[device]",
        chats: true,
        agents: true,
        previews: false,
        signIns: true,
      }),
    );
    expect(notificationSettings(scope)).toMatchObject({ id: deviceId, previews: true });

    // The next launch tells the server, and saves that this happened.
    await syncNotifications(scope);
    expect(JSON.parse(mocks.authFetch.mock.calls[0][1].body)).toMatchObject({
      id: deviceId,
      chats: true,
      previews: true,
    });
    expect(JSON.parse(mocks.storage.get(storageKey(scope))!)).toMatchObject({
      previews: true,
      previewsStartOn: true,
    });

    // Turned off since: what a later launch reads from storage stays off.
    await changeNotificationPreferences(scope, { previews: false });
    expect(JSON.parse(mocks.authFetch.mock.calls.at(-1)![1].body).previews).toBe(false);
    expect(JSON.parse(mocks.storage.get(storageKey(scope))!)).toMatchObject({
      previews: false,
      previewsStartOn: true,
    });
    // Settings are read from storage once per launch: a copy stands in for the next one.
    const relaunched = { ...scope, server: `http://relaunch-${crypto.randomUUID()}` };
    mocks.storage.set(storageKey(relaunched), mocks.storage.get(storageKey(scope))!);
    expect(notificationSettings(relaunched)).toMatchObject({ id: deviceId, previews: false });
  });
  it("keeps opt-in off on denied permission or registration failure", async () => {
    mocks.permissions.mockResolvedValue({ granted: false, canAskAgain: false });
    await expect(
      changeNotificationPreferences(scope, { chats: true }),
    ).rejects.toThrow("phone's settings");
    expect(notificationSettings(scope).chats).toBe(false);
    expect(mocks.token).not.toHaveBeenCalled();
    mocks.permissions.mockResolvedValue({ granted: true });
    mocks.authFetch.mockResolvedValue(new Response(null, { status: 500 }));
    await expect(
      changeNotificationPreferences(scope, { chats: true }),
    ).rejects.toThrow("Couldn't save");
    expect(notificationSettings(scope).chats).toBe(false);
  });
  it("revokes server delivery when OS permission is removed without prompting again", async () => {
    await changeNotificationPreferences(scope, { chats: true });
    mocks.permissions.mockResolvedValue({ granted: false, canAskAgain: true });
    await syncNotifications(scope);
    expect(mocks.authFetch.mock.calls.at(-1)?.[1].method).toBe("DELETE");
    expect(mocks.requestPermissions).not.toHaveBeenCalled();
  });
  it("isolates preferences by user and server", async () => {
    await changeNotificationPreferences(scope, { chats: true });
    const otherUser = notificationSettings({ ...scope, userId: "bob" });
    const otherServer = notificationSettings({
      ...scope,
      server: "http://another-server",
    });
    expect(otherUser.chats).toBe(false);
    expect(otherServer.chats).toBe(false);
    expect(otherUser.id).not.toBe(notificationSettings(scope).id);
    expect(otherServer.id).not.toBe(notificationSettings(scope).id);
  });
  it("suppresses only notifications for the viewed conversation and rejects other identities", async () => {
    await changeNotificationPreferences(scope, { chats: true, agents: true });
    setActiveNotificationScope(scope, "chat:chat-id");
    const data = {
      kind: "chat",
      targetId: "chat-id",
      registrationId: notificationSettings(scope).id,
      notificationId: "notification",
    };
    const incoming = (value: unknown) =>
      handleNotification({ request: { content: { data: value } } });
    expect((await incoming(data)).shouldShowBanner).toBe(false);
    expect(
      (await incoming({ ...data, targetId: "another-chat" })).shouldShowBanner,
    ).toBe(true);
    expect(
      (await incoming({ ...data, registrationId: "other-account" }))
        .shouldShowBanner,
    ).toBe(false);
    mocks.appState.currentState = "background";
    expect((await incoming(data)).shouldShowBanner).toBe(true);
    clearActiveNotificationScope(scope);
    expect((await incoming(data)).shouldShowBanner).toBe(false);
  });
  it("serializes settings changes so the last toggle wins", async () => {
    await Promise.all([
      changeNotificationPreferences(scope, { chats: true }),
      changeNotificationPreferences(scope, { chats: false }),
    ]);
    expect(notificationSettings(scope).chats).toBe(false);
    expect(mocks.authFetch.mock.calls.at(-1)?.[1].method).toBe("DELETE");
  });
  it("revokes on sign-out and prevents a late sync from re-registering", async () => {
    await changeNotificationPreferences(scope, { chats: true });
    await Promise.all([syncNotifications(scope), revokeNotifications(scope)]);
    await syncNotifications(scope);
    expect(mocks.authFetch.mock.calls.at(-1)?.[1].method).toBe("DELETE");
    expect(mocks.dismiss).toHaveBeenCalled();
    expect(mocks.clear).toHaveBeenCalled();
  });
});

describe("sign-in requests", () => {
  it("can be the only thing this device is notified about", async () => {
    await changeNotificationPreferences(scope, { signIns: true });
    const [, init] = mocks.authFetch.mock.calls[0];
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toMatchObject({
      chats: false,
      agents: false,
      signIns: true,
    });
    mocks.authFetch.mockClear();
    await syncNotifications(scope);
    expect(mocks.authFetch).toHaveBeenCalledTimes(1);
  });
  it("are on for devices that already had notifications on before they existed", () => {
    // Settings saved by an app from before sign-in approval.
    const saved = (server: string, chats: boolean) => {
      const legacy = { ...scope, server };
      mocks.storage.set(
        storageKey(legacy),
        JSON.stringify({ id: crypto.randomUUID(), chats, agents: false, previews: false }),
      );
      return notificationSettings(legacy);
    };
    expect(saved(`http://on-${crypto.randomUUID()}`, true).signIns).toBe(true);
    expect(saved(`http://off-${crypto.randomUUID()}`, false).signIns).toBe(false);
  });
  it("show in the app instead of as a banner while it's open", async () => {
    await changeNotificationPreferences(scope, { signIns: true });
    setActiveNotificationScope(scope, null);
    const data = {
      kind: "sign-in",
      targetId: "request",
      registrationId: notificationSettings(scope).id,
      notificationId: "notification",
    };
    const incoming = () =>
      handleNotification({ request: { content: { data } } });
    expect((await incoming()).shouldShowBanner).toBe(false);
    mocks.appState.currentState = "background";
    expect((await incoming()).shouldShowBanner).toBe(true);
    await changeNotificationPreferences(scope, { signIns: false });
    expect((await incoming()).shouldShowBanner).toBe(false);
    clearActiveNotificationScope(scope);
  });
});

describe("notification introduction after login", () => {
  it("asks once, without requesting Android permission until Enable is chosen", async () => {
    setActiveNotificationScope(scope, null);
    showNotificationIntro(scope);
    showNotificationIntro(scope);
    expect(mocks.alert).toHaveBeenCalledTimes(1);
    expect(mocks.alert.mock.calls[0][0]).toBe("Know when it’s ready");
    expect(mocks.permissions).not.toHaveBeenCalled();
    const buttons = mocks.alert.mock.calls[0][2];
    expect(buttons[0]).toMatchObject({ text: "Not now", style: "cancel" });
    mocks.permissions.mockResolvedValue({ granted: false, canAskAgain: true });
    buttons[1].onPress();
    // Queue a no-op preference change to wait for the introduction's operation.
    await changeNotificationPreferences(scope, {});
    expect(mocks.requestPermissions).toHaveBeenCalled();
    expect(notificationSettings(scope)).toMatchObject({
      chats: true,
      agents: true,
      previews: true,
    });
  });
  it("does not nag after dismissal or when switching accounts", () => {
    setActiveNotificationScope(scope, null);
    showNotificationIntro(scope);
    const other = { ...scope, userId: "bob" };
    setActiveNotificationScope(other, null);
    showNotificationIntro(other);
    expect(mocks.alert).toHaveBeenCalledTimes(1);
    expect(mocks.authFetch).not.toHaveBeenCalled();
  });
  it("waits until the authenticated app is foregrounded", () => {
    clearActiveNotificationScope(scope);
    showNotificationIntro(scope);
    expect(mocks.alert).not.toHaveBeenCalled();
    setActiveNotificationScope(scope, null);
    mocks.appState.currentState = "background";
    showNotificationIntro(scope);
    expect(mocks.alert).not.toHaveBeenCalled();
    mocks.appState.currentState = "active";
    showNotificationIntro(scope);
    expect(mocks.alert).toHaveBeenCalledTimes(1);
  });
  it("does not ask existing notification users again", async () => {
    await changeNotificationPreferences(scope, { chats: true });
    setActiveNotificationScope(scope, null);
    showNotificationIntro(scope);
    expect(mocks.alert).not.toHaveBeenCalled();
    expect(notificationSettings(scope)).toMatchObject({
      chats: true,
      agents: false,
    });
  });
  it("ignores Enable from a dialog belonging to a previous login", () => {
    setActiveNotificationScope(scope, null);
    showNotificationIntro(scope);
    const enable = mocks.alert.mock.calls[0][2][1].onPress;
    clearActiveNotificationScope(scope);
    enable();
    expect(mocks.permissions).not.toHaveBeenCalled();
    expect(mocks.authFetch).not.toHaveBeenCalled();
  });
});
