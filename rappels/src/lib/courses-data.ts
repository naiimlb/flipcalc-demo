"use client";

import { useEffect, useState } from "react";
import { triMagasins, type Recent, type Article, type SortiePrive, type Decision, type JournalLigne, type Ligne, type Magasin, type Motif, type RapportAchete, type RapportManquant, type Sortie, type Source, type Statut } from "./courses";
import { chargerCache, cleCache, type CAction, type KV } from "./courses-offline";
import { useAppState } from "./store";
import { getSupabase } from "./supabase";

// Module Courses : tout passe par les règles de la base (supabase/schema.sql, « MODULE COURSES ») — chaque resto ne voit que ses courses,
// le responsable gère, un employé n'agit que si son responsable lui a donné l'accès.

export type CoursesInfo = { actif: boolean; responsable: boolean; /** Pas de réseau et rien de connu sur ce téléphone : on ne peut pas dire si Courses est ouvert. */ hors?: boolean };

function fail(e: { message?: string; code?: string }): never {
  const m = e.message ?? "";
  if (e.code === "42501") throw new Error(/sortie introuvable/.test(m) ? "Seul celui qui a fait ces courses (ou le responsable) peut ajouter le ticket." : /stock indisponible/.test(m) ? "Le module Stock n'est pas activé." : /fournisseur/.test(m) ? "Ce fournisseur n'est pas dans ton resto." : /magasin introuvable/.test(m) ? "Ce magasin n'existe plus." : /produit introuvable|décision/.test(m) ? "Ce produit n'est plus dans la liste." : "Courses n'est pas ouvert à ton compte.");
  if (e.code === "23505") throw new Error("Ce magasin existe déjà.");
  if (e.code === "22023") throw new Error(/déjà traité/.test(m) ? "Déjà traité." : /chemin invalide/.test(m) ? "Photo refusée. Réessaie." : /rayon en double/.test(m) ? "Deux rayons ont le même nom." : /rayon trop long/.test(m) ? "Un rayon fait 30 caractères au plus." : /entre 1 et 20 rayons/.test(m) ? "Entre 1 et 20 rayons." : /rien à terminer/.test(m) ? "Rien à terminer : la liste est vide." : /20 magasins/.test(m) ? "20 magasins au plus." : /500 produits/.test(m) ? "500 produits au plus dans les listes." : /quantité/.test(m) ? "Quantité invalide." : /nom entre 1 et 80/.test(m) ? "Le nom doit faire entre 1 et 80 caractères." : /nom/.test(m) ? "Le nom doit faire entre 1 et 40 caractères." : /trop long|1000 articles/.test(m) ? "Texte trop long." : "Pas sur ton propre compte.");
  if (!e.code && /failed to fetch|load failed|network/i.test(e.message ?? "")) throw new Error("Pas de réseau : réessaie dans un instant.");
  throw new Error("Impossible pour le moment. Réessaie.");
}
async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await getSupabase().rpc(fn, args);
  if (error) fail(error);
  return data as T;
}

/** Vrai si l'échec vient du réseau (et pas d'un refus de la base) : on garde alors ce que le téléphone sait déjà. */
export const estReseau = (e: unknown) => e instanceof Error && /réseau/i.test(e.message);

/** Puis-je utiliser Courses dans mon resto, et en suis-je le responsable ? */
export async function fetchCoursesInfo(): Promise<CoursesInfo> {
  const r = await rpc<{ actif?: boolean; responsable?: boolean }>("courses_info");
  return { actif: r?.actif === true, responsable: r?.responsable === true };
}

/**
 * Puis-je utiliser Courses ? (null = on regarde encore). La dernière réponse connue est gardée sur le téléphone :
 * sans réseau, un employé qui a l'accès ne voit jamais « Courses n'est pas ouvert à ton compte » à tort.
 */
