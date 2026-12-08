import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { useRouter } from "expo-router";
import * as SecureStore from "expo-secure-store";
import { useEffect } from "react";
import { Platform } from "react-native";
import { api } from "@/lib/api";
import { routeForLink } from "@/lib/wishes";

const DEVICE_KEY = "lluvia.device.id";
const PUSH_KEY = "lluvia.push.enabled";

export type PushResult =
  | { ok: true }
  | { ok: false; reason: "unsupported" | "no_device" | "no_project" | "denied" | "failed"; message: string };

/** EAS project id: needed to ask Expo for a push token. Absent in local development builds. */
export const pushProjectId = (): string | null =>
  (Constants.expoConfig?.extra?.eas?.projectId as string | undefined) ?? Constants.easConfig?.projectId ?? null;

export const isPushOn = async () => (await SecureStore.getItemAsync(PUSH_KEY)) === "1";

/**
 * Asks for permission and registers this phone for push. Only called when the person taps the button,
 * never on launch. What the notification says is decided by the server (previews hidden by default).
 */
export async function enablePush(): Promise<PushResult> {
  if (Platform.OS !== "ios" && Platform.OS !== "android") {
    return { ok: false, reason: "unsupported", message: "Push notifications work in the iPhone and Android apps." };
  }
  const deviceId = await SecureStore.getItemAsync(DEVICE_KEY);
  if (!deviceId) return { ok: false, reason: "no_device", message: "This phone isn't registered yet. Restart the app and try again." };
  const projectId = pushProjectId();
  if (!projectId) {
    return { ok: false, reason: "no_project", message: "This build isn't set up for push yet (no EAS project). Notifications still appear in the app." };
  }
  try {
    if (Platform.OS === "android") {
      await Notifications.setNotificationChannelAsync("default", { name: "Reminders", importance: Notifications.AndroidImportance.DEFAULT });
    }
    let { status } = await Notifications.getPermissionsAsync();
    if (status !== "granted") status = (await Notifications.requestPermissionsAsync()).status;
    if (status !== "granted") {
      return { ok: false, reason: "denied", message: "Notifications are turned off for LLUVIA in your phone's settings." };
    }
    const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
    await api.notifications.setPushToken(deviceId, token);
    await SecureStore.setItemAsync(PUSH_KEY, "1");
    return { ok: true };
  } catch {
    return { ok: false, reason: "failed", message: "Couldn't turn on push notifications on this phone. Try again later." };
  }
}

export async function disablePush(): Promise<void> {
  const deviceId = await SecureStore.getItemAsync(DEVICE_KEY);
  if (deviceId) await api.notifications.removePushToken(deviceId);
  await SecureStore.deleteItemAsync(PUSH_KEY);
}

/** Opens the matching screen when a push notification is tapped. */
export function usePushTaps() {
  const router = useRouter();
  useEffect(() => {
    if (Platform.OS !== "ios" && Platform.OS !== "android") return;
    Notifications.setNotificationHandler({
      handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
    });
    const open = (r: Notifications.NotificationResponse | null) => {
      const link = r?.notification.request.content.data?.link;
      const href = typeof link === "string" ? routeForLink(link) : null;
      if (href) router.push(href);
    };
    void Notifications.getLastNotificationResponseAsync().then(open).catch(() => undefined);
    const sub = Notifications.addNotificationResponseReceivedListener(open);
    return () => sub.remove();
  }, [router]);
}
