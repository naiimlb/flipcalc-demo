"use client";

import { getSupabase } from "./supabase";

// Espace du super admin : tout passe par des fonctions SQL qui vérifient la session enregistrée (supabase/schema.sql, « SUPER ADMIN »).

export type SuperMoi = {
  expireLe: string;
  essaisRates: number;
  codeCourt: boolean;
  codeChangeLe: string | null;
  essaisMax: number;
  blocageMin: number;
  globalMax: number;
  globalFenetreMin: number;
  sessionHeures: number;
};
export type JournalLine = { id: number; at: string; action: string; restaurantId: string | null; details: Record<string, unknown> };

function fail(e: { message?: string; code?: string }): never {
  const m = e.message ?? "";
  if (e.code === "42501") throw new Error("Session terminée. Reconnecte-toi.");
  if (e.code === "22023") throw new Error(m.charAt(0).toUpperCase() + m.slice(1).replace(/\.?$/, "."));
  if (!e.code && /failed to fetch|load failed|network/i.test(m)) throw new Error("Pas de réseau : réessaie dans un instant.");
  throw new Error("Impossible pour le moment. Réessaie.");
}
async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await getSupabase().rpc(fn, args);
  if (error) fail(error);
  return data as T;
}

export async function fetchMoi(): Promise<SuperMoi> {
  const r = await rpc<{ expire_le: string; essais_rates: number; code_court: boolean; code_change_le: string | null; essais_max: number; blocage_min: number; global_max: number; global_fenetre_min: number; session_heures: number }>("super_moi");
  return { expireLe: r.expire_le, essaisRates: r.essais_rates, codeCourt: r.code_court, codeChangeLe: r.code_change_le, essaisMax: r.essais_max, blocageMin: r.blocage_min, globalMax: r.global_max, globalFenetreMin: r.global_fenetre_min, sessionHeures: r.session_heures };
}
export async function fetchJournal(limit = 20): Promise<JournalLine[]> {
  type R = { id: number; at: string; action: string; restaurant_id: string | null; details: Record<string, unknown> };
  return ((await rpc<R[]>("super_journal_lire", { p_limite: limit })) ?? []).map((r) => ({ id: r.id, at: r.at, action: r.action, restaurantId: r.restaurant_id, details: r.details ?? {} }));
}
export const changeCode = (ancien: string, nouveau: string) => rpc<void>("super_code_changer", { p_ancien: ancien, p_nouveau: nouveau });

/** Entrée par code (route serveur). Renvoie un message court à afficher en cas de refus. */
export async function enterWithCode(code: string): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    const res = await fetch("/api/super/entree", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }), cache: "no-store" });
    const data = (await res.json().catch(() => null)) as { ok?: boolean; message?: string } | null;
    if (res.ok && data?.ok) return { ok: true };
    return { ok: false, message: data?.message ?? "Impossible pour le moment. Réessaie." };
  } catch {
    return { ok: false, message: "Pas de réseau : réessaie dans un instant." };
  }
}
export async function leave(): Promise<void> {
  await fetch("/api/super/sortie", { method: "POST", cache: "no-store" }).catch(() => undefined);
}

/** Texte français d'une ligne du journal. */
export function journalText(l: JournalLine): string {
  const d = l.details;
  switch (l.action) {
    case "entree_reussie": return "Entrée réussie";
    case "entree_ratee": return `Code incorrect (essai ${String(d.essai ?? "?")})`;
    case "entree_bloquee": return `Appareil bloqué ${String(d.minutes ?? "")} min`;
    case "entree_fermee_pour_tous": return `Entrée fermée pour tous (${String(d.minutes ?? "")} min)`;
    case "session_ouverte": return "Session ouverte";
    case "session_fermee": return "Session fermée";
    case "code_change": return "Code d'accès changé";
    case "code_initialise": return "Code d'accès posé";
    case "compte_cree": return "Compte créé";
    default: return l.action.replace(/_/g, " ");
  }
}

/** Rechargement complet de la page : la session toute neuve (ou disparue) est relue proprement, sans rien garder en mémoire. */
export function reloadTo(path: string): void {
  window.location.assign(path);
}