export function useCoursesInfo(restoId: string | null | undefined): CoursesInfo | null {
  const userId = useAppState()?.profile.id ?? null;
  const [got, setGot] = useState<{ id: string; info: CoursesInfo } | null>(null);
  useEffect(() => {
    if (!restoId || !userId) return;
    let alive = true;
    const key = cleCache(userId, restoId);
    let store: KV | null = null;
    try { store = typeof localStorage === "undefined" ? null : localStorage; } catch { store = null; }
    const cached = store ? chargerCache(store, key)?.info ?? null : null;
    if (cached) void Promise.resolve().then(() => alive && setGot((g) => g ?? { id: restoId, info: cached }));
    fetchCoursesInfo().then(
      (info) => alive && setGot({ id: restoId, info }),
      (e: unknown) => { if (alive && !cached) setGot({ id: restoId, info: estReseau(e) ? { actif: false, responsable: false, hors: true } : { actif: false, responsable: false } }); },
    );
    return () => { alive = false; };
  }, [restoId, userId]);
  return got && got.id === restoId ? got.info : null;
}

// ---------------------------------------------------------------------------------------------- magasins ---
type MRow = { id: string; nom: string; ordre: number; rayons: string[] | null; fournisseur_id: string | null; archive: boolean };
const toMagasin = (r: MRow): Magasin => ({ id: r.id, nom: r.nom, ordre: r.ordre, rayons: r.rayons ?? [], fournisseurId: r.fournisseur_id, archive: r.archive });

/** Les magasins de mon resto (actifs et archivés), dans l'ordre d'affichage. */
export async function listMagasins(): Promise<Magasin[]> {
  const { data, error } = await getSupabase().from("courses_magasins").select("id,nom,ordre,rayons,fournisseur_id,archive").order("ordre").order("nom");
  if (error) fail(error);
  return triMagasins(((data ?? []) as MRow[]).map(toMagasin));
}
export const creerMagasin = (nom: string, fournisseurId: string | null) => rpc<string>("courses_magasin_creer", { p_nom: nom, p_fournisseur: fournisseurId });
export const modifierMagasin = (id: string, nom: string, fournisseurId: string | null, archive: boolean) =>
  rpc<void>("courses_magasin_modifier", { p_id: id, p_nom: nom, p_fournisseur: fournisseurId, p_archive: archive });
export const ordonnerMagasins = (ids: string[]) => rpc<void>("courses_magasin_ordonner", { p_ids: ids });

/** Allumer ou éteindre le module pour un resto (administration). */
export const saveCoursesOption = (restoId: string, actif: boolean) => rpc<void>("resto_set_courses", { p_resto: restoId, p_actif: actif });
/** Donner ou retirer l'accès Courses à un employé (responsable seulement). */
export const setCoursesAcces = (userId: string, on: boolean) => rpc<void>("courses_acces_definir", { p_user: userId, p_on: on });

// ------------------------------------------------------------------------------------------------ listes ---
type LRow = {
  id: string; magasin_id: string; nom: string; qte: number | string; unite: string; rayon: string; note: string | null; statut: Statut;
  qte_achetee: number | string | null; prix_constate: number | string | null; remplace_par: string | null; reporte: boolean; motif: Motif | null; source: Source; created_at: string; photo_path: string | null;
};
const num = (v: number | string | null) => (v === null ? null : Number(v));
export const toLigne = (r: LRow): Ligne => ({
  id: r.id, magasinId: r.magasin_id, nom: r.nom, qte: Number(r.qte), unite: r.unite, rayon: r.rayon, note: r.note, statut: r.statut,
  qteAchetee: num(r.qte_achetee), prixConstate: num(r.prix_constate), remplacePar: r.remplace_par, reporte: r.reporte, motif: r.motif, source: r.source, createdAt: r.created_at, photoPath: r.photo_path ?? null,
});
const LIGNE_COLS = "id,magasin_id,nom,qte,unite,rayon,note,statut,qte_achetee,prix_constate,remplace_par,reporte,motif,source,created_at,photo_path";

/** Tous les produits encore dans les listes de mon resto (liste active). */
export async function listLignes(magasinId?: string): Promise<Ligne[]> {
  let q = getSupabase().from("courses_lignes").select(LIGNE_COLS).is("cloture_le", null).order("created_at").limit(600);
  if (magasinId) q = q.eq("magasin_id", magasinId);
  const { data, error } = await q;
  if (error) fail(error);
  return ((data ?? []) as LRow[]).map(toLigne);
}

