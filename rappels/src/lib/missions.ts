// Missions : des routines quotidiennes (« Tour de table », « Vérifier les sauces »…) qui ne sont QUE des rappels.
// Une mission ne se coche pas : aucune case, aucun statut, aucune relance au bout de 5 minutes, aucune ligne dans le bilan de
// fin de service, aucun suivi par caissier. Ce fichier ne dépend que de l'horloge de service (src/lib/service.ts), comme les
// tâches : le planificateur du serveur et l'app utilisent exactement les mêmes calculs.
import { whenText, whoText } from "./describe";
import { MAX_SLOTS, formatTime, serviceConfig, slotInstant, sortKey, teamRange, weekdayIndex, type DayPlan, type ServiceConfig, type Slot, type Team, type TeamPref } from "./service";

export type MissionMode = "times" | "interval";

export type Mission = {
  id: string;
  title: string;
  /** Consignes courtes affichées quand on touche la notification. */
  description?: string;
  /** Jours de SERVICE concernés, 0 = lundi … 6 = dimanche. */
  days: number[];
  team: TeamPref;
  mode: MissionMode;
  /** Mode « horaires fixes » : « HH:MM », une ou plusieurs heures dans la journée. */
  times: string[];
  /** Mode « toutes les X minutes » : intervalle, heure de début et heure de fin. */
  everyMin?: number;
  startTime?: string;
  endTime?: string;
  /** En pause : plus aucun rappel, rien n'est supprimé. */
  paused: boolean;
  isTest?: boolean;
  ownerId?: string;
};

export const MISSION_EVERY = [15, 30, 45, 60] as const;
export const MAX_MISSION_TIMES = 12;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];

/** « 12h » (heure pile) ou « 12h30 » : forme courte pour « de 12h à 18h ». */
export function shortTime(time: string): string {
  const [h = "0", m = "00"] = time.split(":");
  return Number(m) === 0 ? `${Number(h)}h` : `${Number(h)}h${m.padStart(2, "0")}`;
}

/** Équipe réellement de service ce jour-là d'après le planning d'une personne (« J » / « S »), sinon null (repos, planning vide). */
export function teamOfPlan(letter: DayPlan | null): Team | null {
  return letter === "J" ? "jour" : letter === "S" ? "soir" : null;
}

/** La mission tombe-t-elle ce jour de service, pour quelqu'un de cette équipe ? Jamais en pause, jamais un jour de repos. */
export function missionAppliesOn(m: Pick<Mission, "paused" | "days" | "team">, sDate: Date, team: Team | null): boolean {
  if (m.paused || team === null) return false;
  if (!m.days.includes(weekdayIndex(sDate))) return false;
  return m.team === "both" || m.team === team;
}

/** Les « minutes étendues » (≥ 1440 = après minuit) de tous les rappels d'une mission, triés, sans doublon. */
export function missionExts(m: Pick<Mission, "mode" | "times" | "everyMin" | "startTime" | "endTime">, c: ServiceConfig = serviceConfig()): number[] {
  const exts: number[] = [];
  if (m.mode === "times") {
    for (const t of m.times) if (TIME_RE.test(t)) exts.push(sortKey(t, c));
  } else if (m.everyMin && m.startTime && m.endTime && TIME_RE.test(m.startTime) && TIME_RE.test(m.endTime)) {
    const end = sortKey(m.endTime, c);
    for (let e = sortKey(m.startTime, c); e <= end && exts.length < MAX_SLOTS; e += m.everyMin) exts.push(e);
  }
  return [...new Set(exts)].sort((a, b) => a - b);
}

/**
 * Les rappels de la mission pour la journée de service `sDate` d'une personne de l'équipe `team`.
 * On ne garde que ceux qui tombent PENDANT son service (équipe Jour : avant la relève ; équipe Soir : à partir de la relève,
 * jusqu'à la fin du service) : « jamais en dehors de son service ». Après minuit, un rappel appartient à la journée de la veille.
 */
export function missionSlots(m: Mission, sDate: Date, team: Team, handover?: number, c: ServiceConfig = serviceConfig()): Slot[] {
  if (!missionAppliesOn(m, sDate, team)) return [];
  const [from, to] = teamRange(team, handover ?? c.handover, c);
  return missionExts(m, c)
    .filter((ext) => ext >= from && ext <= to)
    .map((ext) => ({ ext, at: slotInstant(sDate, ext, c) }));
}

/** Prochain rappel (strictement après maintenant), ou null s'il n'en reste plus aujourd'hui. */
export function nextMissionSlot(slots: Slot[], nowMs: number): Slot | null {
  return slots.find((s) => s.at.getTime() > nowMs) ?? null;
}

