/** Vibration d'une notification : 2 coups courts puis 1 long. Doit rester identique à VIBRATE dans public/sw.js. */
export const VIBRATE_PATTERN = [300, 120, 300, 120, 600];

/** Options communes des notifications système (locales et push). */
export const NOTIFICATION_OPTIONS = {
  icon: "/icons/neutral/icon-192.png",
  badge: "/icons/neutral/favicon-32.png",
  vibrate: VIBRATE_PATTERN,
  silent: false,
  requireInteraction: true,
} as const;
