"use client";

import { useSyncExternalStore } from "react";

export type ToastData = { id: number; title: string; body: string };

/** Durée d'affichage : assez pour lire deux lignes, pas assez pour gêner. */
export const TOAST_MS = 4_500;

let current: ToastData | null = null;
let seq = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

export function showToast(title: string, body: string) {
  current = { id: ++seq, title, body };
  clearTimeout(timer);
  timer = setTimeout(hideToast, TOAST_MS); // disparaît toute seule
  listeners.forEach((l) => l());
}

/** Message affiché en ce moment (pour les tests). */
export const peekToast = (): ToastData | null => current;

export function hideToast() {
  current = null;
  listeners.forEach((l) => l());
}

export function useToast(): ToastData | null {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => void listeners.delete(cb);
    },
    () => current,
    () => null,
  );
}
