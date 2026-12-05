import { DEFAULT_HANDOVER, isPlanLetter, worksInTeam, type Handover, type PlanLetter, type Planning, type TeamPref } from "./service";
import type { Category, Closure, Profile, Reminder, Role, Settings, Task, Transfer, TransferStatus } from "./types";

// Correspondance entre l'app (Task…) et les lignes de la base (supabase/schema.sql).
export type TaskRow = {
  id: string;
  user_id: string;
  assigned_by: string | null;
  title: string;
  category: string;
  at_time: string;
  days: number[];
  once_date: string | null;
  team: string;
  remind: number;
  repeat_every: number | null;
  end_time: string | null;
  until_done: boolean;
  paused: boolean;
  note: string | null;
  no_time?: boolean;
  remind_from?: string | null;
  max_reminders?: number | null;
  share_mode?: string | null;
  target_user?: string | null;
  archived?: boolean;
  is_test?: boolean;
  created_at?: string;
};
export type SettingsRow = { default_remind: number; notify: boolean; handover_min: number; schedule: string | null; bilan_lead_min?: number; manager_notify?: boolean };
export type ProfileRow = { id: string; email: string; prenom: string; role: string; restaurant_id?: string | null };
export type DoneRow = { task_id: string; service_date: string };

export function rowToTask(r: TaskRow): Task {
  return {
    id: r.id,
    title: r.title,
    category: r.category as Category,
    time: r.at_time,
    days: [...r.days].sort((a, b) => a - b),
    ...(r.once_date ? { date: r.once_date } : {}),
    team: (r.team === "jour" || r.team === "soir" ? r.team : "both") as TeamPref,
    remind: r.remind,
    ...(r.repeat_every ? { repeatEvery: r.repeat_every, ...(r.end_time ? { endTime: r.end_time } : {}) } : {}),
    ...(r.no_time ? { noTime: true } : {}),
    ...(r.no_time && r.remind_from ? { remindFrom: r.remind_from } : {}),
    ...(r.max_reminders ? { maxReminders: r.max_reminders } : {}),
    untilDone: r.until_done !== false,
    paused: r.paused === true,
    ...(r.note ? { note: r.note } : {}),
    ...(r.assigned_by ? { assigned: true } : {}),
    ...(r.is_test ? { isTest: true } : {}),
    ...(r.created_at ? { createdAt: r.created_at } : {}),
    ownerId: r.user_id,
    ...(r.share_mode === "each" || r.share_mode === "one" ? { shareMode: r.share_mode } : {}),
    ...(r.target_user ? { targetUser: r.target_user } : {}),
    ...(r.archived ? { archived: true } : {}),
  };
}

/**
 * Marque les tâches que je ne reçois PAS d'après mon planning (ni ciblées sur moi, ni de mon équipe) : si je les vois quand même,
 * c'est qu'un collègue me les a transmises pour une journée précise.
 */
export function markTransferOnly(tasks: Task[], uid: string, planning: Planning): Task[] {
  return tasks.map((t) => {
    if (!t.ownerId || t.ownerId === uid) return t; // les miennes (responsable)
    const byPlan = t.targetUser === uid || (!t.targetUser && worksInTeam(planning, t.team));
    return byPlan ? t : { ...t, transferOnly: true };
  });
}

/** Exceptions de planning (lignes de `planning_days`) → « AAAA-MM-JJ » → lettre. */
export function planDaysFromRows(rows: { service_date: string; team: string }[]): Record<string, PlanLetter> {
  const out: Record<string, PlanLetter> = {};
  for (const r of rows) if (isPlanLetter(r.team)) out[r.service_date] = r.team;
  return out;
}

/** Colonnes modifiables d'une tâche (jamais user_id ni assigned_by). */
export function taskToFields(t: Task) {
  return {
    title: t.title,
    category: t.category,
    at_time: t.time,
    days: t.days,
    once_date: t.date ?? null,
    team: t.team,
    remind: t.remind,
    repeat_every: t.repeatEvery ?? null,
    end_time: t.repeatEvery && t.endTime ? t.endTime : null,
    no_time: t.noTime === true,
    remind_from: t.noTime && t.remindFrom ? t.remindFrom : null,
    max_reminders: t.maxReminders ?? null,
    until_done: t.untilDone,
    paused: t.paused,
    note: t.note ?? null,
    share_mode: t.shareMode ?? "each",
    target_user: t.targetUser ?? null,
  };
}

