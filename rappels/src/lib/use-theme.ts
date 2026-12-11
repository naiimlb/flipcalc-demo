"use client";

import { useSyncExternalStore } from "react";
import { DEFAULT_THEME_PREF, parsePref, resolveTheme, THEME_BG, THEME_KEY, type Theme, type ThemePref } from "./theme";

// Partie « navigateur » du thème (lecture/écriture du réglage, abonnement). Les constantes et le script anti-flash sont dans theme.ts.

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function readPref(): ThemePref {
  try {
    return parsePref(localStorage.getItem(THEME_KEY));
  } catch {
    return DEFAULT_THEME_PREF;
  }
}

function apply(pref: ThemePref) {
  const dark = typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches;
  const t = resolveTheme(pref, dark);
  const el = document.documentElement;
  el.setAttribute("data-theme", t);
  el.style.colorScheme = t;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", THEME_BG[t]);
}

/** Change le thème de cet appareil. */
export function setThemePref(pref: ThemePref) {
  try {
    localStorage.setItem(THEME_KEY, pref);
  } catch {
    /* sans gravité : le thème change quand même pour cette visite */
  }
  apply(pref);
  emit();
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  const onSystem = () => {
    if (readPref() === "system") apply("system");
    cb();
  };
  mq.addEventListener("change", onSystem);
  return () => {
    listeners.delete(cb);
    mq.removeEventListener("change", onSystem);
  };
}

/** Réglage choisi (sombre / clair / système) et thème réellement affiché. */
export function useTheme(): { pref: ThemePref; theme: Theme; setPref: (p: ThemePref) => void } {
  const pref = useSyncExternalStore(subscribe, readPref, () => DEFAULT_THEME_PREF);
  const theme = useSyncExternalStore(
    subscribe,
    () => (document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light") as Theme,
    () => resolveTheme(DEFAULT_THEME_PREF, false),
  );
  return { pref, theme, setPref: setThemePref };
}
