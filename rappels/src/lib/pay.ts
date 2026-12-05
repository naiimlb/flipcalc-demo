// « Ma paie » : calculs en CENTIMES (entiers) et en MINUTES, jamais en flottants. Estimation indicative : ni cotisations,
// ni majorations, ni heures supplémentaires. Les heures se calculent avec le vrai fuseau du resto (été / hiver compris).
import { formatEuro } from "./money";
import { dateKey, minutesToTime, myTeam, parisInstant, parisParts, parseDateKey, serviceConfig, type Planning, type ServiceConfig } from "./service";

export type PayRates = { hourlyCents: number; deliveryCents: number };
/** Prime par livraison : 1,00 € par défaut ; le taux horaire est à renseigner. */
export const DEFAULT_PAY: PayRates = { hourlyCents: 0, deliveryCents: 100 };
export const MAX_SHIFT_MIN = 16 * 60; // jamais plus de 16 h d'un coup
export const MAX_RATE_CENTS = 100_000; // 1 000 €

/** Une saisie d'heures. Le taux et la prime APPLIQUÉS sont figés dessus : changer son taux ne recalcule jamais le passé. */
export type Shift = {
  id: string;
  /** Journée de service = date de DÉBUT (une fin après minuit reste rattachée à cette date). */
  workDate: string;
  startAt: string;
  endAt: string;
  breakMin: number;
  deliveries: number;
  note?: string;
  rateCents: number;
  bonusCents: number;
};
export type Advance = { id: string; date: string; amountCents: number; note?: string };

// ---------- heures ----------
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
export const isTime = (t: string) => TIME_RE.test(t);

/**
 * Début et fin d'une saisie, en instants exacts. Si l'heure de fin est avant (ou égale à) celle de début, la fin est le
 * LENDEMAIN : 18h30 → 02h00 passe minuit, la journée reste celle du début.
 */
export function shiftInstants(workDate: string, start: string, end: string): { startMs: number; endMs: number } | null {
  if (!isTime(start) || !isTime(end) || !/^\d{4}-\d{2}-\d{2}$/.test(workDate)) return null;
  const [y, m, d] = workDate.split("-").map(Number) as [number, number, number];
  const [sh, sm] = start.split(":").map(Number) as [number, number];
  const [eh, em] = end.split(":").map(Number) as [number, number];
  const startMs = parisInstant(y, m, d, sh, sm);
  let endMs = parisInstant(y, m, d, eh, em);
  if (end === start) return { startMs, endMs: startMs }; // durée nulle : refusée par validateShift
  if (endMs < startMs) {
    const next = new Date(Date.UTC(y, m - 1, d + 1));
    endMs = parisInstant(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), eh, em);
  }
  return { startMs, endMs };
}

/** Minutes écoulées entre deux instants (le changement d'heure est dans les instants : 22h → 4h = 5 h la nuit du passage à l'heure d'été). */
export const elapsedMin = (startMs: number, endMs: number) => Math.round((endMs - startMs) / 60_000);

/** Minutes payées = durée − pause non payée. */
export const paidMinutes = (startMs: number, endMs: number, breakMin: number) => elapsedMin(startMs, endMs) - breakMin;

export type ShiftInput = { workDate: string; start: string; end: string; breakMin: number; deliveries: number };

/** Message d'erreur (court, français) ou null si la saisie est valable. */
export function validateShift(i: ShiftInput): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(i.workDate)) return "Choisis une date.";
  if (!isTime(i.start) || !isTime(i.end)) return "Indique l'heure de début et de fin.";
  if (!Number.isInteger(i.breakMin) || i.breakMin < 0) return "La pause doit être un nombre de minutes.";
  if (!Number.isInteger(i.deliveries) || i.deliveries < 0 || i.deliveries > 999) return "Nombre de livraisons invalide.";
  const t = shiftInstants(i.workDate, i.start, i.end);
  if (!t) return "Heures invalides.";
  const elapsed = elapsedMin(t.startMs, t.endMs);
  if (elapsed <= 0) return "L'heure de fin doit être différente du début.";
  if (elapsed > MAX_SHIFT_MIN) return "Une journée ne peut pas dépasser 16 h d'un coup.";
  if (i.breakMin >= elapsed) return "La pause est plus longue que la journée.";
  return null;
}

// ---------- plusieurs plages dans la journée (8h-12h puis 20h-22h) ----------
export type DayRange = { start: string; end: string; deliveries: number; breakMin: number };

/** Date (AAAA-MM-JJ) + n jours. */
function plusDays(date: string, n: number): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return dateKey(new Date(Date.UTC(y, m - 1, d + n)));
}

/**
 * Instants de chaque plage d'une même journée. Une plage dont le début est AVANT celui de la plage précédente est le
 * lendemain (20h → 22h puis 00h → 01h : la deuxième plage est après minuit). La journée (work_date) reste celle du début.
 */
