"use client";

import { useSyncExternalStore } from "react";
import { closuresFromRows, doneKey, markTransferOnly, parseDoneKey, planDaysFromRows, rowToSettings, rowToTask, rowToTransfer, splitTestTasks, type ClosureRow, type DoneRow, type SettingsRow, type TaskRow, type TransferRow } from "./db-map";
import { recordTechError } from "./error-journal";
import { markReverted } from "./revert";
import { addDays, dateKey, serviceConfig, serviceDate, setServiceConfig, type Planning, type ServiceConfig } from "./service";
import { getSupabase } from "./supabase";
import { diffState, isEmptyOps, type SyncOps } from "./sync-diff";
import { SyncError, isNetworkFailure, isOnline, techFrom, userMessage, type TechError } from "./sync-errors";
import { pushOps, type PushCtx } from "./sync-push";
import { showToast } from "./toast";
import { normalizeCategories, type AppState, type OutcomeStatus, type Profile } from "./types";

// Données de l'utilisateur connecté (tâches, tâches faites, réglages, profil), stockées dans Supabase.
// Les écrans lisent useAppState() et écrivent avec updateState() : l'écran change tout de suite,
// puis la modification part dans la base en arrière-plan (la sécurité est assurée par les règles RLS).
let state: AppState | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

const FOLLOW_DAYS = 21; // on ne charge que les 3 dernières semaines de « tâches faites »

const dateKeyOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

// ----- rappels déjà envoyés : propres à cet appareil, jamais envoyés à la base -----
const notifiedKey = (uid: string) => `hb-notified:${uid}`;
function loadNotified(uid: string): Record<string, true> {
  try {
    return JSON.parse(localStorage.getItem(notifiedKey(uid)) ?? "{}") as Record<string, true>;
  } catch {
    return {};
  }
}
function saveNotified(uid: string, map: Record<string, true>) {
  const min = dateKeyOf(new Date(Date.now() - FOLLOW_DAYS * 86_400_000));
  const kept = Object.fromEntries(Object.entries(map).filter(([k]) => parseDoneKey(k).serviceDate >= min));
  try {
    localStorage.setItem(notifiedKey(uid), JSON.stringify(kept));
  } catch {
    /* stockage plein ou indisponible : sans gravité */
  }
}

// ----- copie locale : l'app reste utilisable (en lecture) quand le réseau est coupé -----
const snapshotKey = (uid: string) => `hb-snapshot:${uid}`;
type Snapshot = { v: 1; svc?: ServiceConfig; categories?: string[]; profile: Profile; tasks: AppState["tasks"]; done: AppState["done"]; settings: AppState["settings"]; claims?: AppState["claims"]; testTasks?: AppState["testTasks"]; outcomes?: AppState["outcomes"]; transfers?: AppState["transfers"]; planDays?: AppState["planDays"]; archivedTasks?: AppState["archivedTasks"]; closures?: AppState["closures"] };

function saveSnapshot(s: AppState) {
  try {
    const snap: Snapshot = { v: 1, svc: serviceConfig(), categories: s.categories, profile: s.profile, tasks: s.tasks, done: s.done, settings: s.settings, claims: s.claims, testTasks: s.testTasks, outcomes: s.outcomes, transfers: s.transfers, planDays: s.planDays, archivedTasks: s.archivedTasks, closures: s.closures };
    localStorage.setItem(snapshotKey(s.profile.id), JSON.stringify(snap));
  } catch {
    /* stockage plein ou indisponible : sans gravité */
  }
}

export function readSnapshot(uid: string): Snapshot | null {
  try {
    const snap = JSON.parse(localStorage.getItem(snapshotKey(uid)) ?? "null") as Snapshot | null;
    return snap && snap.v === 1 && snap.profile?.id === uid && Array.isArray(snap.tasks) ? snap : null;
  } catch {
    return null;
  }
}

/** Affiche les dernières données connues (réseau coupé au lancement). */
export function applySnapshot(snap: Snapshot) {
  if (snap.svc) setServiceConfig(snap.svc); // horaires du resto tels qu'au dernier chargement
  state = { categories: normalizeCategories(snap.categories), profile: snap.profile, tasks: snap.tasks, done: snap.done, settings: { ...snap.settings, managerNotify: snap.settings.managerNotify !== false }, claims: snap.claims ?? {}, testTasks: snap.testTasks ?? [], outcomes: snap.outcomes ?? {}, transfers: snap.transfers ?? [], planDays: snap.planDays ?? {}, closures: snap.closures ?? {}, archivedTasks: snap.archivedTasks ?? [], notified: loadNotified(snap.profile.id) };
  emit();
}

