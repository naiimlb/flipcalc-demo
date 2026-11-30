"use client";

import { getSupabase } from "./supabase";
import { isNetworkFailure, journalLine, type TechError } from "./sync-errors";

// Dernières erreurs d'enregistrement : gardées sur CET appareil (même hors ligne) et, quand c'est possible, écrites dans le
// journal d'anomalies de la base (visible dans Mode test). Jamais de mot de passe ni de jeton : seulement code, message, tâche.
const LAST = "hb-last-error";
const LIST = "hb-errors";
const MAX = 20;

export const appVersion = (): string => process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? "inconnue";

function read<T>(key: string, fallback: T): T {
  try {
    return (JSON.parse(localStorage.getItem(key) ?? "null") as T | null) ?? fallback;
  } catch {
    return fallback;
  }
}

/** Dernière erreur technique connue sur cet appareil. */
export const lastTechError = (): TechError | null => read<TechError | null>(LAST, null);
export const recentTechErrors = (): TechError[] => read<TechError[]>(LIST, []);

/** Note l'erreur sur l'appareil, puis (sauf coupure réseau) dans le journal d'anomalies de la base. Ne lève jamais. */
export async function recordTechError(t: TechError): Promise<void> {
  try {
    localStorage.setItem(LAST, JSON.stringify(t));
    localStorage.setItem(LIST, JSON.stringify([t, ...recentTechErrors()].slice(0, MAX)));
  } catch {
    /* stockage plein ou indisponible : sans gravité */
  }
  if (isNetworkFailure(t)) return; // pas de réseau : on ne peut pas écrire dans la base
  try {
    await getSupabase().rpc("log_client_error", { p_kind: t.code ? `${t.table ?? "enreg"}_${t.code}` : (t.table ?? "enreg"), p_detail: journalLine(t) });
  } catch {
    /* le journal est un plus : jamais bloquant */
  }
}
