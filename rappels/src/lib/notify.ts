"use client";

import type { NotificationContent } from "./notification-text";
import { NOTIFICATION_OPTIONS, VIBRATE_PATTERN } from "./notify-options";
import { reminderLabel } from "./service";
import { showToast } from "./toast";

export type { NotificationContent } from "./notification-text";
export { buildNotification, buildSlotNotification } from "./notification-text";

export function notificationsSupported(): boolean {
  return typeof window !== "undefined" && "Notification" in window && "serviceWorker" in navigator;
}

export function permission(): NotificationPermission | "unsupported" {
  return notificationsSupported() ? Notification.permission : "unsupported";
}

export async function requestPermission(): Promise<NotificationPermission | "unsupported"> {
  if (!notificationsSupported()) return "unsupported";
  const result = await Notification.requestPermission();
  window.dispatchEvent(new Event("hb-permission"));
  return result;
}

/**
 * Simulation locale : bandeau dans l'app + notification système si la permission est accordée.
 * (Les vrais push, eux, arrivent même app fermée : voir docs/NOTIFICATIONS.md.)
 */
export async function sendLocalNotification({ title, body }: NotificationContent, tag = "hb-test") {
  showToast(title, body);
  try {
    navigator.vibrate?.(VIBRATE_PATTERN); // app ouverte : vibre aussi (Android ; iPhone ne gère pas cette API)
  } catch {
    /* non supporté */
  }
  if (permission() !== "granted") return;
  try {
    const reg = await navigator.serviceWorker.ready;
    // « renotify », « vibrate » et « requireInteraction » existent dans les navigateurs mais pas dans les types DOM de TypeScript.
    const options = { body, tag, renotify: true, ...NOTIFICATION_OPTIONS, data: { url: "/" } };
    await reg.showNotification(title, options as NotificationOptions);
  } catch {
    /* le bandeau dans l'app a déjà été affiché */
  }
}

export { reminderLabel };