/** Erreur de saisie (message court en français), ou null si la mission est valable. */
export function validateMission(m: Pick<Mission, "title" | "description" | "days" | "mode" | "times" | "everyMin" | "startTime" | "endTime">): string | null {
  if (!m.title.trim()) return "Donne un nom à ta mission.";
  if (m.title.trim().length > 80) return "Le nom est trop long (80 caractères au plus).";
  if ((m.description ?? "").length > 300) return "Les consignes sont trop longues (300 caractères au plus).";
  if (m.days.length === 0) return "Choisis au moins un jour.";
  if (m.mode === "times") {
    if (m.times.length === 0) return "Ajoute au moins un horaire.";
    if (m.times.length > MAX_MISSION_TIMES) return `Pas plus de ${MAX_MISSION_TIMES} horaires.`;
    if (m.times.some((t) => !TIME_RE.test(t))) return "Un horaire est invalide.";
    return null;
  }
  if (!m.everyMin || !Number.isInteger(m.everyMin) || m.everyMin < 5 || m.everyMin > 720) return "Choisis un intervalle entre 5 et 720 minutes.";
  if (!m.startTime || !TIME_RE.test(m.startTime)) return "Choisis l'heure de début des rappels.";
  if (!m.endTime || !TIME_RE.test(m.endTime)) return "Choisis l'heure de fin des rappels.";
  if (sortKey(m.endTime) <= sortKey(m.startTime)) return "L'heure de fin doit être après l'heure de début.";
  return null;
}

/** Avertissement (pas une erreur) : aucun rappel ne tomberait pendant le service de l'équipe choisie. */
export function missionReachWarning(m: Mission, handover?: number, c: ServiceConfig = serviceConfig()): string | null {
  const exts = missionExts(m, c);
  if (exts.length === 0) return null;
  const teams: Team[] = m.team === "both" ? ["jour", "soir"] : [m.team];
  const reach = (t: Team) => {
    const [from, to] = teamRange(t, handover ?? c.handover, c);
    return exts.some((e) => e >= from && e <= to);
  };
  if (teams.some(reach)) return null;
  return m.team === "both"
    ? "Aucun rappel ne tombe pendant un service : personne ne le recevra."
    : `Aucun rappel ne tombe pendant le service de l'équipe ${m.team === "jour" ? "Jour" : "Soir"} : personne ne le recevra.`;
}

/** Les horaires en une ligne : « 12h00 · 15h00 · 20h00 » ou « toutes les 30 min, de 12h à 18h ». */
export function missionScheduleLabel(m: Pick<Mission, "mode" | "times" | "everyMin" | "startTime" | "endTime">): string {
  if (m.mode === "times") return [...m.times].sort((a, b) => sortKey(a) - sortKey(b)).map(formatTime).join(" · ") || "aucun horaire";
  const every = !m.everyMin ? "" : m.everyMin === 60 ? "toutes les heures" : m.everyMin > 60 && m.everyMin % 60 === 0 ? `toutes les ${m.everyMin / 60} h` : `toutes les ${m.everyMin} min`;
  return m.startTime && m.endTime ? `${every}, de ${shortTime(m.startTime)} à ${shortTime(m.endTime)}` : every;
}

/**
 * Aperçu en français dans le formulaire :
 * « Tous les jours, équipe Jour, toutes les 30 min de 12h à 18h. » · « Chaque lundi et jeudi, équipe Soir, à 20h00 et 22h00. »
 */
export function describeMission(m: Pick<Mission, "days" | "team" | "mode" | "times" | "everyMin" | "startTime" | "endTime">): string {
  const head = `${whenText({ days: m.days })}, ${whoText({ team: m.team })}`;
  if (m.mode === "times") {
    const times = [...m.times].sort((a, b) => sortKey(a) - sortKey(b)).map(formatTime);
    if (times.length === 0) return `${head}, aucun horaire choisi.`;
    return `${head}, à ${times.length === 1 ? times[0] : `${times.slice(0, -1).join(", ")} et ${times[times.length - 1]}`}.`;
  }
  if (!m.everyMin) return `${head}, intervalle à choisir.`;
  const every = m.everyMin === 60 ? "toutes les heures" : m.everyMin > 60 && m.everyMin % 60 === 0 ? `toutes les ${m.everyMin / 60} h` : `toutes les ${m.everyMin} min`;
  return `${head}, ${every}${m.startTime && m.endTime ? ` de ${shortTime(m.startTime)} à ${shortTime(m.endTime)}` : ""}.`;
}

/** Texte de la notification d'un rappel de mission (même texte pour le serveur, l'app et le mode test). */
export function buildMissionNotification(m: Pick<Mission, "title" | "description">): { title: string; body: string } {
  return { title: `🔔 ${m.title}`, body: m.description?.trim() ? m.description.trim().slice(0, 120) : "Touche pour voir les consignes." };
}

/** Adresse de la page d'une mission (ce que la notification ouvre), pour une journée de service. */
export const missionUrl = (missionId: string, serviceDate: string) => `/mission/${missionId}?j=${serviceDate}`;

export { ALL_DAYS as ALL_MISSION_DAYS };
