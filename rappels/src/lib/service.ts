import type { Task } from "./types";

// ---------------------------------------------------------------------------------------------
// Journée de service : ses horaires viennent de la FICHE DU RESTO (fuseau, ouverture, fin, premières tâches, relève).
// Si la fin est avant l'ouverture (ex. 11h → 2h), le service passe minuit : une heure avant la fin appartient à la
// journée de service de la VEILLE. Tous les calculs se font à l'heure du resto, quel que soit le fuseau du téléphone,
// et gèrent le passage heure d'été / heure d'hiver.
// Côté app : le resto actif est posé une fois (setServiceConfig). Côté serveur (plusieurs restos) : chaque calcul reçoit
// la configuration de SON resto en dernier paramètre.
// ---------------------------------------------------------------------------------------------
export type ServiceConfig = {
  /** Fuseau horaire (IANA), ex. « Europe/Paris ». */
  tz: string;
  /** Ouverture au public, en minutes depuis minuit. */
  open: number;
  /** Fin de la journée de service (avant l'ouverture = le lendemain, ex. 120 = 02h00). */
  end: number;
  /** Plus tôt possible pour une tâche (ouverture de caisse avant d'ouvrir). */
  prep: number;
  /** Relève équipe Jour → équipe Soir. */
  handover: number;
};
/** Horaires par défaut : ceux de #hb (11h → 2h, premières tâches à 10h30, relève 18h30, heure de Paris). */
export const DEFAULT_SERVICE: ServiceConfig = { tz: "Europe/Paris", open: 660, end: 120, prep: 630, handover: 1110 };

const validTz = (tz: unknown): tz is string => {
  if (typeof tz !== "string" || !tz) return false;
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};
const minuteOfDay = (v: unknown, d: number) => (Number.isInteger(v) && (v as number) >= 0 && (v as number) < 1440 ? (v as number) : d);
/** Configuration propre : toute valeur absente ou invalide reprend la valeur par défaut (jamais de calcul faux). */
export function normalizeServiceConfig(raw: Partial<Record<keyof ServiceConfig, unknown>> | null | undefined): ServiceConfig {
  const r = raw ?? {};
  const c: ServiceConfig = {
    tz: validTz(r.tz) ? r.tz : DEFAULT_SERVICE.tz,
    open: minuteOfDay(r.open, DEFAULT_SERVICE.open),
    end: minuteOfDay(r.end, DEFAULT_SERVICE.end),
    prep: minuteOfDay(r.prep, DEFAULT_SERVICE.prep),
    handover: minuteOfDay(r.handover, DEFAULT_SERVICE.handover),
  };
  if (c.prep > c.open) c.prep = c.open; // les premières tâches ne peuvent pas être après l'ouverture
  const endX = c.end < c.open ? c.end + 1440 : c.end;
  if (c.handover <= c.open || c.handover >= endX) c.handover = Math.round((c.open + endX) / 2 / 15) * 15; // relève au milieu du service
  return c;
}

let active: ServiceConfig = DEFAULT_SERVICE;
/** Le resto actif (app) : ses horaires servent à tous les calculs qui ne précisent pas de resto. */
export function setServiceConfig(c: Partial<Record<keyof ServiceConfig, unknown>> | null | undefined) {
  active = normalizeServiceConfig(c);
}
export const serviceConfig = (): ServiceConfig => active;

/** Le service passe-t-il minuit ? (fin avant l'ouverture) */
export const crossesMidnight = (c: ServiceConfig = active) => c.end < c.open;
/** Fin du service en « minutes étendues » (après minuit = + 24 h). */
export const serviceEndExt = (c: ServiceConfig = active) => (crossesMidnight(c) ? c.end + 1440 : c.end);

