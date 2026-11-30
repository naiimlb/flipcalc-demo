"use client";

import { getSupabase } from "./supabase";
import { isPlanLetter, type PlanLetter } from "./service";
import type { OccStatus } from "./types";

// Lectures et corrections réservées au RESPONSABLE (suivi du service, planning de l'équipe, historique).
// La base refuse tout à un caissier : cacher un bouton ne protège rien, ces fonctions SQL le vérifient.
const fail = (e: { message: string }) => new Error(e.message);

export type FollowRow = {
  taskId: string;
  title: string;
  time: string;
  team: string;
  shareMode: string | null;
  userId: string;
  prenom: string;
  letter: PlanLetter | null;
  status: Exclude<OccStatus, "missed">;
  reason: string | null;
  handedTo: string | null;
  postponedUntil: string | null;
  lastAt: string | null;
};

/** Suivi du service : pour une journée, chaque tâche et le statut de chaque caissier concerné. */
export async function fetchServiceOverview(date: string): Promise<FollowRow[]> {
  const { data, error } = await getSupabase().rpc("service_overview", { p_date: date });
  if (error) throw fail(error);
  type R = { task_id: string; title: string; at_time: string; team: string; share_mode: string | null; user_id: string; prenom: string; letter: string | null; status: string; reason: string | null; handed_to: string | null; postponed_until: string | null; last_at: string | null };
  return ((data as R[]) ?? []).map((r) => ({
    taskId: r.task_id,
    title: r.title,
    time: r.at_time,
    team: r.team,
    shareMode: r.share_mode,
    userId: r.user_id,
    prenom: r.prenom,
    letter: isPlanLetter(r.letter) ? r.letter : null,
    status: (["seen", "postponed", "done", "declined", "handed", "abandoned"].includes(r.status) ? r.status : "todo") as FollowRow["status"],
    reason: r.reason,
    handedTo: r.handed_to,
    postponedUntil: r.postponed_until,
    lastAt: r.last_at,
  }));
}

export type TeamPlanCell = { userId: string; prenom: string; date: string; team: PlanLetter | null; isException: boolean; weekFilled: boolean };

/** Planning de tous les caissiers : une case par caissier et par jour. */
export async function fetchTeamPlanning(from: string, days: number): Promise<TeamPlanCell[]> {
  const { data, error } = await getSupabase().rpc("team_planning", { p_from: from, p_days: days });
  if (error) throw fail(error);
  type R = { user_id: string; prenom: string; service_date: string; team: string | null; is_exception: boolean; week_filled: boolean };
  return ((data as R[]) ?? []).map((r) => ({ userId: r.user_id, prenom: r.prenom, date: r.service_date, team: isPlanLetter(r.team) ? r.team : null, isException: r.is_exception, weekFilled: r.week_filled }));
}

export type PlanHistoryItem = { id: number; prenom: string; actor: string | null; date: string | null; dow: number | null; before: PlanLetter | null; after: PlanLetter | null; at: string };

/** Historique des changements de planning : qui, quand, avant / après. */
export async function fetchPlanningHistory(userId: string | null = null, limit = 60): Promise<PlanHistoryItem[]> {
  const { data, error } = await getSupabase().rpc("planning_history", { p_user: userId, p_limit: limit });
  if (error) throw fail(error);
  type R = { id: number; prenom: string; actor: string | null; service_date: string | null; dow: number | null; before_team: string | null; after_team: string | null; at: string };
  return ((data as R[]) ?? []).map((r) => ({ id: r.id, prenom: r.prenom, actor: r.actor, date: r.service_date, dow: r.dow, before: isPlanLetter(r.before_team) ? r.before_team : null, after: isPlanLetter(r.after_team) ? r.after_team : null, at: r.at }));
}

/** Le responsable corrige un jour précis du planning d'un caissier (team = null : retire l'exception). */
export async function correctPlanDay(userId: string, date: string, team: PlanLetter | null): Promise<void> {
  const { error } = await getSupabase().rpc("planning_set_day", { p_user: userId, p_date: date, p_team: team });
  if (error) throw fail(error);
}

/** Le responsable corrige la semaine type d'un caissier (7 lettres J / S / R / -). */
export async function correctPlanWeek(userId: string, schedule: string): Promise<void> {
  const { error } = await getSupabase().rpc("planning_set_week", { p_user: userId, p_schedule: schedule });
  if (error) throw fail(error);
}
