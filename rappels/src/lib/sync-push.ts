import type { SupabaseClient } from "@supabase/supabase-js";
import { parseDoneKey, taskToFields } from "./db-map";
import type { SyncOps } from "./sync-diff";
import { SyncError, isOnline, techFrom } from "./sync-errors";
import type { Settings } from "./types";

/** Ce qu'il faut savoir en plus des opérations pour les écrire (qui, quels réglages). */
export type PushCtx = { uid: string; settings: Settings; prenom: string };

type Result = { error: { message?: string; code?: string; details?: string | null; hint?: string | null } | null; status?: number };

/**
 * Écrit dans la base ce que `diffState` a détecté. Chaque écriture est idempotente (clé primaire, upsert, delete),
 * donc on peut la rejouer sans risque après une coupure réseau.
 * En cas d'échec : lève une SyncError qui porte le code et le message exacts de Supabase.
 */
export async function pushOps(sb: Pick<SupabaseClient, "from" | "rpc">, ops: SyncOps, ctx: PushCtx, online: () => boolean = isOnline): Promise<void> {
  const uid = ctx.uid;
  const check = async (p: PromiseLike<Result>, op: string, table: string, taskId?: string) => {
    let r: Result;
    try {
      r = await p;
    } catch (e) {
      // fetch lui-même a échoué (réseau coupé) : pas de réponse HTTP
      throw new SyncError(techFrom({ message: e instanceof Error ? `${e.name}: ${e.message}` : String(e) }, { op, table, taskId, userId: uid, online: online() }));
    }
    if (r.error) throw new SyncError(techFrom(r.error, { op, table, status: r.status, taskId, userId: uid, online: online() }));
  };

  if (ops.handoverChanged) await check(sb.rpc("set_handover", { p_min: ctx.settings.handover }), "relève", "rpc set_handover");
  if (ops.taskInserts.length) await check(sb.from("tasks").insert(ops.taskInserts.map((t) => ({ id: t.id, user_id: uid, ...taskToFields(t) }))), "créer une tâche", "tasks", ops.taskInserts[0]!.id);
  for (const t of ops.taskUpdates) await check(sb.from("tasks").update(taskToFields(t)).eq("id", t.id), "modifier une tâche", "tasks", t.id);
  if (ops.taskDeletes.length) await check(sb.from("tasks").delete().in("id", ops.taskDeletes), "supprimer une tâche", "tasks", ops.taskDeletes[0]);
  if (ops.doneAdds.length) {
    const rows = ops.doneAdds.map((k) => {
      const { taskId, serviceDate } = parseDoneKey(k);
      return { task_id: taskId, service_date: serviceDate, user_id: uid };
    });
    // « ignoreDuplicates » = INSERT … ON CONFLICT DO NOTHING : la ligne existe déjà ⇒ rien à faire. (Un upsert « DO UPDATE »
    // exigerait le droit UPDATE sur la table, inutile ici : une tâche cochée n'a rien à mettre à jour.)
    await check(sb.from("task_done").upsert(rows, { onConflict: "task_id,service_date,user_id", ignoreDuplicates: true }), "cocher une tâche", "task_done", rows[0]!.task_id);
  }
  for (const k of ops.doneRemoves) {
    const { taskId, serviceDate } = parseDoneKey(k);
    await check(sb.from("task_done").delete().eq("task_id", taskId).eq("service_date", serviceDate).eq("user_id", uid), "décocher une tâche", "task_done", taskId);
  }
  if (ops.settingsChanged) {
    await check(
      sb.from("settings").upsert({ user_id: uid, default_remind: ctx.settings.defaultRemind, notify: ctx.settings.notify, schedule: ctx.settings.schedule, bilan_lead_min: ctx.settings.bilanLead, manager_notify: ctx.settings.managerNotify, updated_at: new Date().toISOString() }, { onConflict: "user_id" }),
      "réglages / planning",
      "settings",
    );
  }
  for (const d of ops.planDeletes) await check(sb.from("planning_days").delete().eq("user_id", uid).eq("service_date", d), "planning : retirer un jour", "planning_days");
  if (ops.planUpserts.length) {
    await check(sb.from("planning_days").upsert(ops.planUpserts.map((p) => ({ user_id: uid, service_date: p.date, team: p.team, updated_by: uid, updated_at: new Date().toISOString() })), { onConflict: "user_id,service_date" }), "planning : changer un jour", "planning_days");
  }
  if (ops.profileChanged) await check(sb.from("profiles").update({ prenom: ctx.prenom }).eq("id", uid), "prénom", "profiles");
}
