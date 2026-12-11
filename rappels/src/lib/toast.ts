"use client";

import { useSyncExternalStore } from "react";

export type ToastData = { id: number; title: string; body: string; leaving?: boolean };

/** Durée d'affichage : assez pour lire deux lignes, pas assez pour gêner. */
export const TOAST_MS = 4_500;
/** Durée de la sortie douce (doit rester ≥ --dur-fast dans globals.css). */
const LEAVE_MS = 180;

/** L'interface n'a pas d'emoji : les messages gardent leur texte d'origine (testé, partagé avec les notifications), l'affichage les retire. */
export const stripEmoji = (t: string): string => t.replace(/[\p{Extended_Pictographic}\uFE0F\u200D]+\s*/gu, "").trim();

let current: ToastData | null = null;
let seq = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
let leaveTimer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function showToast(title: string, body: string) {
  clearTimeout(leaveTimer);
  current = { id: ++seq, title, body };
  clearTimeout(timer);
  timer = setTimeout(hideToast, TOAST_MS); // disparaît toute seule
  emit();
}

/** Message affiché en ce moment (pour les tests) : null dès qu'il commence à disparaître. */
export const peekToast = (): ToastData | null => (current && !current.leaving ? current : null);

export function hideToast() {
  clearTimeout(timer);
  if (!current || current.leaving) return;
  current = { ...current, leaving: true }; // sortie en fondu, puis retrait
  emit();
  clearTimeout(leaveTimer);
  leaveTimer = setTimeout(() => {
    current = null;
    emit();
  }, LEAVE_MS);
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
