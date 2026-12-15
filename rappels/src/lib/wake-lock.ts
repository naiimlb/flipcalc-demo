"use client";

import { useEffect, useState } from "react";

type Sentinel = { release: () => Promise<void>; addEventListener: (e: "release", f: () => void) => void };
type WL = { request: (t: "screen") => Promise<Sentinel> };

/** Garde l'écran allumé tant que `actif` (là où le téléphone sait le faire), redemandé au retour sur l'application. "nope" = impossible sur ce téléphone. */
export function useWakeLock(actif: boolean): "on" | "off" | "nope" {
  const [state, setState] = useState<"on" | "off" | "nope">(() => (typeof navigator !== "undefined" && "wakeLock" in navigator ? "off" : "nope"));
  useEffect(() => {
    const wl = (navigator as Navigator & { wakeLock?: WL }).wakeLock;
    if (!actif || !wl) return;
    let sentinel: Sentinel | null = null;
    let dead = false;
    const ask = () => {
      void wl.request("screen").then(
        (s) => { if (dead) { void s.release(); return; } sentinel = s; s.addEventListener("release", () => setState("off")); setState("on"); },
        () => setState("off"),
      );
    };
    ask();
    const vis = () => { if (document.visibilityState === "visible" && !dead) ask(); };
    document.addEventListener("visibilitychange", vis);
    return () => { dead = true; document.removeEventListener("visibilitychange", vis); void sentinel?.release(); };
  }, [actif]);
  return state;
}
