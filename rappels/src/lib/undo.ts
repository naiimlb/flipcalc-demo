"use client";

import { useSyncExternalStore } from "react";

// Bandeau « Annuler » : à la place des fenêtres de confirmation. Un seul à la fois ; le nouveau remplace le précédent (qui devient définitif).
export type UndoData = { id: number; texte: string; onUndo: () => void; leaving?: boolean };
export const UNDO_MS = 6000;
const LEAVE_MS = 160;

let current: UndoData | null = null;
let seq = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
let leaveTimer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function showUndo(texte: string, onUndo: () => void, ms = UNDO_MS) {
  clearTimeout(leaveTimer);
  current = { id: ++seq, texte, onUndo };
  clearTimeout(timer);
  timer = setTimeout(hideUndo, ms);
  emit();
}
export function hideUndo() {
  clearTimeout(timer);
  if (!current || current.leaving) return;
  current = { ...current, leaving: true };
  emit();
  leaveTimer = setTimeout(() => { current = null; emit(); }, LEAVE_MS);
}
/** « Annuler » touché : on défait le geste puis le bandeau se ferme. */
export function runUndo() {
  const u = current;
  if (!u || u.leaving) return;
  u.onUndo();
  hideUndo();
}
export function useUndo(): UndoData | null {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => { listeners.delete(cb); }; }, () => current, () => null);
}
export const __undoNow = () => current;
