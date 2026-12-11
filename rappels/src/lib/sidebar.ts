"use client";

import { useSyncExternalStore } from "react";

// Barre latérale : « auto » (rail d'icônes sur tablette, ouverte sur PC), ou forcée ouverte / en rail par la personne. Réglage de cet appareil.
export type SidebarPref = "auto" | "open" | "rail";
const KEY = "hb-sidebar";
const listeners = new Set<() => void>();

function read(): SidebarPref {
  try {
    const v = localStorage.getItem(KEY);
    return v === "open" || v === "rail" ? v : "auto";
  } catch {
    return "auto";
  }
}

export function useSidebarPref(): SidebarPref {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    read,
    () => "auto",
  );
}

/** Ouvre ou replie la barre (selon ce qu'on voit en ce moment). */
export function toggleSidebar() {
  const open = read() === "open" || (read() === "auto" && window.matchMedia("(min-width: 1024px)").matches);
  try {
    localStorage.setItem(KEY, open ? "rail" : "open");
  } catch {
    /* sans gravité */
  }
  listeners.forEach((l) => l());
}
