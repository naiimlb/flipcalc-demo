/* Service worker de l'app Rappels : hors-ligne simple + notifications (locales et, plus tard, push). */
const CACHE = "hb-rappels-v6";
// Vibration d'une notification (motif : 2 coups courts puis 1 long, répétés). Doit rester identique à src/lib/notify-options.ts.
const VIBRATE = [300, 120, 300, 120, 600];
const IS_LOCAL = ["localhost", "127.0.0.1"].includes(self.location.hostname);

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Réseau d'abord, cache en secours : l'app s'ouvre même sans connexion. Rien n'est caché en local (dev).
self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (IS_LOCAL || req.method !== "GET" || new URL(req.url).origin !== self.location.origin) return;
  // L'espace du super admin et toutes les routes /api ne sont JAMAIS gardés sur l'appareil (téléphone partagé, session courte).
  const path = new URL(req.url).pathname;
  if (path === "/super" || path.startsWith("/super/") || path.startsWith("/api/")) return;
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req).then((hit) => hit || caches.match("/"))),
  );
});

// --- Web Push (envoyé par le planificateur du serveur, voir docs/NOTIFICATIONS.md) ---
// Payload attendu : { "title": "⏰ Titre de la tâche", "body": "12h00 · Catégorie", "url": "/", "tag": "<taskId>@<date>" }
function appPath(raw, fallback) {
  return typeof raw === "string" && /^\/r\/[a-z0-9-]{2,40}\/icon\/[a-z0-9-]+$/.test(raw) ? raw : fallback;
}

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: "Rappel", body: event.data ? event.data.text() : "" };
  }
  event.waitUntil(
    self.registration.showNotification(data.title || "Rappel", {
      body: data.body || "",
      tag: data.tag,
      renotify: !!data.tag, // une répétition remplace la précédente mais sonne et vibre quand même
      vibrate: VIBRATE, // Android / Chrome : vibre. (iPhone : le motif est ignoré, c'est le réglage iOS de l'app qui décide.)
      silent: false,
      requireInteraction: true, // reste affichée jusqu'à ce qu'on la touche (là où c'est géré)
      timestamp: Date.now(),
      // Icône du resto concerné (adresse de l'app uniquement : jamais un autre site).
      icon: appPath(data.icon, "/icons/neutral/icon-192.png"),
      badge: appPath(data.badge, "/icons/neutral/favicon-32.png"),
      data: { url: data.url || "/" },
    }),
  );
});

// Toucher une notification ouvre la tâche : app fermée (nouvelle fenêtre), en arrière-plan ou déjà ouverte (on réutilise
// la fenêtre, sans rechargement). Le lien est du type /taches/<id>?j=<journée>. Si la page connectée ne répond pas
// (ancienne version de l'app), on la fait naviguer directement.
const OPEN_ACK_MS = 800;

function safePath(raw) {
  try {
    const u = new URL(raw || "/", self.location.origin);
    return u.origin === self.location.origin ? u.pathname + u.search + u.hash : "/";
  } catch {
    return "/";
  }
}

async function openOrFocus(path) {
  const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  const win = wins.find((w) => w.visibilityState === "visible") || wins[0];
  if (!win) return self.clients.openWindow(path);
  try {
    await win.focus();
  } catch {
    /* iOS peut refuser le focus : on continue */
  }
  const ack = await new Promise((resolve) => {
    const ch = new MessageChannel();
    const timer = setTimeout(() => resolve(false), OPEN_ACK_MS);
    ch.port1.onmessage = () => (clearTimeout(timer), resolve(true));
    try {
      win.postMessage({ type: "hb-open", url: path }, [ch.port2]);
    } catch {
      clearTimeout(timer);
      resolve(false);
    }
  });
  if (!ack && typeof win.navigate === "function") {
    try {
      await win.navigate(path);
      return;
    } catch {
      /* fenêtre non pilotable : on en ouvre une nouvelle */
    }
  }
  if (!ack) return self.clients.openWindow(path);
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const path = safePath(event.notification.data && event.notification.data.url);
  event.waitUntil(openOrFocus(path));
});