export type ClosureRow = { service_date: string; team: string; total: number; done: number; missed: number; declined: number; handed: number; abandoned: number; missed_tasks: { id: string; title: string; time: string }[] | null; closed_at: string };
export const closureKey = (serviceDate: string, team: string) => `${serviceDate}|${team}`;
export function closuresFromRows(rows: ClosureRow[]): Record<string, Closure> {
  const out: Record<string, Closure> = {};
  for (const r of rows) {
    const team = r.team === "jour" ? "jour" : "soir";
    out[closureKey(r.service_date, team)] = { serviceDate: r.service_date, team, total: r.total, done: r.done, missed: r.missed, declined: r.declined, handed: r.handed, abandoned: r.abandoned, missedTasks: r.missed_tasks ?? [], closedAt: r.closed_at };
  }
  return out;
}

export const rowToProfile = (r: ProfileRow): Profile => ({
  id: r.id,
  email: r.email,
  prenom: r.prenom,
  role: r.role === "responsable" ? "responsable" : ("caissier" satisfies Role),
  ...(r.restaurant_id !== undefined ? { restoId: r.restaurant_id } : {}),
});

export const rowToSettings = (r: SettingsRow | null): Settings => ({
  defaultRemind: ([0, 5, 15].includes(r?.default_remind ?? 5) ? (r?.default_remind ?? 5) : 5) as Reminder,
  notify: r?.notify ?? true,
  handover: (Number.isInteger(r?.handover_min) && (r?.handover_min as number) >= 0 && (r?.handover_min as number) < 1440 ? r?.handover_min : DEFAULT_HANDOVER) as Handover,
  schedule: r?.schedule && /^[JSR-]{7}$/.test(r.schedule) ? r.schedule : null,
  managerNotify: r?.manager_notify !== false,
  bilanLead: Number.isInteger(r?.bilan_lead_min) && (r?.bilan_lead_min ?? 15) >= 0 && (r?.bilan_lead_min ?? 15) <= 120 ? (r?.bilan_lead_min ?? 15) : 15,
});

export const doneKey = (taskId: string, serviceDate: string) => `${taskId}@${serviceDate}`;
export function parseDoneKey(key: string): { taskId: string; serviceDate: string } {
  const [taskId = "", serviceDate = ""] = key.split("@");
  return { taskId, serviceDate };
}

export type TransferRow = {
  id: string;
  group_id: string;
  task_id: string;
  service_date: string;
  target_date: string;
  target_team: string;
  from_user: string;
  from_prenom: string;
  to_user: string;
  to_prenom: string;
  whole_team: boolean;
  message: string | null;
  status: string;
};
export const rowToTransfer = (r: TransferRow): Transfer => ({
  id: r.id,
  groupId: r.group_id,
  taskId: r.task_id,
  serviceDate: r.service_date,
  targetDate: r.target_date,
  targetTeam: r.target_team === "jour" ? "jour" : "soir",
  fromUser: r.from_user,
  fromPrenom: r.from_prenom,
  toUser: r.to_user,
  toPrenom: r.to_prenom,
  wholeTeam: r.whole_team,
  ...(r.message ? { message: r.message } : {}),
  status: (["accepted", "declined", "expired", "closed"].includes(r.status) ? r.status : "pending") as TransferStatus,
});

/**
 * Sépare les tâches de test (mode test : visibles seulement dans « Test ») et les tâches archivées (créées autrefois par un
 * caissier : le responsable les retrouve dans « Tâches archivées »). Il reste les vraies tâches actives.
 */
export function splitTestTasks(tasks: Task[], uid: string): { tasks: Task[]; testTasks: Task[]; archivedTasks: Task[] } {
  const mineTest = (t: Task) => t.isTest === true && (!t.ownerId || t.ownerId === uid);
  const archived = (t: Task) => t.archived === true && !t.isTest;
  return { tasks: tasks.filter((t) => !mineTest(t) && !archived(t)), testTasks: tasks.filter(mineTest), archivedTasks: tasks.filter(archived) };
}
