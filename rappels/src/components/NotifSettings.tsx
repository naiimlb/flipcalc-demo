"use client";

import { useState, useSyncExternalStore } from "react";
import { Bell, BellOff, Check, Smartphone } from "lucide-react";
import { Alert, Badge, Button } from "@/components/ui";
import { useBrand } from "@/lib/brand-store";
import { permission, requestPermission } from "@/lib/notify";
import { disablePush, enablePush, pushConfigured, usePushOn } from "@/lib/push";
import { useAppState } from "@/lib/store";

function subscribe(cb: () => void) {
  window.addEventListener("hb-permission", cb);
  document.addEventListener("visibilitychange", cb);
  return () => {
    window.removeEventListener("hb-permission", cb);
    document.removeEventListener("visibilitychange", cb);
  };
}

/** "permission|installée|iOS" : chaîne stable pour useSyncExternalStore. */
function snapshot() {
  const standalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  return `${permission()}|${standalone}|${ios}`;
}

export function NotifSettings() {
  const snap = useSyncExternalStore(subscribe, snapshot, () => "");
  const app = useAppState();
  const brand = useBrand();
  const uid = app?.profile.id;
  const pushOn = usePushOn(uid);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!snap) return null;
  const [perm, standalone, ios] = snap.split("|");
  const needsInstall = ios === "true" && standalone !== "true";

  async function activate() {
    if (!uid) return;
    setBusy(true);
    setError("");
    if (pushConfigured) {
      const r = await enablePush(uid);
      if (!r.ok) setError(r.message);
    } else {
      await requestPermission(); // notifications locales seulement (pas de serveur configuré)
    }
    setBusy(false);
  }

  return (
    <div className="space-y-3">
      {needsInstall && (
        <div role="status" className="flex items-start gap-3 rounded-control border border-warn/30 bg-warn/10 px-3 py-2.5 text-small text-fg">
          <Smartphone size={18} strokeWidth={1.5} className="mt-0.5 shrink-0 text-warn" aria-hidden />
          <p>Sur iPhone, ajoute d&apos;abord l&apos;app à l&apos;écran d&apos;accueil : <b>Partager</b> puis <b>Sur l&apos;écran d&apos;accueil</b>, et ouvre-la depuis l&apos;icône. Sinon iOS n&apos;autorise pas les notifications.</p>
        </div>
      )}

      {perm === "denied" ? (
        <Alert tone="danger">Notifications refusées. Réactive-les dans Réglages iPhone → Notifications → {brand.nom}.</Alert>
      ) : perm === "unsupported" ? (
        <Alert tone="info">Ce navigateur ne gère pas les notifications{ios === "true" ? " (iOS 16.4 minimum, app ajoutée à l'écran d'accueil)" : ""}.</Alert>
      ) : perm === "granted" && (pushOn || !pushConfigured) ? (
        <>
          <p className="flex items-center gap-2 text-body font-medium text-fg">
            <Badge tone="ok"><Check size={12} strokeWidth={1.5} aria-hidden /> Activées</Badge>
            Notifications activées{pushOn ? " (même app fermée)" : ""}
          </p>
          {pushOn && uid && (
            <Button variant="secondary" icon={BellOff} onClick={() => void disablePush(uid)}>Désactiver sur ce téléphone</Button>
          )}
        </>
      ) : (
        <>
          <Button variant="primary" full icon={Bell} onClick={() => void activate()} disabled={busy || !uid}>
            {busy ? "Activation…" : "Activer les notifications"}
          </Button>
          {pushConfigured && <p className="text-small text-subtle">Tu les recevras même quand l&apos;app est fermée.</p>}
        </>
      )}
      {error && <Alert tone="danger">{error}</Alert>}
    </div>
  );
}