/** À la déconnexion : on efface les données de ce compte sur ce téléphone. */
export function clearSnapshot(uid: string) {
  try {
    localStorage.removeItem(snapshotKey(uid));
    localStorage.removeItem(notifiedKey(uid));
  } catch {
    /* ignoré */
  }
}

// ----- lecture -----
type RestoRow = { fuseau?: string; ouverture_min?: number; fin_service_min?: number; prep_min?: number; releve_min?: number; categories?: string[] };

/** Horaires et catégories du resto ACTIF (sa fiche). Ancienne base ou erreur : ceux de #hb, l'app continue. */
async function fetchResto(restoId: string | null | undefined): Promise<RestoRow | null> {
  if (!restoId) return null;
  const { data, error } = await getSupabase().from("restaurants").select("fuseau,ouverture_min,fin_service_min,prep_min,releve_min,categories").eq("id", restoId).maybeSingle();
  return error ? null : ((data as RestoRow | null) ?? null);
}

async function fetchState(profile: Profile, notified: Record<string, true>): Promise<AppState> {
  const sb = getSupabase();
  // D'abord la fiche du resto : toutes les dates (journée de service, après minuit…) se calculent à SES heures.
  const resto = await fetchResto(profile.restoId);
  const restoSvc = { tz: resto?.fuseau, open: resto?.ouverture_min, end: resto?.fin_service_min, prep: resto?.prep_min };
  if (resto) setServiceConfig({ ...restoSvc, handover: resto.releve_min });
  const since = dateKeyOf(new Date(Date.now() - FOLLOW_DAYS * 86_400_000));
  // Qui s'occupe de quoi : hier et aujourd'hui (une tâche de 01h30 appartient à la journée de la veille).
  const today = serviceDate(new Date());
  const claimDates = [addDays(today, -1), today, addDays(today, 1)].map(dateKey);
  const planFrom = dateKey(addDays(today, -14));
  const [tasks, done, settings, handover, planRows, claims, outcomes, transfers, closures] = await Promise.all([
    sb.from("tasks").select("id,user_id,assigned_by,title,category,at_time,days,once_date,team,remind,repeat_every,end_time,until_done,paused,note,no_time,remind_from,max_reminders,share_mode,target_user,archived,is_test,created_at").order("created_at"),
    sb.from("task_done").select("task_id,service_date").gte("service_date", since),
    sb.from("settings").select("default_remind,notify,handover_min,schedule,bilan_lead_min,manager_notify").eq("user_id", profile.id).maybeSingle(),
    sb.rpc("get_handover"),
    sb.from("planning_days").select("service_date,team").eq("user_id", profile.id).gte("service_date", planFrom),
    sb.rpc("claims_overview", { p_dates: claimDates }),
    sb.rpc("my_outcomes", { p_since: since }),
    sb.rpc("transfers_overview", { p_since: since }),
    sb.rpc("my_closures", { p_since: since }),
  ]);
  if (tasks.error) throw tasks.error;
  if (done.error) throw done.error;
  if (settings.error) throw settings.error;
  if (handover.error) throw handover.error;
  if (planRows.error) throw planRows.error;
  // Les bilans enregistrés sont un plus : si la fonction n'existe pas encore en base, on continue sans (déduction à l'écran).
  if (claims.error) throw claims.error;
  if (outcomes.error) throw outcomes.error;
  if (transfers.error) throw transfers.error;
  const handoverMin = Number.isInteger(handover.data) ? (handover.data as number) : resto?.releve_min;
  if (resto || Number.isInteger(handover.data)) setServiceConfig({ ...(resto ? restoSvc : serviceConfig()), handover: handoverMin });
  const rowSettings = rowToSettings(settings.data as SettingsRow | null);
  const planDays = planDaysFromRows((planRows.data as { service_date: string; team: string }[]) ?? []);
  const split = splitTestTasks((tasks.data as TaskRow[]).map(rowToTask), profile.id);
  return {
    profile,
    planDays,
    closures: closuresFromRows(closures.error ? [] : ((closures.data as ClosureRow[]) ?? [])),
    outcomes: Object.fromEntries(
      ((outcomes.data as { task_id: string; service_date: string; status: string; reason: string | null }[]) ?? []).map((o) => [
        doneKey(o.task_id, o.service_date),
        { status: o.status as OutcomeStatus, ...(o.reason ? { reason: o.reason } : {}) },
      ]),
    ),
    transfers: ((transfers.data as TransferRow[]) ?? []).map(rowToTransfer),
    tasks: markTransferOnly(split.tasks, profile.id, { week: rowSettings.schedule, days: planDays }),
    testTasks: split.testTasks,
    archivedTasks: split.archivedTasks,
    claims: Object.fromEntries(((claims.data as { task_id: string; service_date: string; user_id: string; prenom: string }[]) ?? []).map((c) => [doneKey(c.task_id, c.service_date), { userId: c.user_id, prenom: c.prenom }])),
    done: Object.fromEntries((done.data as DoneRow[]).map((d) => [doneKey(d.task_id, d.service_date), true as const])),
    notified,
    settings: { ...rowSettings, handover: serviceConfig().handover },
    categories: normalizeCategories(resto?.categories),
  };
}

