import type { SupabaseClient } from "@supabase/supabase-js";
import { doneKey, rowToTask, type DoneRow, type TaskRow } from "@/lib/db-map";
import { DEFAULT_SERVICE, normalizeServiceConfig, type PlanLetter, type ServiceConfig } from "@/lib/service";
import { rowToMission, type MissionRow } from "@/lib/mission-map";
import type { BilanReminder, ManagerSummary, Notice, RestoSummary, Target, TickDb, TickResto } from "./push-tick";

type SubRow = { user_id: string; endpoint: string; p256dh: string; auth_key: string };
type SettingRow = { user_id: string; restaurant_id?: string | null; nb_restos?: number; notify: boolean; schedule: string | null; handover_min?: number; bilan_lead_min?: number; role?: string; manager_notify?: boolean; plan_days?: Record<string, string> };
type TickTask = TaskRow & { for_user?: string };
type TickData = {
  handover?: number;
  /** Les restos et leur relève (plusieurs restos dans la même base). */
  restaurants?: { id: string; slug?: string | null; nom?: string; handover: number; fuseau?: string; ouverture_min?: number; fin_service_min?: number; prep_min?: number }[];
  subs: SubRow[];
  settings: SettingRow[];
  tasks: TickTask[];
  done: (DoneRow & { user_id: string })[];
  claims?: { task_id: string; service_date: string; user_id: string }[];
  outcomes?: { task_id: string; service_date: string; user_id: string; status: string }[];
  transfers_in?: (TaskRow & { for_user: string; target_date: string })[];
};
type SubJson = { endpoint: string; p256dh: string; auth_key: string };
type NoticeRow = { user_id: string; task_id: string | null; service_date?: string; title: string; subs: SubJson[]; owner_prenom?: string; claimer_prenom?: string; who?: string | null; kind?: string; detail?: string | null; why?: string | null };
const toNotice = (r: NoticeRow): Notice => ({
  userId: r.user_id,
  taskId: r.task_id ?? "",
  serviceDate: r.service_date,
  title: r.title,
  who: r.owner_prenom ?? r.claimer_prenom ?? r.who ?? undefined,
  kind: r.kind,
  detail: r.detail,
  why: r.why,
  subs: (r.subs ?? []).map((s) => ({ endpoint: s.endpoint, p256dh: s.p256dh, auth: s.auth_key })),
});

/**
 * Accès base du planificateur. Passe par les fonctions SQL push_* de supabase/schema.sql, qui exigent le secret
 * partagé (CRON_SECRET) : aucune clé « service_role » n'est nécessaire.
 */
