import { i18n } from "@overtchat/shared/i18n";
import * as Crypto from "expo-crypto";
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import * as SecureStore from "expo-secure-store";
import { Alert, AppState, Platform } from "react-native";
import { useSyncExternalStore } from "react";
import { authFetch } from "@/lib/api";
import { parseNotificationTarget } from "./model";

export type NotificationPreferences = {
  chats: boolean;
  agents: boolean;
  previews: boolean;
  /** Asks this device to approve sign-ins to the account. */
  signIns: boolean;
};
export type NotificationScope = {
  server: string;
  userId: string;
  cookie: string;
};
type Settings = NotificationPreferences & {
  id: string;
  token?: string;
  /**
   * Saved once previews start on. A record without it was written while they
   * started off, when off meant untouched far more often than chosen.
   */
  previewsStartOn?: true;
};
const cache = new Map<string, Settings>();
const listeners = new Set<() => void>();
let active: { scope: NotificationScope; viewing: string | null } | undefined;
let operations = Promise.resolve();
const paused = new Set<string>();
const errors = new Map<string, string>();
const INTRO_KEY = "overtchat.pushIntroShown";

function key(scope: NotificationScope) {
  // Encode every UTF-16 code unit, avoiding URL/user delimiter collisions and
  // SecureStore's restricted key alphabet. Each identity gets its own record.
  return (
    "overtchat.push." +
    JSON.stringify([scope.server, scope.userId])
      .split("")
      .map((char) => char.charCodeAt(0).toString(16).padStart(4, "0"))
      .join("")
  );
}
function emit() {
  listeners.forEach((listener) => listener());
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
export function notificationSettings(scope: NotificationScope): Settings {
  const id = key(scope);
  let settings = cache.get(id);
  if (!settings) {
    try {
      const saved = JSON.parse(
        SecureStore.getItem(id) ?? "null",
      ) as (Omit<Settings, "signIns"> & { signIns?: unknown }) | null;
      if (
        saved &&
        typeof saved.id === "string" &&
        typeof saved.chats === "boolean" &&
        typeof saved.agents === "boolean" &&
        typeof saved.previews === "boolean"
      )
        settings = {
          ...saved,
          // Saved while previews started off: they come on once, and the
          // switch decides from then on.
          previews: saved.previewsStartOn === true ? saved.previews : true,
          previewsStartOn: true,
          // Saved before sign-in approval: devices that already notify also
          // get sign-in requests.
          signIns:
            typeof saved.signIns === "boolean"
              ? saved.signIns
              : saved.chats || saved.agents,
        };
    } catch {
      /* A missing/corrupt preference starts opted out. */
    }
    settings ??= {
      id: Crypto.randomUUID(),
      chats: false,
      agents: false,
      previews: true,
      previewsStartOn: true,
      signIns: false,
    };
    cache.set(id, settings);
  }
  return settings;
}
function save(scope: NotificationScope, settings: Settings) {
  SecureStore.setItem(key(scope), JSON.stringify(settings));
  cache.set(key(scope), settings);
  emit();
}
export function useNotificationSettings(scope: NotificationScope) {
  const settings = useSyncExternalStore(
    subscribe,
    () => notificationSettings(scope),
    () => notificationSettings(scope),
  );
  const error = useSyncExternalStore(
    subscribe,
    () => errors.get(key(scope)),
    () => undefined,
  );
  return { settings, error };
}
function serialized(task: () => Promise<void>): Promise<void> {
  const operation = operations.then(task);
  operations = operation.catch(() => {});
  return operation;
}

async function updateServer(
  scope: NotificationScope,
  settings: Settings,
  enabled: boolean,
) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await authFetch(`${scope.server}/api/push-devices`, {
      method: enabled ? "POST" : "DELETE",
      headers: { "Content-Type": "application/json", Cookie: scope.cookie },
      // `previewsStartOn` is this device's own note, not a preference.
      body: JSON.stringify(
        enabled
          ? { ...settings, previewsStartOn: undefined }
          : { id: settings.id },
      ),
      signal: controller.signal,
    });
    if (!response.ok && !(response.status === 401 && !enabled)) {
      throw new Error(
        response.status === 404
          ? i18n.t("app.mobile.notifications.serverUpdateRequired")
          : i18n.t("app.mobile.notifications.saveFailed"),
      );
    }
  } finally {
    clearTimeout(timeout);
  }
}
async function permitted(request: boolean) {
  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync("chat-responses", {
      name: i18n.t("app.mobile.notifications.channels.chatResponses"),
      importance: Notifications.AndroidImportance.HIGH,
    });
    // The channel id predates alerts for requests and failures; its name says
    // what it carries now.
    await Notifications.setNotificationChannelAsync("agent-idle", {
      name: i18n.t("app.mobile.notifications.channels.agentActivity"),
      importance: Notifications.AndroidImportance.HIGH,
    });
    await Notifications.setNotificationChannelAsync("sign-in-requests", {
      name: i18n.t("app.mobile.notifications.channels.signInRequests"),
      importance: Notifications.AndroidImportance.HIGH,
    });
  }
  let permission = await Notifications.getPermissionsAsync();
  if (request && !permission.granted && permission.canAskAgain)
    permission = await Notifications.requestPermissionsAsync();
  return (
    permission.granted ||
    permission.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL
  );
}
async function register(
  scope: NotificationScope,
  preferences: NotificationPreferences,
  requestPermission: boolean,
) {
  if (paused.has(key(scope))) return;
  let next = { ...notificationSettings(scope), ...preferences };
  const enabled = next.chats || next.agents || next.signIns;
  if (enabled) {
    if (!(await permitted(requestPermission))) {
      await updateServer(scope, next, false);
      throw new Error(i18n.t("app.mobile.notifications.permissionDisabled"));
    }
    const projectId =
      Constants.expoConfig?.extra?.eas?.projectId ??
      Constants.easConfig?.projectId;
    if (!projectId)
      throw new Error(i18n.t("app.mobile.notifications.notConfigured"));
    try {
      next = {
        ...next,
        token: (await Notifications.getExpoPushTokenAsync({ projectId })).data,
      };
    } catch {
      throw new Error(i18n.t("app.mobile.notifications.registerFailed"));
    }
  }
  if (paused.has(key(scope))) return;
  await updateServer(scope, next, enabled);
  save(scope, next);
}

