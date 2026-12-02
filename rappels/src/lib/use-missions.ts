"use client";

import { useCallback, useEffect, useState } from "react";
import { fetchMissions } from "./mission-data";
import type { Mission } from "./missions";

type MissionsState = { missions: Mission[] | null; failed: boolean; reload: () => void };

// Dernière liste connue : un retour sur l'écran n'affiche pas de squelette, et un réseau coupé garde la dernière liste.
let last: Mission[] | null = null;

/** Les missions que je peux lire (le responsable : toutes ; un caissier : celles de son équipe). Rechargées à chaque retour dans l'app. */
export function useMissions(): MissionsState {
  const [missions, setMissions] = useState<Mission[] | null>(last);
  const [failed, setFailed] = useState(false);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((n) => n + 1), []);

  useEffect(() => {
    let alive = true;
    fetchMissions().then(
      (list) => {
        last = list;
        if (alive) {
          setMissions(list);
          setFailed(false);
        }
      },
      () => alive && setFailed(true),
    );
    return () => {
      alive = false;
    };
  }, [tick]);

  useEffect(() => {
    const onShow = () => document.visibilityState === "visible" && setTick((n) => n + 1);
    document.addEventListener("visibilitychange", onShow);
    return () => document.removeEventListener("visibilitychange", onShow);
  }, []);

  return { missions, failed, reload };
}

/** Pour les tests et la déconnexion : oublie la liste gardée en mémoire. */
export function forgetMissions() {
  last = null;
}