export function rangesInstants(workDate: string, ranges: { start: string; end: string }[]): ({ startMs: number; endMs: number } | null)[] {
  let offset = 0;
  let prev = "";
  return ranges.map((r) => {
    if (prev && isTime(r.start) && r.start < prev) offset = 1;
    if (isTime(r.start)) prev = r.start;
    return /^\d{4}-\d{2}-\d{2}$/.test(workDate) ? shiftInstants(plusDays(workDate, offset), r.start, r.end) : null;
  });
}

/** Première erreur d'une journée à plusieurs plages (message court, « Plage 2 : … »), ou null. Les plages ne doivent pas se chevaucher. */
export function validateRanges(workDate: string, ranges: DayRange[]): string | null {
  if (!ranges.length) return "Ajoute au moins une plage horaire.";
  const inst = rangesInstants(workDate, ranges);
  for (let i = 0; i < ranges.length; i++) {
    const r = ranges[i]!;
    const t = inst[i];
    const prefix = ranges.length > 1 ? `Plage ${i + 1} : ` : "";
    if (!isTime(r.start) || !isTime(r.end) || !t) return `${prefix}indique l'heure de début et de fin.`;
    const shifted = { workDate, start: r.start, end: r.end, breakMin: r.breakMin, deliveries: r.deliveries };
    const problem = validateShift(shifted);
    if (problem) return prefix ? prefix + problem.charAt(0).toLowerCase() + problem.slice(1) : problem;
  }
  for (let i = 0; i < ranges.length; i++) {
    for (let j = i + 1; j < ranges.length; j++) {
      const a = inst[i]!;
      const b = inst[j]!;
      if (a.startMs < b.endMs && b.startMs < a.endMs) return `Les plages ${i + 1} et ${j + 1} se chevauchent.`;
    }
  }
  return null;
}

// ---------- argent ----------
/** Gain d'une saisie = minutes payées × taux (centimes/h) ÷ 60, arrondi UNE SEULE FOIS (au centime le plus proche, 0,5 vers le haut). */
export function gainCents(paidMin: number, rateCents: number): number {
  if (paidMin <= 0 || rateCents <= 0) return 0;
  return Math.floor((2 * paidMin * rateCents + 60) / 120);
}
export const bonusTotalCents = (deliveries: number, bonusCents: number) => deliveries * bonusCents;

export type ShiftCalc = { minutes: number; hoursCents: number; bonusCents: number; totalCents: number };
/** Détail d'une saisie enregistrée : durée payée, gain des heures, prime livraisons, total du jour. */
export function calcShift(s: Pick<Shift, "startAt" | "endAt" | "breakMin" | "deliveries" | "rateCents" | "bonusCents">): ShiftCalc {
  const minutes = paidMinutes(Date.parse(s.startAt), Date.parse(s.endAt), s.breakMin);
  const hoursCents = gainCents(minutes, s.rateCents);
  const bonus = bonusTotalCents(s.deliveries, s.bonusCents);
  return { minutes, hoursCents, bonusCents: bonus, totalCents: hoursCents + bonus };
}

// ---------- chevauchement ----------
/** La première autre saisie qui chevauche [startMs, endMs[ (même jour ou non), ou null. */
export function findOverlap(startMs: number, endMs: number, others: Shift[], exceptId?: string): Shift | null {
  return others.find((o) => o.id !== exceptId && startMs < Date.parse(o.endAt) && Date.parse(o.startAt) < endMs) ?? null;
}

// ---------- mois ----------
export const monthOf = (date: string) => date.slice(0, 7);
export function addMonths(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}
/** Premier et dernier jour du mois civil (« AAAA-MM-JJ »). */
export function monthBounds(month: string): { first: string; last: string } {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return { first: `${month}-01`, last: dateKey(new Date(Date.UTC(y, m, 0))) };
}
export function monthLabel(month: string): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" });
}

export type MonthSummary = {
  minutes: number;
  hoursCents: number;
  deliveries: number;
  bonusCents: number;
  /** Total avant avances = gain des heures + prime livraisons. */
  grossCents: number;
  advancesCents: number;
  /** Reste à toucher = somme des jours − somme des avances (négatif si les avances dépassent le gain). */
  restCents: number;
};
export type DayRow = { date: string; minutes: number; deliveries: number; earnedCents: number; advanceCents: number; shifts: Shift[]; advances: Advance[] };

/** Résumé du mois civil `month` : seules les saisies et avances DE CE MOIS comptent. Chaque saisie garde son propre taux. */
export function summarizeMonth(shifts: Shift[], advances: Advance[], month: string): MonthSummary {
  let minutes = 0, hoursCents = 0, deliveries = 0, bonusCents = 0, advancesCents = 0;
  for (const s of shifts) {
    if (monthOf(s.workDate) !== month) continue;
    const c = calcShift(s);
    minutes += c.minutes;
    hoursCents += c.hoursCents;
    deliveries += s.deliveries;
    bonusCents += c.bonusCents;
  }
  for (const a of advances) if (monthOf(a.date) === month) advancesCents += a.amountCents;
  const grossCents = hoursCents + bonusCents;
  return { minutes, hoursCents, deliveries, bonusCents, grossCents, advancesCents, restCents: grossCents - advancesCents };
}