/** Charge les données du compte connecté (appelé une fois la session ouverte). */
export async function loadStore(profile: Profile): Promise<void> {
  restorePending(profile.id);
  state = await fetchState(profile, loadNotified(profile.id));
  saveSnapshot(state);
  // L'ancien historique de chat (fonction supprimée) n'a plus lieu d'être.
  try {
    localStorage.removeItem("hb-assistant:v1");
    localStorage.removeItem("hb-assistant-client");
  } catch {
    /* ignoré */
  }
  emit();
}

/** À la déconnexion : on vide tout ce qui est en mémoire. */
export function resetStore() {
  state = null;
  emit();
}

let lastRefresh = 0;
/** Recharge depuis la base (retour au premier plan, autre téléphone, tâche assignée par le responsable…). */
export async function refreshStore(force = false): Promise<void> {
  if (!state || pending.length > 0 || (!force && Date.now() - lastRefresh < 20_000)) return; // file d'attente : l'écran garde les actions locales jusqu'à leur envoi
  lastRefresh = Date.now();
  await chain;
  if (!state) return;
  try {
    const fresh = await fetchState(state.profile, state.notified);
    if (state) {
      state = fresh;
      saveSnapshot(fresh);
      emit();
    }
  } catch {
    /* hors ligne : on garde l'affichage actuel */
  }
}

// ----- écriture -----
// Chaque modification part dans la base en arrière-plan, dans l'ordre. Trois issues :
//  1. enregistrée ;
//  2. VRAIE coupure réseau : l'action est mise en file d'attente (gardée sur l'appareil) et rejouée toute seule ;
//  3. refusée par le serveur (droit, donnée invalide…) : on revient en arrière, avec un message honnête, et l'erreur technique
//     complète est notée (appareil + journal d'anomalies du mode Test).
type Pending = { ops: SyncOps; ctx: PushCtx };
let pending: Pending[] = [];
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let flushing = false;
const RETRY_MS = 8_000;
const pendingKey = (uid: string) => `hb-pending:${uid}`;

function persistPending() {
  const uid = state?.profile.id;
  if (!uid) return;
  try {
    if (pending.length) localStorage.setItem(pendingKey(uid), JSON.stringify(pending.slice(-200)));
    else localStorage.removeItem(pendingKey(uid));
  } catch {
    /* stockage plein ou indisponible : la file reste en mémoire */
  }
}

function restorePending(uid: string) {
  try {
    const saved = JSON.parse(localStorage.getItem(pendingKey(uid)) ?? "[]") as Pending[];
    if (Array.isArray(saved) && saved.length && pending.length === 0) pending = saved.filter((p) => p?.ctx?.uid === uid && p.ops);
  } catch {
    /* file illisible : on repart de la base */
  }
  if (pending.length) scheduleRetry(1_000);
}

function scheduleRetry(ms = RETRY_MS) {
  clearTimeout(retryTimer);
  if (pending.length) retryTimer = setTimeout(() => void flushPending(), ms);
}

const online = isOnline;

/** Une écriture a échoué pour de bon (serveur) : note l'erreur et prévient honnêtement. */
function reportFailure(e: unknown): TechError {
  const tech = e instanceof SyncError ? e.tech : techFrom({ message: e instanceof Error ? e.message : String(e) }, { op: "enregistrer", online: online(), userId: state?.profile.id });
  void recordTechError(tech);
  const msg = userMessage(tech);
  if (msg) showToast(msg.title, msg.body);
  return tech;
}