/** Called only from authenticated, foreground routes. One introduction per device. */
export function showNotificationIntro(scope: NotificationScope) {
  if (
    AppState.currentState !== "active" ||
    !active ||
    key(active.scope) !== key(scope) ||
    paused.has(key(scope))
  )
    return;
  try {
    if (SecureStore.getItem(INTRO_KEY) === "true") return;
    // Persist before showing: rerenders, relaunches, or switching accounts must
    // not repeatedly ask. An interrupted prompt can still be enabled in Settings.
    SecureStore.setItem(INTRO_KEY, "true");
  } catch {
    return;
  }
  const settings = notificationSettings(scope);
  if (settings.chats || settings.agents || settings.signIns) return;
  Alert.alert(
    i18n.t("app.mobile.notifications.introTitle"),
    i18n.t("app.mobile.notifications.introBody"),
    [
      { text: i18n.t("common.actions.notNow"), style: "cancel" },
      {
        text: i18n.t("app.alertsIntro.enable"),
        onPress: () => {
          // A dialog may outlive its login; never register a previous identity.
          if (
            !active ||
            key(active.scope) !== key(scope) ||
            paused.has(key(scope))
          )
            return;
          void changeNotificationPreferences(active.scope, {
            chats: true,
            agents: true,
            signIns: true,
          }).catch((error: unknown) => {
            if (active && key(active.scope) === key(scope)) {
              Alert.alert(
                i18n.t("app.mobile.notifications.enableFailedTitle"),
                error instanceof Error
                  ? error.message
                  : i18n.t("app.mobile.notifications.enableFailedFallback"),
              );
            }
          });
        },
      },
    ],
    { cancelable: true },
  );
}

export function changeNotificationPreferences(
  scope: NotificationScope,
  patch: Partial<NotificationPreferences>,
) {
  return serialized(async () => {
    try {
      await register(scope, { ...notificationSettings(scope), ...patch }, true);
      errors.delete(key(scope));
    } catch (error) {
      errors.set(
        key(scope),
        error instanceof Error
          ? error.message
          : i18n.t("app.mobile.notifications.updateFailed"),
      );
      throw error;
    } finally {
      emit();
    }
  });
}
export function syncNotifications(scope: NotificationScope) {
  if (paused.has(key(scope))) return Promise.resolve();
  const settings = notificationSettings(scope);
  if (!settings.chats && !settings.agents && !settings.signIns)
    return Promise.resolve();
  return serialized(async () => {
    try {
      await register(scope, notificationSettings(scope), false);
      errors.delete(key(scope));
    } catch (error) {
      errors.set(
        key(scope),
        error instanceof Error
          ? error.message
          : i18n.t("app.mobile.notifications.syncFailed"),
      );
    } finally {
      emit();
    }
  });
}
export function setActiveNotificationScope(
  scope: NotificationScope,
  viewing: string | null,
) {
  paused.delete(key(scope));
  active = { scope, viewing };
}
export function clearActiveNotificationScope(scope: NotificationScope) {
  if (active && key(active.scope) === key(scope)) active = undefined;
}
export async function revokeNotifications(scope: NotificationScope) {
  paused.add(key(scope));
  clearActiveNotificationScope(scope);
  try {
    await serialized(() =>
      updateServer(scope, notificationSettings(scope), false),
    );
  } finally {
    await Notifications.dismissAllNotificationsAsync().catch(() => {});
    Notifications.clearLastNotificationResponse();
  }
}

// Install at module load so foreground delivery never shows an unscoped alert.
Notifications.setNotificationHandler({
  handleNotification: async (notification) => {
    const settings = active ? notificationSettings(active.scope) : undefined;
    const target = settings
      ? parseNotificationTarget(notification.request.content.data, settings.id)
      : null;
    const enabled =
      target?.kind === "chat"
        ? settings?.chats
        : target?.kind === "agent"
          ? settings?.agents
          : settings?.signIns;
    const show = Boolean(
      target &&
        enabled &&
        !(
          AppState.currentState === "active" &&
          // The app shows a sign-in request itself while it's open.
          (target.kind === "sign-in" ||
            active?.viewing === `${target.kind}:${target.targetId}`)
        ),
    );
    return {
      shouldShowBanner: show,
      shouldShowList: show,
      shouldPlaySound: show,
      shouldSetBadge: false,
    };
  },
});