type RRow = { nom: string; unite: string; rayon: string; magasin_id: string | null };
/** Produits des listes déjà terminées, du plus récent au plus ancien (pastilles « récents »). */
export async function listRecents(limit = 150): Promise<Recent[]> {
  const { data, error } = await getSupabase().from("courses_lignes").select("nom,unite,rayon,magasin_id").not("cloture_le", "is", null).order("created_at", { ascending: false }).limit(limit);
  if (error) fail(error);
  return ((data ?? []) as RRow[]).map((r) => ({ nom: r.nom, unite: r.unite, rayon: r.rayon, magasinId: r.magasin_id }));
}

type ARow = { id: string; nom: string; unite: string; magasin_id: string | null; rayon: string; favori: boolean };
/** Le catalogue de mon resto (suggestions et favoris). */
export async function listArticles(): Promise<Article[]> {
  const { data, error } = await getSupabase().from("courses_articles").select("id,nom,unite,magasin_id,rayon,favori").order("nom").limit(1000);
  if (error) fail(error);
  return ((data ?? []) as ARow[]).map((r) => ({ id: r.id, nom: r.nom, unite: r.unite, magasinId: r.magasin_id, rayon: r.rayon, favori: r.favori }));
}

export type NouvelleLigne = { magasinId: string; nom: string; qte: number; unite: string; rayon: string; note?: string | null; source?: Source };
export const ajouterLigne = (l: NouvelleLigne) =>
  rpc<string>("courses_ligne_ajouter", { p_magasin: l.magasinId, p_nom: l.nom, p_qte: l.qte, p_unite: l.unite, p_rayon: l.rayon, p_note: l.note ?? null, p_source: l.source ?? "manuelle" });
export const modifierLigne = (id: string, l: { nom: string; qte: number; unite: string; rayon: string; note: string | null }) =>
  rpc<void>("courses_ligne_modifier", { p_id: id, p_nom: l.nom, p_qte: l.qte, p_unite: l.unite, p_rayon: l.rayon, p_note: l.note });
export const deplacerLigne = (id: string, magasinId: string) => rpc<void>("courses_ligne_deplacer", { p_id: id, p_magasin: magasinId });
export const supprimerLigne = (id: string) => rpc<void>("courses_ligne_supprimer", { p_id: id });
export const definirFavori = (nom: string, favori: boolean, magasinId: string | null = null, unite: string | null = null, rayon: string | null = null) =>
  rpc<void>("courses_favori", { p_nom: nom, p_favori: favori, p_magasin: magasinId, p_unite: unite, p_rayon: rayon });

export type Proposition = { id: string; nom: string; unite: string; qte: number };
export const listPropositions = (magasinId: string) => rpc<Proposition[]>("courses_propositions", { p_magasin: magasinId }).then((r) => r ?? []);
export const ajouterPropositions = (magasinId: string, ids: string[]) => rpc<number>("courses_propositions_ajouter", { p_magasin: magasinId, p_ids: ids });

/** Envoie un lot d'actions du mode magasin ; renvoie les identifiants traités (à retirer de la file du téléphone). */
export async function appliquerActions(actions: CAction[]): Promise<string[]> {
  const r = await rpc<{ ids?: string[] }>("courses_appliquer", { p_actions: actions });
  return r?.ids ?? [];
}

// ------------------------------------------------------------------------------------------- compte rendu ---
type SRow = {
  id: string; magasin_id: string | null; magasin_nom: string; par: string | null; par_prenom: string | null; terminee_le: string;
  rapport: { achetes?: RapportAchete[]; manquants?: RapportManquant[] } | null; decisions: Record<string, Decision> | null; a_traiter: number;
};
const toSortie = (r: SRow): Sortie => ({
  id: r.id, magasinId: r.magasin_id, magasinNom: r.magasin_nom, parId: r.par, parPrenom: r.par_prenom, termineeLe: r.terminee_le,
  achetes: r.rapport?.achetes ?? [], manquants: r.rapport?.manquants ?? [], decisions: r.decisions ?? {}, aTraiter: r.a_traiter,
});
const SORTIE_COLS = "id,magasin_id,magasin_nom,par,par_prenom,terminee_le,rapport,decisions,a_traiter";

