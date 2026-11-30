"use client";

import { recordTechError } from "./error-journal";
import { getSupabase } from "./supabase";
import { isNetworkFailure, isOnline, techFrom, userMessage } from "./sync-errors";

// Réactions d'un caissier sur une tâche reçue (fonction SQL occ_act de supabase/schema.sql). Tout est contrôlé côté base :
// il faut que la tâche lui soit destinée CE JOUR-LÀ d'après son planning.
export type Colleague = { id: string; prenom: string };
export type ActAction = "seen" | "taken" | "done" | "postpone" | "decline" | "abandon" | "reopen";
export type ActResult = { ok: true } | { ok: false; takenBy: string } | { ok: false; error: string; network: boolean; title: string; body: string };

/** Une réaction sur une tâche (vu, je m'en occupe, fait, reporter, refuser) : arrête les relances. */
export async function occAct(taskId: string, date: string, action: ActAction, minutes = 10, reason?: string): Promise<ActResult> {
  const online = isOnline();
  let res: Awaited<ReturnType<ReturnType<typeof getSupabase>["rpc"]>>;
  try {
    res = await getSupabase().rpc("occ_act", { p_task: taskId, p_date: date, p_action: action, p_minutes: minutes, p_reason: reason ?? null });
  } catch (e) {
    res = { data: null, error: { message: e instanceof Error ? `${e.name}: ${e.message}` : String(e), details: "", hint: "", code: "" }, status: 0, statusText: "", count: null, success: false } as typeof res;
  }
  const { data, error } = res;
  if (error) {
    const tech = techFrom(error, { op: `action « ${action} »`, table: "rpc occ_act", status: res.status, taskId, online });
    void recordTechError(tech);
    const msg = userMessage(tech);
    return { ok: false, error: error.message, network: isNetworkFailure(tech), title: msg?.title ?? "📡 Pas de réseau", body: msg?.body ?? "Pas de réseau : réessaie dans un instant." };
  }
  const r = data as { ok: boolean; taken_by?: string };
  return r.ok ? { ok: true } : { ok: false, takenBy: r.taken_by ?? "Un collègue" };
}