// (anciens noms, gardés pour les écrans qui affichent les horaires de #hb par défaut)
export const TZ = DEFAULT_SERVICE.tz;
export const SERVICE_OPEN = DEFAULT_SERVICE.open;
export const SERVICE_END = DEFAULT_SERVICE.end;
export const PREP_START = DEFAULT_SERVICE.prep;
export type Handover = number;
export const DEFAULT_HANDOVER: Handover = DEFAULT_SERVICE.handover;
/** Relèves proposées : toutes les demi-heures, au moins 2 h après l'ouverture et 2 h avant la fin. */
export function handoverChoices(c: ServiceConfig = active): number[] {
  const out: number[] = [];
  const endX = serviceEndExt(c);
  for (let m = Math.ceil((c.open + 120) / 30) * 30; m <= Math.min(endX - 120, 1410); m += 30) out.push(m);
  if (!out.includes(c.handover)) out.push(c.handover);
  return out.sort((a, b) => a - b);
}
/** Heure courte : 660 → « 11h », 1110 → « 18h30 ». */
export const shortHour = (min: number): string => {
  const m = ((min % 1440) + 1440) % 1440;
  return m % 60 === 0 ? `${Math.floor(m / 60)}h` : `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}`;
};
/** « 11h → 2h » */
export function serviceHoursLabel(c: ServiceConfig = active): string {
  return `${shortHour(c.open)} → ${shortHour(c.end)}`;
}
/** Heure proposée par défaut dans un formulaire : X minutes après l'ouverture, jamais après la fin (#hb : +60 → 12:00, +420 → 18:00). */
export function suggestTime(afterOpen: number, c: ServiceConfig = active): string {
  const ext = Math.min(c.open + afterOpen, serviceEndExt(c) - 5);
  const m = ((ext % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}
/** Heures proposées dans les listes : des premières tâches jusqu'à la dernière heure du service (#hb : 10 h … 23 h, 0 h, 1 h). */
export function serviceHourList(c: ServiceConfig = active): number[] {
  const out: number[] = [];
  for (let h = Math.floor(c.prep / 60); h * 60 < serviceEndExt(c) && out.length < 24; h++) out.push(h % 24);
  return out;
}

export type Team = "jour" | "soir";
export type TeamPref = Team | "both";
/** Planning d'une journée : J = équipe Jour, S = équipe Soir, R = repos, - = pas indiqué. */
export type DayPlan = "J" | "S" | "R" | "-";
/** Équipe d'un jour précis dans le planning d'un caissier : Jour, Soir ou Repos. */
export type PlanLetter = "J" | "S" | "R";
/**
 * Planning d'un caissier : une semaine type (7 lettres lundi → dimanche) + des exceptions pour des jours précis
 * (clé « AAAA-MM-JJ »). L'exception du jour passe avant la semaine type.
 */
export type Planning = { week: string | null; days: Record<string, PlanLetter> };
export const isPlanLetter = (c: unknown): c is PlanLetter => c === "J" || c === "S" || c === "R";
export const TEAM_LABEL: Record<TeamPref, string> = { jour: "Équipe jour", soir: "Équipe soir", both: "Les deux" };

export const DAY_LETTERS = ["L", "M", "M", "J", "V", "S", "D"];
export const DAY_SHORT = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];
export const DAY_LONG = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"];

// ----- heure locale du resto (« paris… » : historiquement Paris ; le fuseau est celui du resto) -----
const fmts = new Map<string, Intl.DateTimeFormat>();
const fmtOf = (tz: string) => {
  let f = fmts.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-GB", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    fmts.set(tz, f);
  }
  return f;
};

export function parisParts(ms: number, tz: string = active.tz): { y: number; m: number; d: number; h: number; min: number } {
  const get: Record<string, number> = {};
  for (const p of fmtOf(tz).formatToParts(new Date(ms))) if (p.type !== "literal") get[p.type] = Number(p.value);
  return { y: get.year ?? 1970, m: get.month ?? 1, d: get.day ?? 1, h: get.hour ?? 0, min: get.minute ?? 0 };
}

/** Écart (ms) entre l'heure de Paris et UTC à cet instant : +1 h l'hiver, +2 h l'été. */
function parisOffsetMs(ms: number, tz: string): number {
  const t = Math.floor(ms / 60_000) * 60_000;
  const p = parisParts(t, tz);
  return Date.UTC(p.y, p.m - 1, p.d, p.h, p.min) - t;
}

/** Instant (ms) correspondant à une heure « murale » de Paris. */
export function parisInstant(y: number, m: number, d: number, h: number, min: number, tz: string = active.tz): number {
  const guess = Date.UTC(y, m - 1, d, h, min);
  return guess - parisOffsetMs(guess - parisOffsetMs(guess, tz), tz);
}

/** Minutes écoulées depuis minuit, à Paris. */
export function parisMinutes(now: Date, tz: string = active.tz): number {
  const p = parisParts(now.getTime(), tz);
  return p.h * 60 + p.min;
}

