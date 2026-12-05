"use client";

import { useEffect, useState } from "react";
import { getSupabase } from "./supabase";
import { KITS, type Canal, type Fournisseur, type Produit } from "./stock";

// Module stock : tout passe par les règles de la base (supabase/schema.sql, « MODULE STOCK ») — chaque resto ne voit que son stock,
// le caissier compte, le responsable gère.

export type StockInfo = { actif: boolean; zones: string[] };
export type Commande = { id: string; fournisseurId: string | null; fournisseurNom: string; date: string; livraison: string | null; statut: "brouillon" | "envoyee" | "recue"; canal: Canal | null; message: string | null; nbLignes: number };
export type CommandeLigne = { id: string; nom: string; condLibelle: string | null; unite: string | null; qty: number };

function fail(e: { message?: string; code?: string }): never {
  const m = e.message ?? "";
  if (e.code === "42501") throw new Error("Le stock n'est pas ouvert à ton compte.");
  if (e.code === "22023" || e.code === "23514") throw new Error(/zone inconnue/.test(m) ? "Cette zone n'existe pas dans ton resto." : /autre resto/.test(m) ? "Ce fournisseur n'est pas dans ton resto." : "Valeur refusée. Vérifie les champs.");
  if (e.code === "23505") throw new Error("Ce nom existe déjà.");
  if (!e.code && /failed to fetch|load failed|network/i.test(m)) throw new Error("Pas de réseau : réessaie dans un instant.");
  throw new Error("Impossible pour le moment. Réessaie.");
}
async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await getSupabase().rpc(fn, args);
  if (error) fail(error);
  return data as T;
}

/** Le module est-il allumé pour mon resto, et quelles zones ? (null = on regarde encore) */
export function useStockInfo(restoId: string | null | undefined): StockInfo | null {
  const [got, setGot] = useState<{ id: string; info: StockInfo } | null>(null);
  useEffect(() => {
    if (!restoId) return;
    let alive = true;
    void rpc<{ actif?: boolean; zones?: string[] }>("stock_info").then(
      (r) => alive && setGot({ id: restoId, info: { actif: r?.actif === true, zones: Array.isArray(r?.zones) ? r.zones : [] } }),
      () => alive && setGot({ id: restoId, info: { actif: false, zones: [] } }),
    );
    return () => { alive = false; };
  }, [restoId]);
  return got && got.id === restoId ? got.info : null;
}

// ----------------------------------------------------------------------------------------------- lecture ---
type PRow = { id: string; nom: string; zone: string; unite: string; cond_taille: number | string; cond_libelle: string | null; fournisseur_id: string | null; cible: number | string; stock: number | string; ordre: number; archive: boolean; compte_le: string | null };
const toProduit = (r: PRow): Produit => ({ id: r.id, nom: r.nom, zone: r.zone, unite: r.unite, condTaille: Number(r.cond_taille), condLibelle: r.cond_libelle, fournisseurId: r.fournisseur_id, cible: Number(r.cible), stock: Number(r.stock), ordre: r.ordre, archive: r.archive, compteLe: r.compte_le });
type FRow = { id: string; nom: string; telephone: string | null; email: string | null; jours: string[]; archive: boolean };
const toFournisseur = (r: FRow): Fournisseur => ({ id: r.id, nom: r.nom, telephone: r.telephone, email: r.email, jours: r.jours ?? [], archive: r.archive });

export async function listProduits(): Promise<Produit[]> {
  const { data, error } = await getSupabase().from("stock_produits").select("id,nom,zone,unite,cond_taille,cond_libelle,fournisseur_id,cible,stock,ordre,archive,compte_le").eq("archive", false).order("ordre").order("nom");
  if (error) fail(error);
  return ((data ?? []) as PRow[]).map(toProduit);
}
export async function listFournisseurs(): Promise<Fournisseur[]> {
  const { data, error } = await getSupabase().from("stock_fournisseurs").select("id,nom,telephone,email,jours,archive").eq("archive", false).order("nom");
  if (error) fail(error);
  return ((data ?? []) as FRow[]).map(toFournisseur);
}
export async function listCommandes(): Promise<Commande[]> {
  const { data, error } = await getSupabase().from("stock_commandes").select("id,fournisseur_id,fournisseur_nom,date_commande,livraison,statut,canal,message,stock_commande_lignes(count)").order("date_commande", { ascending: false }).order("created_at", { ascending: false }).limit(60);
  if (error) fail(error);
  type R = { id: string; fournisseur_id: string | null; fournisseur_nom: string; date_commande: string; livraison: string | null; statut: Commande["statut"]; canal: Canal | null; message: string | null; stock_commande_lignes: { count: number }[] | null };
  return ((data ?? []) as R[]).map((r) => ({ id: r.id, fournisseurId: r.fournisseur_id, fournisseurNom: r.fournisseur_nom, date: r.date_commande, livraison: r.livraison, statut: r.statut, canal: r.canal, message: r.message, nbLignes: r.stock_commande_lignes?.[0]?.count ?? 0 }));
}
export async function listLignes(commandeId: string): Promise<CommandeLigne[]> {
  const { data, error } = await getSupabase().from("stock_commande_lignes").select("id,produit_nom,cond_libelle,unite,qty").eq("commande_id", commandeId).order("produit_nom");
  if (error) fail(error);
  return ((data ?? []) as { id: string; produit_nom: string; cond_libelle: string | null; unite: string | null; qty: number | string }[]).map((r) => ({ id: r.id, nom: r.produit_nom, condLibelle: r.cond_libelle, unite: r.unite, qty: Number(r.qty) }));
}

