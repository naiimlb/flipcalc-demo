"use client";

import { useSyncExternalStore } from "react";

// Une case cochée dont l'enregistrement a vraiment échoué revient en arrière : on le signale 600 ms (voile rose léger).
const recent = new Set<string>();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
export const REVERT_MS = 600;

export function markReverted(keys: string[]) {
  if (keys.length === 0) return;
  for (const k of keys) recent.add(k);
  emit();
  setTimeout(() => {
    for (const k of keys) recent.delete(k);
    emit();
  }, REVERT_MS);
}

/** true pendant un instant après le retour en arrière de cette case (clé « tâche@journée »). */
export function useReverted(key: string): boolean {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => void listeners.delete(cb);
    },
    () => recent.has(key),
    () => false,
  );
}
