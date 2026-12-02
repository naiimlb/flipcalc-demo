// Correspondance entre une mission de l'app et une ligne de la table `missions` (pur : utilisable côté serveur et côté app).
import type { Mission } from "./missions";

export type MissionRow = {
  id: string;
  user_id: string;
  title: string;
  description: string | null;
  days: number[];
  team: string;
  mode: string;
  times: string[] | null;
  every_min: number | null;
  start_time: string | null;
  end_time: string | null;
  paused: boolean;
  is_test?: boolean;
};

export const MISSION_COLS = "id,user_id,title,description,days,team,mode,times,every_min,start_time,end_time,paused,is_test";

export function rowToMission(r: MissionRow): Mission {
  const mode = r.mode === "interval" ? "interval" : "times";
  return {
    id: r.id,
    title: r.title,
    ...(r.description ? { description: r.description } : {}),
    days: [...r.days].sort((a, b) => a - b),
    team: r.team === "jour" || r.team === "soir" ? r.team : "both",
    mode,
    times: [...(r.times ?? [])],
    ...(mode === "interval" && r.every_min ? { everyMin: r.every_min } : {}),
    ...(mode === "interval" && r.start_time ? { startTime: r.start_time } : {}),
    ...(mode === "interval" && r.end_time ? { endTime: r.end_time } : {}),
    paused: r.paused === true,
    ...(r.is_test ? { isTest: true } : {}),
    ownerId: r.user_id,
  };
}

/** Colonnes modifiables d'une mission (jamais user_id). */
export function missionToFields(m: Mission) {
  const interval = m.mode === "interval";
  return {
    title: m.title.trim(),
    description: m.description?.trim() ? m.description.trim() : null,
    days: [...m.days].sort((a, b) => a - b),
    team: m.team,
    mode: m.mode,
    times: interval ? [] : [...new Set(m.times)],
    every_min: interval ? (m.everyMin ?? null) : null,
    start_time: interval ? (m.startTime ?? null) : null,
    end_time: interval ? (m.endTime ?? null) : null,
    paused: m.paused,
  };
}