// ------------------------------------------------------------------------------------------- écriture ---
export type ProduitInput = { nom: string; zone: string; unite: string; condTaille: number; condLibelle: string | null; fournisseurId: string | null; cible: number; stock: number; ordre?: number };
const produitRow = (v: ProduitInput) => ({ nom: v.nom.trim(), zone: v.zone, unite: v.unite.trim() || "pièce", cond_taille: v.condTaille > 0 ? v.condTaille : 1, cond_libelle: v.condLibelle?.trim() || null, fournisseur_id: v.fournisseurId, cible: v.cible, stock: v.stock, ...(v.ordre === undefined ? {} : { ordre: v.ordre }) });
export async function saveProduit(id: string | null, v: ProduitInput): Promise<void> {
  const t = getSupabase().from("stock_produits");
  const { error } = id ? await t.update(produitRow(v)).eq("id", id) : await t.insert(produitRow(v));
  if (error) fail(error);
}
export async function deleteProduit(id: string): Promise<void> {
  const { error } = await getSupabase().from("stock_produits").delete().eq("id", id);
  if (error) fail(error);
}
/** Inventaire : fixe le stock d'un produit (tout membre du resto, caissier compris). */
export const compter = (id: string, stock: number) => rpc<void>("stock_compter", { p_produit: id, p_stock: stock });

export type FournisseurInput = { nom: string; telephone: string | null; email: string | null; jours: string[] };
export async function saveFournisseur(id: string | null, v: FournisseurInput): Promise<void> {
  const row = { nom: v.nom.trim(), telephone: v.telephone?.trim() || null, email: v.email?.trim() || null, jours: v.jours };
  const t = getSupabase().from("stock_fournisseurs");
  const { error } = id ? await t.update(row).eq("id", id) : await t.insert(row);
  if (error) fail(error);
}
export async function deleteFournisseur(id: string): Promise<void> {
  const { error } = await getSupabase().from("stock_fournisseurs").delete().eq("id", id);
  if (error) fail(error);
}

export const enregistrerCommande = (fournisseurId: string | null, livraison: string | null, canal: Canal, message: string, lignes: { produitId: string; qty: number }[]) =>
  rpc<string>("stock_commande_enregistrer", { p_fournisseur: fournisseurId, p_livraison: livraison, p_canal: canal, p_message: message, p_lignes: lignes.map((l) => ({ produit_id: l.produitId, qty: l.qty })) });
export const changerStatut = (id: string, statut: Commande["statut"], ajouterAuStock = false) => rpc<void>("stock_commande_statut", { p_id: id, p_statut: statut, p_ajouter: ajouterAuStock });

/** Kit de départ : des fournisseurs SANS coordonnées et des produits dans les zones du resto (on ne crée jamais de faux numéro). */
export async function applyKit(kit: string, zones: string[]): Promise<{ produits: number; fournisseurs: number }> {
  const k = KITS[kit];
  if (!k) throw new Error("Kit inconnu.");
  const sb = getSupabase();
  const existants = await listFournisseurs();
  const ids = new Map(existants.map((f) => [f.nom.toLowerCase(), f.id]));
  let nbF = 0;
  for (const nom of k.fournisseurs) {
    if (ids.has(nom.toLowerCase())) continue;
    const { data, error } = await sb.from("stock_fournisseurs").insert({ nom, jours: [] }).select("id").single();
    if (error) fail(error);
    ids.set(nom.toLowerCase(), (data as { id: string }).id);
    nbF++;
  }
  const rows = k.produits.map(([nom, zone, unite, taille, libelle, sup, cible], i) => ({
    nom, zone: zones.includes(zone) ? zone : (zones[0] ?? zone), unite, cond_taille: taille, cond_libelle: libelle, fournisseur_id: ids.get(sup.toLowerCase()) ?? null, cible, stock: 0, ordre: i,
  }));
  const { error } = await sb.from("stock_produits").insert(rows);
  if (error) fail(error);
  return { produits: rows.length, fournisseurs: nbF };
}