/** Les jours du mois (le plus récent d'abord), avec leurs saisies et avances. */
export function monthDays(shifts: Shift[], advances: Advance[], month: string): DayRow[] {
  const map = new Map<string, DayRow>();
  const row = (date: string) => {
    let r = map.get(date);
    if (!r) map.set(date, (r = { date, minutes: 0, deliveries: 0, earnedCents: 0, advanceCents: 0, shifts: [], advances: [] }));
    return r;
  };
  for (const s of shifts) {
    if (monthOf(s.workDate) !== month) continue;
    const c = calcShift(s);
    const r = row(s.workDate);
    r.minutes += c.minutes;
    r.deliveries += s.deliveries;
    r.earnedCents += c.totalCents;
    r.shifts.push(s);
  }
  for (const a of advances) {
    if (monthOf(a.date) !== month) continue;
    const r = row(a.date);
    r.advanceCents += a.amountCents;
    r.advances.push(a);
  }
  for (const r of map.values()) r.shifts.sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt));
  return [...map.values()].sort((a, b) => b.date.localeCompare(a.date));
}

// ---------- affichage ----------
/** 450 → « 7 h 30 », 480 → « 8 h », 45 → « 0 h 45 ». */
export function formatHM(min: number): string {
  const sign = min < 0 ? "−" : "";
  const m = Math.abs(min);
  const h = Math.floor(m / 60);
  const r = m % 60;
  return `${sign}${h} h${r ? ` ${String(r).padStart(2, "0")}` : ""}`;
}
/** Heure de Paris d'un instant ISO : « 18h30 ». */
export function formatClock(iso: string): string {
  const p = parisParts(Date.parse(iso));
  return `${String(p.h).padStart(2, "0")}h${String(p.min).padStart(2, "0")}`;
}
/** « lun. 30 nov. » */
export function formatDayShort(date: string): string {
  return parseDateKey(date).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}
/** Taux saisi (« 12,50 ») → centimes (entiers), ou null. */
export function parseEuroInput(raw: string, maxCents = MAX_RATE_CENTS): number | null {
  const s = raw.trim().replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const [int, dec = ""] = s.split(".") as [string, string?];
  const cents = Number(int) * 100 + Number((dec ?? "").padEnd(2, "0"));
  return cents <= maxCents ? cents : null;
}
/** Centimes → texte de saisie (« 12,50 »), vide si 0. */
export const euroInputText = (cents: number): string => (cents > 0 ? (cents / 100).toFixed(2).replace(".", ",").replace(/,00$/, "") : "");

/** Heures proposées d'après MON planning du jour : Jour ouverture → relève ; Soir relève → fin du service. Toujours modifiables. */
export function planningTimes(planning: Planning, workDate: string, handoverMin: number, c: ServiceConfig = serviceConfig()): { start: string; end: string } | null {
  const team = myTeam(planning, parseDateKey(workDate));
  if (team === "jour") return { start: minutesToTime(c.open), end: minutesToTime(handoverMin) };
  if (team === "soir") return { start: minutesToTime(handoverMin), end: minutesToTime(c.end) };
  return null;
}

/** Texte du récapitulatif du mois, prêt à copier. Aucune information sur les autres personnes. */
export function recapText(month: string, shifts: Shift[], advances: Advance[], rates: PayRates): string {
  const sum = summarizeMonth(shifts, advances, month);
  const days = monthDays(shifts, advances, month).slice().reverse(); // du 1er au dernier jour
  const lines = [`Ma paie — ${monthLabel(month)}`, ""];
  for (const d of days) {
    const parts: string[] = [];
    if (d.shifts.length) parts.push(`${formatHM(d.minutes)}`, `${d.deliveries} livraison${d.deliveries > 1 ? "s" : ""}`, formatEuro(d.earnedCents));
    if (d.advanceCents) parts.push(`avance ${formatEuro(d.advanceCents)}`);
    lines.push(`${formatDayShort(d.date)} : ${parts.join(" · ")}`);
  }
  if (days.length) lines.push("");
  lines.push(
    `Jours saisis : ${days.filter((d) => d.shifts.length).length}`,
    `Heures : ${formatHM(sum.minutes)} → ${formatEuro(sum.hoursCents)}${rates.hourlyCents ? ` (taux actuel ${formatEuro(rates.hourlyCents)}/h)` : ""}`,
    `Livraisons : ${sum.deliveries} → ${formatEuro(sum.bonusCents)}`,
    `Total avant avances : ${formatEuro(sum.grossCents)}`,
    `Avances : ${formatEuro(sum.advancesCents)}`,
    sum.restCents < 0 ? `Reste à toucher : ${formatEuro(sum.restCents)} (avances supérieures au gain du mois)` : `Reste à toucher : ${formatEuro(sum.restCents)}`,
    "",
    "Estimation indicative, ce n'est pas une fiche de paie.",
  );
  return lines.join("\n");
}