/** Rejoue la file d'attente dans l'ordre. S'arrête si le réseau est encore coupé. */
export async function flushPending(): Promise<void> {
  if (flushing || pending.length === 0) return;
  flushing = true;
  try {
    while (pending.length) {
      const item = pending[0]!;
      try {
        await pushOps(getSupabase(), item.ops, item.ctx, online);
        pending.shift();
      } catch (e) {
        if (e instanceof SyncError && isNetworkFailure(e.tech)) break; // toujours hors ligne : on réessaiera
        pending.shift(); // refusée pour de bon : inutile de la rejouer
        reportFailure(e);
      }
      persistPending();
      emit();
    }
  } finally {
    flushing = false;
  }
  persistPending();
  emit();
  if (pending.length) scheduleRetry();
  else void refreshStore(true); // tout est parti : on se resynchronise avec la base
}

if (typeof window !== "undefined") {
  window.addEventListener("online", () => void flushPending());
}

/** Nombre d'actions en attente de synchronisation (réseau coupé). */
export const pendingCount = () => pending.length;

async function push(ops: SyncOps, next: AppState): Promise<"saved" | "queued" | "failed"> {
  const ctx: PushCtx = { uid: next.profile.id, settings: next.settings, prenom: next.profile.prenom };
  // Des actions attendent déjà : on se range derrière elles pour garder l'ordre.
  if (pending.length) {
    pending.push({ ops, ctx });
    persistPending();
    emit();
    scheduleRetry(1_000);
    return "queued";
  }
  try {
    await pushOps(getSupabase(), ops, ctx, online);
    return "saved";
  } catch (e) {
    if (e instanceof SyncError && isNetworkFailure(e.tech)) {
      pending.push({ ops, ctx });
      persistPending();
      emit();
      scheduleRetry();
      return "queued";
    }
    reportFailure(e);
    return "failed";
  }
}

let chain: Promise<unknown> = Promise.resolve();

/**
 * Modifie l'état : l'écran se met à jour tout de suite, puis la base suit (dans l'ordre).
 * Renvoie true quand tout est bien enregistré, false si l'écriture a échoué (l'état est alors rechargé).
 */
export function updateState(fn: (s: AppState) => AppState): Promise<boolean> {
  if (!state) return Promise.resolve(false);
  const prev = state;
  const next = fn(prev);
  state = next;
  if (next.notified !== prev.notified) saveNotified(next.profile.id, next.notified);
  saveSnapshot(next);
  emit();

  const ops = diffState(prev, next);
  if (isEmptyOps(ops)) return Promise.resolve(true);
  const job = chain.then(() => push(ops, next)).then(
    (outcome) => {
      if (outcome === "failed") {
        markReverted([...ops.doneAdds, ...ops.doneRemoves]); // la case revient en arrière avec un léger voile clair
        void refreshStore(true); // refusée : l'écran revient à ce que dit la base
      }
      return outcome !== "failed";
    },
    () => {
      void refreshStore(true);
      return false;
    },
  );
  chain = job;
  return job;
}

/** Mon planning : semaine type + exceptions de jours précis. */
export const planningOf = (s: AppState): Planning => ({ week: s.settings.schedule, days: s.planDays });

/** État courant (hors composant React). */
export const getState = (): AppState | null => state;

// ----- hooks -----
function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => void listeners.delete(cb);
}

/** Nombre d'actions en attente de synchronisation (réseau coupé), pour l'indicateur. */
export function usePendingCount(): number {
  return useSyncExternalStore(subscribe, () => pending.length, () => 0);
}

/** null tant que l'utilisateur n'est pas connecté ou que ses données ne sont pas chargées. */
export function useAppState(): AppState | null {
  return useSyncExternalStore(subscribe, () => state, () => null);
}

// ----- horloge : un tick toutes les 15 s, sans setState dans un effet -----
const TICK = 15_000;
function subscribeClock(cb: () => void) {
  const id = setInterval(() => {
    cb();
    // Un collègue a pu prendre une tâche : on se met à jour toutes les 30 s tant que l'écran est ouvert.
    if (document.visibilityState === "visible") void refreshStore();
  }, 5_000);
  const onVisible = () => {
    cb();
    if (document.visibilityState === "visible") void refreshStore();
  };
  document.addEventListener("visibilitychange", onVisible);
  return () => {
    clearInterval(id);
    document.removeEventListener("visibilitychange", onVisible);
  };
}

/** Heure courante en ms (arrondie à 15 s), null côté serveur. */
export function useNowMs(): number | null {
  return useSyncExternalStore(subscribeClock, () => Math.floor(Date.now() / TICK) * TICK, () => null);
}
