"use client";

import { parseBrand, type Brand } from "./brand";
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

// ----- restos -----
export type RestoStatut = "actif" | "suspendu" | "corbeille";
export type SuperResto = {
  id: string;
  slug: string;
  nom: string;
  sigle: string;
  brand: Brand;
  statut: RestoStatut;
  nbMembres: number;
  nbResponsables: number;
  createdAt: string;
  suspenduLe: string | null;
  supprimeLe: string | null;
  joursCorbeille: number | null;
};
export async function fetchRestos(): Promise<SuperResto[]> {
  type R = { id: string; slug: string; nom: string; sigle: string; couleurs: unknown; logo_url: string | null; statut: RestoStatut; nb_membres: number; nb_responsables: number; created_at: string; suspendu_le: string | null; supprime_le: string | null; jours_corbeille: number | null };
  return ((await rpc<R[]>("super_restos_list")) ?? []).map((r) => ({
    id: r.id, slug: r.slug, nom: r.nom, sigle: r.sigle, brand: parseBrand({ slug: r.slug, nom: r.nom, sigle: r.sigle, logo_url: r.logo_url, couleurs: r.couleurs }),
    statut: r.statut, nbMembres: Number(r.nb_membres), nbResponsables: Number(r.nb_responsables), createdAt: r.created_at,
    suspenduLe: r.suspendu_le, supprimeLe: r.supprime_le, joursCorbeille: r.jours_corbeille,
  }));
}
export const createRestoSuper = (v: { nom: string; slug: string; sigle: string; couleur: string | null }) =>
  rpc<{ id: string; slug: string; code: string; expires_at: string }>("super_resto_creer", { p_nom: v.nom, p_slug: v.slug, p_sigle: v.sigle, p_couleur: v.couleur });
export const suspendResto = (id: string, suspendre: boolean) => rpc<void>("super_resto_suspendre", { p_resto: id, p_suspendre: suspendre });
export const trashResto = (id: string) => rpc<void>("super_resto_supprimer", { p_resto: id });
export const restoreResto = (id: string) => rpc<void>("super_resto_restaurer", { p_resto: id });
export const purgeResto = (id: string, confirmation: string) => rpc<void>("super_resto_purger", { p_resto: id, p_confirmation: confirmation });

// ----- comptes et statistiques -----
export type CompteResto = { id: string; nom: string; role: "caissier" | "responsable"; actif: boolean; restoActif: boolean };
export type Compte = { id: string; prenom: string; email: string; createdAt: string; derniereConnexion: string | null; suspendu: boolean; restos: CompteResto[] };
export async function fetchComptes(): Promise<Compte[]> {
  type R = { id: string; prenom: string; email: string; created_at: string; derniere_connexion: string | null; suspendu: boolean; restos: { id: string; nom: string; role: "caissier" | "responsable"; actif: boolean; resto_actif: boolean }[] };
  return ((await rpc<R[]>("super_comptes_list")) ?? []).map((c) => ({
    id: c.id, prenom: c.prenom, email: c.email, createdAt: c.created_at, derniereConnexion: c.derniere_connexion, suspendu: c.suspendu,
    restos: (c.restos ?? []).map((r) => ({ id: r.id, nom: r.nom, role: r.role, actif: r.actif, restoActif: r.resto_actif })),
  }));
}
export const setCompteRole = (user: string, resto: string, role: "caissier" | "responsable") => rpc<void>("super_compte_role", { p_user: user, p_resto: resto, p_role: role });
export const setCompteMembre = (user: string, resto: string, actif: boolean) => rpc<void>("super_compte_membre", { p_user: user, p_resto: resto, p_actif: actif });
export const setCompteSuspendu = (user: string, suspendre: boolean) => rpc<void>("super_compte_suspendre", { p_user: user, p_suspendre: suspendre });
/** Envoie à la personne le mail de réinitialisation de Supabase (le mot de passe n'est jamais visible), puis le note au journal. */
export async function sendResetLink(c: Pick<Compte, "id" | "email">): Promise<void> {
  const { error } = await getSupabase().auth.resetPasswordForEmail(c.email, { redirectTo: `${window.location.origin}/reinitialiser` });
  if (error) throw new Error(/rate|too many|seconds/i.test(error.message) ? "Trop de mails envoyés : réessaie dans quelques minutes." : "Envoi impossible pour le moment.");
  await rpc<void>("super_compte_trace", { p_user: c.id, p_action: "compte_lien_envoye" });
}
export type SuperStats = { comptes: number; sansResto: number; suspendus: number; actifs7j: number; coches7j: number; coches30j: number };
export async function fetchStats(): Promise<SuperStats> {
  const r = await rpc<{ comptes: number; sans_resto: number; suspendus: number; actifs_7j: number; coches_7j: number; coches_30j: number }>("super_stats");
  return { comptes: Number(r.comptes), sansResto: Number(r.sans_resto), suspendus: Number(r.suspendus), actifs7j: Number(r.actifs_7j), coches7j: Number(r.coches_7j), coches30j: Number(r.coches_30j) };
}
export type RestoStats = { id: string; actifs7j: number; coches7j: number; coches30j: number; derniereActivite: string | null };
export async function fetchRestosStats(): Promise<Record<string, RestoStats>> {
  type R = { id: string; actifs_7j: number; coches_7j: number; coches_30j: number; derniere_activite: string | null };
  const out: Record<string, RestoStats> = {};
  for (const r of (await rpc<R[]>("super_restos_stats")) ?? []) out[r.id] = { id: r.id, actifs7j: Number(r.actifs_7j), coches7j: Number(r.coches_7j), coches30j: Number(r.coches_30j), derniereActivite: r.derniere_activite };
  return out;
}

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
    case "resto_cree": return `Resto créé : ${String(d.nom ?? "")}`;
    case "resto_suspendu": return `Resto suspendu : ${String(d.nom ?? "")}`;
    case "resto_reactive": return `Resto réactivé : ${String(d.nom ?? "")}`;
    case "resto_supprime": return `Resto à la corbeille : ${String(d.nom ?? "")}`;
    case "resto_restaure": return `Resto restauré : ${String(d.nom ?? "")}`;
    case "resto_purge": return `Resto supprimé pour de bon : ${String(d.nom ?? "")}`;
    case "compte_role": return `Rôle changé : ${String(d.prenom ?? "")} est ${d.role === "responsable" ? "responsable" : "employé"} chez ${String(d.resto ?? "")}`;
    case "compte_retire": return `${String(d.prenom ?? "")} retiré de ${String(d.resto ?? "")}`;
    case "compte_reintegre": return `${String(d.prenom ?? "")} réintégré chez ${String(d.resto ?? "")}`;
    case "compte_suspendu": return `Compte suspendu : ${String(d.prenom ?? "")}`;
    case "compte_reactive": return `Compte réactivé : ${String(d.prenom ?? "")}`;
    case "compte_lien_envoye": return `Lien de réinitialisation envoyé à ${String(d.prenom ?? "")}`;
    case "ecriture": return `Modification (${String(d.table ?? "?").replace(/_/g, " ")})`;
    default: return l.action.replace(/_/g, " ");
  }
}

/** Rechargement complet de la page : la session toute neuve (ou disparue) est relue proprement, sans rien garder en mémoire. */
export function reloadTo(path: string): void {
  window.location.assign(path);
}