/** Les derniers comptes rendus de mon resto (30 par défaut), le plus récent d'abord. */
export async function listSorties(limit = 30): Promise<Sortie[]> {
  const { data, error } = await getSupabase().from("courses_sorties").select(SORTIE_COLS).order("terminee_le", { ascending: false }).limit(limit);
  if (error) fail(error);
  return ((data ?? []) as unknown as SRow[]).map(toSortie);
}
export async function getSortie(id: string): Promise<Sortie | null> {
  const { data, error } = await getSupabase().from("courses_sorties").select(SORTIE_COLS).eq("id", id).maybeSingle();
  if (error) fail(error);
  return data ? toSortie(data as unknown as SRow) : null;
}
/** Terminer les courses d'un magasin ; `cle` est choisie une fois par le téléphone (un renvoi ne crée pas de doublon). */
export const terminerCourses = (magasinId: string, cle: string) => rpc<string>("courses_terminer", { p_magasin: magasinId, p_cle: cle, p_debut: null });
/** Décision du responsable sur un produit manquant. */
export const decider = (ligneId: string, decision: "racheter" | "reporter" | "supprimer", magasinId: string | null = null) =>
  rpc<void>("courses_decider", { p_ligne: ligneId, p_decision: decision, p_magasin: magasinId });

/** Rayons d'un magasin, dans l'ordre du parcours (responsable). */
export const definirRayons = (id: string, rayons: string[]) => rpc<void>("courses_magasin_rayons", { p_id: id, p_rayons: rayons });
/** Le journal des courses (responsable), le plus récent d'abord. */
export const listJournal = (limit = 100) => rpc<JournalLigne[]>("courses_journal_lire", { p_limit: limit }).then((r) => r ?? []);

// ------------------------------------------------------------------------------- photos, prix, stock (phase 2) ---
/** Photo d'un produit (null = la retirer). Le fichier est déjà envoyé dans le dossier du resto. */
export const definirPhoto = (ligneId: string, path: string | null) => rpc<void>("courses_ligne_photo", { p_id: ligneId, p_path: path });
/** Ticket de caisse d'une sortie (null = le retirer). */
export const definirTicket = (sortieId: string, path: string | null) => rpc<void>("courses_sortie_ticket", { p_sortie: sortieId, p_path: path });

type PRow = { sortie_id: string; total: number | string | null; ticket_path: string | null; stock_decision: "applique" | "ignore" | null };
const toPrive = (r: PRow): SortiePrive => ({ sortieId: r.sortie_id, total: num(r.total), ticketPath: r.ticket_path, stockDecision: r.stock_decision });
/** Total payé, ticket et décision stock de chaque sortie : le responsable seulement (la base renvoie vide aux autres). */
export async function listPrives(limit = 300): Promise<Record<string, SortiePrive>> {
  const { data, error } = await getSupabase().from("courses_sorties_prive").select("sortie_id,total,ticket_path,stock_decision").limit(limit);
  if (error) fail(error);
  return Object.fromEntries(((data ?? []) as PRow[]).map((r) => [r.sortie_id, toPrive(r)]));
}

export type StockItem = { produit: string; nom: string; produit_nom: string; ajout: number; unite: string; stock_unite: string; stock: number; meme_unite: boolean };
export type StockProposition = { stock: boolean; decision: "applique" | "ignore" | null; items: StockItem[] };
export const stockPropositions = (sortieId: string) =>
  rpc<StockProposition>("courses_stock_propositions", { p_sortie: sortieId }).then((r) => ({ stock: r?.stock === true, decision: r?.decision ?? null, items: (r?.items ?? []).map((i) => ({ ...i, ajout: Number(i.ajout), stock: Number(i.stock) })) }));
export const stockAppliquer = (sortieId: string, appliquer: boolean) => rpc<number>("courses_stock_appliquer", { p_sortie: sortieId, p_appliquer: appliquer });