// ----- dates calendaires : un Date à minuit UTC représente un jour (sans notion de fuseau) -----
export function dateKey(d: Date): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

/** "2026-11-23" → jour calendaire. */
export function parseDateKey(key: string): Date {
  const [y = 1970, m = 1, d = 1] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

/** 0 = lundi … 6 = dimanche. */
export function weekdayIndex(d: Date): number {
  return (d.getUTCDay() + 6) % 7;
}

export function addDays(d: Date, n: number): Date {
  return new Date(d.getTime() + n * 86_400_000);
}

// ----- heures de tâche -----
export function toMinutes(time: string): number {
  const [h = "0", m = "0"] = time.split(":");
  return Number(h) * 60 + Number(m);
}

/** Après minuit (donc le lendemain du jour de service). */
export function isAfterMidnight(time: string, c: ServiceConfig = active): boolean {
  return crossesMidnight(c) && toMinutes(time) < c.end;
}

/** Clé de tri : 10h30 → 23h59 puis 00h00 → 01h55 (après minuit = + 24 h). */
export function sortKey(time: string, c: ServiceConfig = active): number {
  const m = toMinutes(time);
  return isAfterMidnight(time, c) ? m + 24 * 60 : m;
}

/** Ce qu'on affiche à la place de l'heure d'une tâche : « 12h00 », ou « Dans la journée » quand elle n'a pas d'heure précise. */
export const timeLabel = (t: Pick<Task, "time" | "noTime">) => (t.noTime ? "Dans la journée" : formatTime(t.time));

export function formatTime(time: string): string {
  const [h = "0", m = "00"] = time.split(":");
  return `${h.padStart(2, "0")}h${m.padStart(2, "0")}`;
}

export function formatMinutes(min: number): string {
  const m = ((min % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}h${String(m % 60).padStart(2, "0")}`;
}

export function minutesToTime(min: number): string {
  const m = ((min % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/**
 * Jour calendaire de la journée de service en cours. À 01h30 un mardi, on est encore dans la journée du lundi.
 * Entre 02h et 11h, on renvoie la journée du jour qui commence.
 */
export function serviceDate(now: Date, c: ServiceConfig = active): Date {
  const p = parisParts(now.getTime(), c.tz);
  const base = new Date(Date.UTC(p.y, p.m - 1, p.d));
  return crossesMidnight(c) && p.h * 60 + p.min < c.end ? addDays(base, -1) : base;
}

/** Vrai pendant 11h → 2h. */
export function isServiceLive(now: Date, c: ServiceConfig = active): boolean {
  const m = parisMinutes(now, c.tz);
  return crossesMidnight(c) ? m >= c.open || m < c.end : m >= c.open && m < c.end;
}

/** Instant réel où la tâche tombe pour la journée de service qui démarre le jour `sDate`. */
export function occurrenceAt(task: Pick<Task, "time">, sDate: Date, c: ServiceConfig = active): Date {
  const m = toMinutes(task.time);
  const day = addDays(sDate, isAfterMidnight(task.time, c) ? 1 : 0);
  return new Date(parisInstant(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), Math.floor(m / 60), m % 60, c.tz));
}

// ----- équipes -----
/** Équipe de travail ce jour-là d'après le planning (null si non indiqué). */
export function dayPlanFor(schedule: string | Planning | null, sDate: Date): DayPlan | null {
  const planning = schedule !== null && typeof schedule === "object" ? schedule : null;
  const exception = planning?.days[dateKey(sDate)];
  if (isPlanLetter(exception)) return exception;
  const week = planning ? planning.week : (schedule as string | null);
  if (!week || week.length !== 7) return null;
  const c = week[weekdayIndex(sDate)];
  return isPlanLetter(c) ? c : null;
}

/** Cette équipe travaille-t-elle quelque part dans mon planning ? (sert à savoir si une tâche d'équipe me concerne un jour) */
export function worksInTeam(planning: Planning, team: TeamPref): boolean {
  const letters = new Set<string>([...(planning.week ?? "").split(""), ...Object.values(planning.days)]);
  return team === "both" ? letters.has("J") || letters.has("S") : letters.has(team === "jour" ? "J" : "S");
}

/** Plage horaire (en clés de tri, bornes incluses) d'une équipe. */
export function teamRange(team: TeamPref, handover: number, c: ServiceConfig = active): [number, number] {
  const end = serviceEndExt(c) - 1;
  if (team === "jour") return [c.prep, handover];
  if (team === "soir") return [handover, end];
  return [c.prep, end];
}

export function isOutsideTeamRange(time: string, team: TeamPref, handover: number, c: ServiceConfig = active): boolean {
  const [from, to] = teamRange(team, handover, c);
  const k = sortKey(time, c);
  return k < from || k > to;
}

/** Heure hors des horaires du restaurant (entre la fin du service et les premières tâches) : anciennes tâches à revoir. */
export function isOutsideService(time: string, c: ServiceConfig = active): boolean {
  const m = toMinutes(time);
  return crossesMidnight(c) ? m >= c.end && m < c.prep : m >= c.end || m < c.prep;
}

/** Clé de tri d'une tâche dans la journée : celles qui ont une heure d'abord, puis « Dans la journée ». */
export const planSortKey = (t: Pick<Task, "time" | "noTime">, c: ServiceConfig = active) => (t.noTime ? 100_000 : sortKey(t.time, c));

export type PlannedTask = {
  task: Task;
  at: Date;
  /** Clé de suivi (fait / notifié) : une par tâche et par journée de service. */
  key: string;
  afterMidnight: boolean;
};

/**
 * Toutes les tâches d'une journée de service, triées dans l'ordre de la journée (sans filtre d'équipe).
 * `transferIn` : clés « tâche@journée » des tâches qu'un collègue m'a transmises ET que j'ai acceptées.
 */
export function planForService(tasks: Task[], sDate: Date, transferIn?: ReadonlySet<string>, c: ServiceConfig = active): PlannedTask[] {
  const dow = weekdayIndex(sDate);
  const key = dateKey(sDate);
  return tasks
    .filter((t) => {
      if (t.paused || t.archived) return false;
      // Tâche transmise et acceptée pour CETTE journée : elle existe pour moi ce jour-là, quelle que soit mon équipe.
      if (transferIn?.has(`${t.id}@${key}`)) return true;
      // Visible seulement parce qu'on me l'a transmise : pas ses jours habituels.
      if (t.transferOnly) return false;
      return t.date ? t.date === key : t.days.includes(dow);
    })
    .map((task) => ({
      task,
      at: occurrenceAt(task, sDate, c),
      key: `${task.id}@${key}`,
      afterMidnight: !task.noTime && isAfterMidnight(task.time, c),
    }))
    .sort((a, b) => planSortKey(a.task, c) - planSortKey(b.task, c) || a.task.title.localeCompare(b.task.title, "fr"));
}

/**
 * Tâches qu'un caissier reçoit ce jour-là : celles de SON équipe d'après SON planning (exception du jour, sinon semaine type).
 * Planning non rempli : AUCUNE tâche. Jour de repos : aucune (sauf une tâche qu'un collègue lui a transmise et qu'il a acceptée).
 */
export function visiblePlan(tasks: Task[], sDate: Date, schedule: string | Planning | null, transferIn?: ReadonlySet<string>, c: ServiceConfig = active): PlannedTask[] {
  const plan = planForService(tasks, sDate, transferIn, c);
  const dp = dayPlanFor(schedule, sDate);
  const team: Team | null = dp === "J" ? "jour" : dp === "S" ? "soir" : null;
  return plan.filter((p) => transferIn?.has(p.key) === true || (team !== null && (p.task.team === "both" || p.task.team === team)));
}

// ----- fin d'équipe, prochaine équipe -----
/** Fin de l'équipe en « minutes étendues » : relève pour l'équipe Jour, 2h du matin (1560) pour l'équipe Soir. */
export function teamEndExt(team: Team, handover: number, c: ServiceConfig = active): number {
  return team === "jour" ? handover : serviceEndExt(c);
}

/** Équipe de ce jour d'après mon planning (null : repos ou pas indiqué). */
export function myTeam(schedule: string | Planning | null, sDate: Date): Team | null {
  const dp = dayPlanFor(schedule, sDate);
  return dp === "J" ? "jour" : dp === "S" ? "soir" : null;
}

/**
 * Prochain jour de travail APRÈS `from` (exclu) d'après mon planning : exception du jour, sinon semaine type.
 * null si rien n'est prévu dans les `maxDays` jours suivants (ou planning vide).
 */
export function nextWorkDay(planning: Planning, from: Date, maxDays = 28): { date: Date; team: Team } | null {
  for (let i = 1; i <= maxDays; i++) {
    const d = addDays(from, i);
    const t = myTeam(planning, d);
    if (t) return { date: d, team: t };
  }
  return null;
}

/** Instant de la fin de l'équipe pour la journée de service `sDate`. */
export function teamEndAt(team: Team, handover: number, sDate: Date, c: ServiceConfig = active): Date {
  return slotInstant(sDate, teamEndExt(team, handover, c), c);
}

/** Prochaine équipe : Jour → équipe Soir du même jour ; Soir → équipe Jour du lendemain (11h). */
export function nextShift(team: Team, sDate: Date): { team: Team; date: Date } {
  return team === "jour" ? { team: "soir", date: sDate } : { team: "jour", date: addDays(sDate, 1) };
}

/** Début de l'équipe (11h pour le Jour, la relève pour le Soir), en minutes étendues. */
export function teamStartExt(team: Team, handover: number, c: ServiceConfig = active): number {
  return team === "jour" ? c.open : handover;
}

/** Mode « un seul s'en occupe » : le collègue qui l'a prise (pas moi), sinon null. */
export function claimedByOther<C extends { userId: string }>(claims: Record<string, C> | undefined, key: string, uid: string): C | null {
  const c = claims?.[key];
  return c && c.userId !== uid ? c : null;
}

/** Instant du premier rappel (heure de la tâche moins l'avance choisie). */
export function reminderAt(p: PlannedTask): Date {
  return new Date(p.at.getTime() - p.task.remind * 60_000);
}

// ----- fréquence des rappels -----
export const MAX_SLOTS = 200; // garde-fou : jamais plus de 200 rappels pour une tâche et une journée

/** Instant d'une heure exprimée en « minutes étendues » (≥ 1440 = après minuit, donc le lendemain du jour de service). */
export function slotInstant(sDate: Date, ext: number, c: ServiceConfig = active): Date {
  const day = addDays(sDate, Math.floor(ext / 1440));
  const m = ((ext % 1440) + 1440) % 1440;
  return new Date(parisInstant(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), Math.floor(m / 60), m % 60, c.tz));
}

export type Slot = { at: Date; ext: number };
/** Contexte d'un caissier : son équipe ce jour-là (pour « Dans la journée » et pour les rappels sans heure de fin) et la relève. */
export type SlotCtx = { team?: Team | null; handover?: number; svc?: ServiceConfig };

/** Début des rappels d'une tâche sans heure : l'heure choisie, sinon le début de service du caissier (11h, ou la relève pour le Soir). */
function noTimeStartExt(task: Task, ctx?: SlotCtx): number {
  const c = ctx?.svc ?? active;
  if (task.remindFrom) return sortKey(task.remindFrom, c);
  const team: Team = ctx?.team ?? (task.team === "soir" ? "soir" : "jour");
  return teamStartExt(team, ctx?.handover ?? c.handover, c);
}

/** Dernière minute possible d'un rappel sans heure de fin : la fin de l'équipe (relève pour le Jour, 2h pour le Soir). */
function openEndExt(task: Task, ctx?: SlotCtx): number {
  const c = ctx?.svc ?? active;
  const team: Team = ctx?.team ?? (task.team === "jour" ? "jour" : "soir");
  return teamEndExt(team, ctx?.handover ?? c.handover, c);
}

/**
 * Tous les rappels d'une tâche pour la journée de service `sDate` : le premier à (heure − avance) — ou, pour une tâche
 * « Dans la journée », à l'heure de début choisie ou au début de service du caissier — puis toutes les `repeatEvery`
 * minutes jusqu'à l'heure de fin (sans heure de fin : jusqu'à la fin de l'équipe), au plus `maxReminders` rappels.
 * Les répétitions peuvent passer minuit. Calcul à l'heure de Paris : les créneaux de 11h à 2h ne croisent jamais le changement d'heure.
 */
export function notificationSlots(task: Task, sDate: Date, ctx?: SlotCtx): Slot[] {
  const c = ctx?.svc ?? active;
  const first = task.noTime ? noTimeStartExt(task, ctx) : sortKey(task.time, c) - task.remind;
  const exts = [first];
  if (task.repeatEvery && task.repeatEvery >= 5) {
    const end = task.endTime ? sortKey(task.endTime, c) : openEndExt(task, ctx);
    for (let m = first + task.repeatEvery; m <= end && exts.length < MAX_SLOTS; m += task.repeatEvery) exts.push(m);
  }
  const capped = task.maxReminders && task.maxReminders > 0 ? exts.slice(0, task.maxReminders) : exts;
  return capped.map((ext) => ({ ext, at: slotInstant(sDate, ext, c) }));
}

/** Erreur de saisie de la fréquence (null si tout va bien). */
export function validateFrequency(task: Pick<Task, "time" | "noTime" | "remindFrom" | "repeatEvery" | "endTime" | "maxReminders">): string | null {
  if (task.maxReminders !== undefined && (!Number.isInteger(task.maxReminders) || task.maxReminders < 1 || task.maxReminders > 100)) return "Le nombre maximum de rappels va de 1 à 100.";
  if (!task.repeatEvery) return null;
  if (!Number.isInteger(task.repeatEvery) || task.repeatEvery < 5 || task.repeatEvery > 720) return "Choisis un intervalle entre 5 et 720 minutes.";
  if (task.endTime) {
    const start = task.noTime ? (task.remindFrom ? sortKey(task.remindFrom) : null) : sortKey(task.time);
    if (start !== null && sortKey(task.endTime) <= start) return task.noTime ? "L'heure de fin doit être après le début des rappels." : "L'heure de fin doit être après l'heure de début.";
  }
  return null;
}

function everyLabel(min: number): string {
  if (min === 60) return "toutes les heures";
  if (min > 60 && min % 60 === 0) return `toutes les ${min / 60} h`;
  return `toutes les ${min} min`;
}

/** Résumé en français affiché dans le formulaire : « Tu seras notifié toutes les 30 min, de 11h00 à 18h00… ». */
export function describeFrequency(task: Task): string {
  const lead = task.remind > 0 && !task.noTime ? ` (premier rappel ${task.remind} min avant)` : "";
  if (!task.repeatEvery) {
    if (task.noTime) return task.remindFrom ? `Tu seras notifié une seule fois, à ${formatTime(task.remindFrom)}.` : "Tu seras notifié une seule fois, au début de ton service.";
    return task.remind > 0
      ? `Tu seras notifié une seule fois, ${task.remind} min avant (à ${formatMinutes(sortKey(task.time) - task.remind)}).`
      : `Tu seras notifié une seule fois, à ${formatTime(task.time)}.`;
  }
  const n = notificationSlots(task, new Date(Date.UTC(2026, 0, 5))).length;
  const stop = task.untilDone ? ", jusqu'à ce que tu coches la tâche" : "";
  const from = task.noTime ? (task.remindFrom ? ` à partir de ${formatTime(task.remindFrom)}` : " dès le début de ton service") : `, de ${formatTime(task.time)}`;
  const to = task.endTime ? ` ${task.noTime ? "jusqu'à" : "à"} ${formatTime(task.endTime)}` : "";
  const max = task.maxReminders ? `, ${task.maxReminders} rappel${task.maxReminders > 1 ? "s" : ""} au maximum` : "";
  return `Tu seras notifié ${everyLabel(task.repeatEvery)}${from}${to}${lead}${max}${task.endTime || task.maxReminders ? ` : ${n} rappel${n > 1 ? "s" : ""} au plus` : ""}${stop}.`;
}

/** Libellé court de la fréquence (listes). */
export function frequencyLabel(task: Task): string {
  if (task.repeatEvery) return task.endTime ? `${everyLabel(task.repeatEvery)} jusqu'à ${formatTime(task.endTime)}` : everyLabel(task.repeatEvery);
  if (task.noTime) return task.remindFrom ? `à ${formatTime(task.remindFrom)}` : "au début du service";
  return task.remind > 0 ? `${task.remind} min avant` : "à l'heure";
}

export function formatDuration(ms: number): string {
  const min = Math.max(1, Math.round(ms / 60_000));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const r = min % 60;
  return r === 0 ? `${h} h` : `${h} h ${String(r).padStart(2, "0")}`;
}

export function reminderLabel(remind: number): string {
  return remind === 0 ? "À l'heure" : `${remind} min avant`;
}

export function formatServiceDate(sDate: Date): string {
  return `${DAY_LONG[weekdayIndex(sDate)]} ${sDate.getUTCDate()} ${sDate.toLocaleDateString("fr-FR", { month: "long", timeZone: "UTC" })}`;
}
