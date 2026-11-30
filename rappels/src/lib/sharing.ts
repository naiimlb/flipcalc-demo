"use client";

import { getSupabase } from "./supabase";

// Réactions d'un caissier sur une tâche reçue (fonction SQL occ_act de supabase/schema.sql). Tout est contrôlé côté base :
// il faut que la tâche lui soit destinée CE JOUR-LÀ d'après son planning.
export type Colleague = { id: string; prenom: string };
export type ActAction = "seen" | "taken" | "done" | "postpone" | "decline" | "abandon" | "reopen";
export type ActResult = { ok: true } | { ok: false; takenBy: string } | { ok: false; error: string };

/** Une réaction sur une tâche (vu, je m'en occupe, fait, reporter, refuser) : arrête les relances. */
export async function occAct(taskId: string, date: string, action: ActAction, minutes = 10, reason?: string): Promise<ActResult> {
  const { data, error } = await getSupabase().rpc("occ_act", { p_task: taskId, p_date: date, p_action: action, p_minutes: minutes, p_reason: reason ?? null });
  if (error) return { ok: false, error: error.message };
  const r = data as { ok: boolean; taken_by?: string };
  return r.ok ? { ok: true } : { ok: false, takenBy: r.taken_by ?? "Un collègue" };
}
