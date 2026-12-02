"use client";

import { getSupabase } from "./supabase";
import { MISSION_COLS, missionToFields, rowToMission, type MissionRow } from "./mission-map";
import type { Mission } from "./missions";

export type { MissionRow };

// Accès aux missions. La LECTURE est ouverte aux caissiers concernés (leur équipe d'après leur planning) ; l'ÉCRITURE est réservée
// au responsable, et la base (RLS) le refuse à tout autre, même par un appel direct à l'API : ici, on traduit seulement l'erreur.
// Une mission n'a ni case à cocher ni statut : il n'y a donc rien d'autre à lire ni à écrire.

/** Erreur lisible : droit refusé (un caissier), réseau, ou autre. */
export class MissionError extends Error {
  constructor(message: string, readonly denied = false) {
    super(message);
  }
}
function fail(e: { message?: string; code?: string }): never {
  if (e.code === "42501" || /row-level security|permission denied/i.test(e.message ?? "")) throw new MissionError("Seul le responsable peut gérer les missions.", true);
  if (e.code === "42P01") throw new MissionError("Les missions ne sont pas encore activées : colle la migration SQL dans Supabase.");
  if (!e.code && /failed to fetch|load failed|network/i.test(e.message ?? "")) throw new MissionError("Pas de réseau : réessaie dans un instant.");
  throw new MissionError("Impossible d'enregistrer. Réessaie.");
}

/** Les missions que je peux lire (le responsable : toutes ; un caissier : celles de son équipe selon son planning). */
export async function fetchMissions(): Promise<Mission[]> {
  const { data, error } = await getSupabase().from("missions").select(MISSION_COLS).eq("is_test", false).order("created_at");
  if (error) fail(error);
  return ((data ?? []) as MissionRow[]).map(rowToMission);
}

export async function fetchMission(id: string): Promise<Mission | null> {
  const { data, error } = await getSupabase().from("missions").select(MISSION_COLS).eq("id", id).maybeSingle();
  if (error) fail(error);
  return data ? rowToMission(data as MissionRow) : null;
}

export async function insertMission(uid: string, m: Mission): Promise<string> {
  const id = crypto.randomUUID();
  const { error } = await getSupabase().from("missions").insert({ id, user_id: uid, ...missionToFields(m) });
  if (error) fail(error);
  return id;
}

export async function updateMission(m: Mission): Promise<void> {
  const { error } = await getSupabase().from("missions").update({ ...missionToFields(m), updated_at: new Date().toISOString() }).eq("id", m.id);
  if (error) fail(error);
}

export async function setMissionPaused(id: string, paused: boolean): Promise<void> {
  const { error } = await getSupabase().from("missions").update({ paused, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) fail(error);
}

export async function deleteMission(id: string): Promise<void> {
  const { error } = await getSupabase().from("missions").delete().eq("id", id);
  if (error) fail(error);
}

export async function duplicateMission(uid: string, m: Mission): Promise<string> {
  return insertMission(uid, { ...m, title: `${m.title} (copie)`.slice(0, 80), paused: false });
}