export function createTickDb(sb: SupabaseClient, secret: string): TickDb {
  let restos: TickResto[] = [];
  const rpc = async <T>(fn: string, args: Record<string, unknown>): Promise<T> => {
    const { data, error } = await sb.rpc(fn, { p_secret: secret, ...args });
    if (error) throw new Error(`${fn}: ${error.message}`);
    return data as T;
  };

  return {
    async loadTargets(serviceDates) {
      const d = await rpc<TickData>("push_tick_data", { p_dates: serviceDates });
      // Les missions (rappels sans case à cocher) : si la migration n'est pas encore collée, on continue sans elles (les tâches ne doivent jamais s'arrêter).
      const missionRows = await rpc<(MissionRow & { restaurant_id?: string })[]>("push_missions", {}).then((rows) => rows ?? [], () => []);
      const muted = new Set(d.settings.filter((s) => !s.notify).map((s) => s.user_id));
      const schedule = new Map(d.settings.map((s) => [s.user_id, s.schedule]));
      const globalHandover = Number.isInteger(d.handover) ? (d.handover as number) : DEFAULT_SERVICE.handover; // relève par défaut (ancienne base : la même pour tous)
      // Chaque resto à SES horaires (fiche du resto) ; valeur absente ou invalide : celle de #hb.
      restos = (d.restaurants ?? []).map((r) => {
        const svc = normalizeServiceConfig({ tz: r.fuseau, open: r.ouverture_min, end: r.fin_service_min, prep: r.prep_min, handover: Number.isInteger(r.handover) ? r.handover : globalHandover });
        return { id: r.id, handover: svc.handover, svc };
      });
      const svcOfResto = new Map<string, ServiceConfig>(restos.map((r) => [r.id, r.svc!]));
      const identOf = new Map((d.restaurants ?? []).filter((r) => r.slug && r.nom).map((r) => [r.id, { slug: r.slug as string, nom: r.nom as string }]));
      const restoLabel = (uid: string) => {
        const id = d.settings.find((s) => s.user_id === uid)?.restaurant_id;
        const ident = id ? identOf.get(id) : undefined;
        return ident ? { ...ident, multi: (d.settings.find((s) => s.user_id === uid)?.nb_restos ?? 1) > 1 } : undefined;
      };
      // Chaque personne : les horaires et la relève de SON resto, et seulement les missions de SON resto.
      const resto = new Map(d.settings.map((s) => [s.user_id, s.restaurant_id ?? undefined]));
      const handover = new Map(d.settings.map((s) => [s.user_id, Number.isInteger(s.handover_min) ? (s.handover_min as number) : globalHandover]));
      const missionsOf = (uid: string) => missionRows.filter((r) => !r.restaurant_id || !resto.get(uid) || r.restaurant_id === resto.get(uid)).map(rowToMission);
      const planDays = new Map(d.settings.map((s) => [s.user_id, Object.fromEntries(Object.entries(s.plan_days ?? {}).filter(([, v]) => v === "J" || v === "S" || v === "R")) as Record<string, PlanLetter>]));
      const lead = new Map(d.settings.map((s) => [s.user_id, Number.isInteger(s.bilan_lead_min) ? (s.bilan_lead_min as number) : 15]));
      const byUser = new Map<string, Target>();
      for (const s of d.subs) {
        if (muted.has(s.user_id)) continue;
        if (!byUser.has(s.user_id)) byUser.set(s.user_id, { userId: s.user_id, schedule: schedule.get(s.user_id) ?? null, planDays: planDays.get(s.user_id) ?? {}, subs: [], tasks: [], missions: missionsOf(s.user_id), restoId: resto.get(s.user_id), resto: restoLabel(s.user_id), done: new Set(), claims: new Map(), outcomes: new Map(), handover: handover.get(s.user_id) ?? globalHandover, svc: svcOfResto.get(resto.get(s.user_id) ?? ""), bilanLead: lead.get(s.user_id) ?? 15, transferTasks: [], transferIn: new Set() });
        byUser.get(s.user_id)!.subs.push({ endpoint: s.endpoint, p256dh: s.p256dh, auth: s.auth_key });
      }
      for (const t of d.tasks) {
        const target = byUser.get(t.for_user ?? t.user_id);
        if (!target) continue;
        target.tasks.push(rowToTask(t));
      }
      for (const x of d.done) byUser.get(x.user_id)?.done.add(doneKey(x.task_id, x.service_date));
      for (const o of d.outcomes ?? []) byUser.get(o.user_id)?.outcomes.set(doneKey(o.task_id, o.service_date), o.status);
      for (const x of d.transfers_in ?? []) {
        const target = byUser.get(x.for_user);
        if (!target) continue;
        target.transferTasks.push({ ...rowToTask(x), transferOnly: true });
        target.transferIn.add(doneKey(x.id, x.target_date));
      }
      for (const c of d.claims ?? []) {
        const key = doneKey(c.task_id, c.service_date);
        for (const target of byUser.values()) target.claims.set(key, c.user_id);
      }
      return [...byUser.values()];
    },
    claim: (userId, taskId, serviceDate, slotAtIso) => rpc<boolean>("push_claim", { p_user: userId, p_task: taskId, p_date: serviceDate, p_slot: slotAtIso }),
    missionClaim: (userId, missionId, serviceDate, slotAtIso) => rpc<boolean>("push_mission_claim", { p_user: userId, p_mission: missionId, p_date: serviceDate, p_slot: slotAtIso }),
    async removeSubscription(endpoint) {
      await rpc("push_remove_sub", { p_endpoint: endpoint });
    },
    async followups() {
      const r = await rpc<{ relances: NoticeRow[]; postponed: NoticeRow[] }>("push_followups", {});
      return { relances: (r.relances ?? []).map(toNotice), postponed: (r.postponed ?? []).map(toNotice) };
    },
    async notices() {
      const r = await rpc<{ claims: NoticeRow[]; outbox?: NoticeRow[] }>("push_notices", {});
      return { claims: (r.claims ?? []).map(toNotice), outbox: (r.outbox ?? []).map(toNotice) };
    },
    async restaurants() {
      return restos;
    },
    async closeService(serviceDate, team, restoId) {
      // Un resto à la fois (à la fin de SON équipe) ; ancienne base : la fonction commune
      if (restoId) return (await rpc<number>("push_close_services_resto", { p_date: serviceDate, p_team: team, p_resto: restoId })) ?? 0;
      return (await rpc<number>("push_close_services", { p_date: serviceDate, p_team: team })) ?? 0;
    },
    async managerSummaries(serviceDate, team) {
      type Row = { restaurant_id: string; total: number; lines: { prenom: string; count: number }[]; managers: { user_id: string; subs: SubJson[] }[] };
      // Ancienne base (migration « plusieurs restos » pas encore collée) : le résumé commun, comme avant.
      const rows = await rpc<Row[]>("push_manager_summaries", { p_date: serviceDate, p_team: team }).catch(async () => {
        const one = await rpc<Omit<Row, "restaurant_id">>("push_manager_summary", { p_date: serviceDate, p_team: team });
        return one ? [{ ...one, restaurant_id: "" }] : [];
      });
      return (rows ?? []).map((r): RestoSummary => ({ restoId: r.restaurant_id, total: r.total ?? 0, lines: r.lines ?? [], managers: (r.managers ?? []).map((m) => ({ userId: m.user_id, subs: (m.subs ?? []).map((x) => ({ endpoint: x.endpoint, p256dh: x.p256dh, auth: x.auth_key })) })) }));
    },
    async managerSummary(serviceDate, team) {
      const r = await rpc<{ total: number; lines: { prenom: string; count: number }[]; managers: { user_id: string; subs: SubJson[] }[] }>("push_manager_summary", { p_date: serviceDate, p_team: team });
      return { total: r?.total ?? 0, lines: r?.lines ?? [], managers: (r?.managers ?? []).map((m) => ({ userId: m.user_id, subs: (m.subs ?? []).map((s) => ({ endpoint: s.endpoint, p256dh: s.p256dh, auth: s.auth_key })) })) } satisfies ManagerSummary;
    },
    async anomaly(kind, userId, detail) {
      await rpc("push_log_anomaly", { p_kind: kind, p_user: userId, p_detail: detail });
    },
    bilanClaim: (userId, serviceDate, team, remaining) => rpc<boolean>("push_bilan_claim", { p_user: userId, p_date: serviceDate, p_team: team, p_remaining: remaining }),
    async bilanReminders() {
      const r = await rpc<{ user_id: string; service_date: string; team: string; subs: SubJson[] }[]>("push_bilan_reminders", {});
      return (r ?? []).map((x): BilanReminder => ({ userId: x.user_id, serviceDate: x.service_date, team: x.team === "jour" ? "jour" : "soir", subs: (x.subs ?? []).map((s) => ({ endpoint: s.endpoint, p256dh: s.p256dh, auth: s.auth_key })) }));
    },
  };
}

/** Nettoyage : les créneaux de plus de 3 jours ne servent plus à rien. */
export async function purgeOldClaims(sb: SupabaseClient, secret: string) {
  await sb.rpc("push_purge", { p_secret: secret });
}

/** Passage du planificateur : date, résultat et compteurs, pour l'écran « Mode test ». Ne doit jamais faire échouer le passage. */
export async function recordHeartbeat(sb: SupabaseClient, secret: string, result: unknown, error: string | null, delivered: number, failed: number) {
  try {
    await sb.rpc("push_heartbeat", { p_secret: secret, p_result: result ?? null, p_error: error, p_delivered: delivered, p_failed: failed });
  } catch {
    /* sans gravité */
  }
}
