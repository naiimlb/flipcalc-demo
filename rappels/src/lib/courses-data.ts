"use client";

import { useEffect, useState } from "react";
import { triMagasins, type Magasin } from "./courses";
import { getSupabase } from "./supabase";

// Module Courses : tout passe par les règles de la base (supabase/schema.sql, « MODULE COURSES ») — chaque resto ne voit que ses courses,
// le responsable gère, un employé n'agit que si son responsable lui a donné l'accès.

export type CoursesInfo = { actif: boolean; responsable: boolean };

function fail(e: { message?: string; code?: string }): never {
  const m = e.message ?? "";
  if (e.code === "42501") throw new Error(/fournisseur/.test(m) ? "Ce fournisseur n'est pas dans ton resto." : /magasin introuvable/.test(m) ? "Ce magasin n'existe plus." : "Courses n'est pas ouvert à ton compte.");
  if (e.code === "23505") throw new Error("Ce magasin existe déjà.");
  if (e.code === "22023") throw new Error(/20 magasins/.test(m) ? "20 magasins au plus." : /nom/.test(m) ? "Le nom doit faire entre 1 et 40 caractères." : "Pas sur ton propre compte.");
  if (!e.code && /failed to fetch|load failed|network/i.test(e.message ?? "")) throw new Error("Pas de réseau : réessaie dans un instant.");
  throw new Error("Impossible pour le moment. Réessaie.");
}
async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await getSupabase().rpc(fn, args);
  if (error) fail(error);
  return data as T;
}

/** Puis-je utiliser Courses dans mon resto, et en suis-je le responsable ? (null = on regarde encore) */
export function useCoursesInfo(restoId: string | null | undefined): CoursesInfo | null {
  const [got, setGot] = useState<{ id: string; info: CoursesInfo } | null>(null);
  useEffect(() => {
    if (!restoId) return;
    let alive = true;
    void rpc<{ actif?: boolean; responsable?: boolean }>("courses_info").then(
      (r) => alive && setGot({ id: restoId, info: { actif: r?.actif === true, responsable: r?.responsable === true } }),
      () => alive && setGot({ id: restoId, info: { actif: false, responsable: false } }),
    );
    return () => { alive = false; };
  }, [restoId]);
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
