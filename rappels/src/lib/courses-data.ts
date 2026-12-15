"use client";

import { useEffect, useState } from "react";
import { getSupabase } from "./supabase";

// Module Courses : tout passe par les règles de la base (supabase/schema.sql, « MODULE COURSES ») — chaque resto ne voit que ses courses,
// le responsable gère, un employé n'agit que si son responsable lui a donné l'accès.

export type CoursesInfo = { actif: boolean; responsable: boolean };

function fail(e: { message?: string; code?: string }): never {
  if (e.code === "42501") throw new Error("Courses n'est pas ouvert à ton compte.");
  if (e.code === "22023") throw new Error("Pas sur ton propre compte.");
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

/** Allumer ou éteindre le module pour un resto (administration). */
export const saveCoursesOption = (restoId: string, actif: boolean) => rpc<void>("resto_set_courses", { p_resto: restoId, p_actif: actif });
/** Donner ou retirer l'accès Courses à un employé (responsable seulement). */
export const setCoursesAcces = (userId: string, on: boolean) => rpc<void>("courses_acces_definir", { p_user: userId, p_on: on });
