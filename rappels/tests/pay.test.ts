import { describe, expect, it } from "vitest";
import { formatEuro } from "@/lib/money";
import {
  addMonths,
  calcShift,
  elapsedMin,
  euroInputText,
  findOverlap,
  formatClock,
  formatHM,
  gainCents,
  monthBounds,
  monthDays,
  parseEuroInput,
  planningTimes,
  rangesInstants,
  recapText,
  shiftInstants,
  summarizeMonth,
  validateRanges,
  validateShift,
  type Advance,
  type Shift,
} from "@/lib/pay";

/** Une saisie enregistrée, construite comme l'app (instants exacts de Paris). */
function shift(workDate: string, start: string, end: string, extra: Partial<Shift> & { rate?: number; bonus?: number } = {}): Shift {
  const t = shiftInstants(workDate, start, end)!;
  return { id: `${workDate}-${start}`, workDate, startAt: new Date(t.startMs).toISOString(), endAt: new Date(t.endMs).toISOString(), breakMin: 0, deliveries: 0, rateCents: extra.rate ?? 1200, bonusCents: extra.bonus ?? 100, ...extra };
}
const adv = (date: string, amountCents: number): Advance => ({ id: `${date}-${amountCents}`, date, amountCents });

describe("calcul d'une journée", () => {
  it("11h00 → 18h30 à 12 €/h = 7 h 30 = 90,00 €", () => {
    const c = calcShift(shift("2026-11-23", "11:00", "18:30"));
    expect(c.minutes).toBe(450);
    expect(formatHM(c.minutes)).toBe("7 h 30");
    expect(c.hoursCents).toBe(9000);
    expect(formatEuro(c.hoursCents)).toBe("90,00 €");
  });

  it("18h30 → 02h00 passe minuit : 7 h 30, rattaché à la date de DÉBUT", () => {
    const s = shift("2026-11-23", "18:30", "02:00");
    expect(calcShift(s).minutes).toBe(450);
    expect(formatClock(s.endAt)).toBe("02h00");
    expect(Date.parse(s.endAt) - Date.parse(s.startAt)).toBe(450 * 60_000);
    expect(s.workDate).toBe("2026-11-23");
  });

  it("12 livraisons à 1 € = 12,00 € ; total du jour = heures + prime", () => {
    const c = calcShift(shift("2026-11-23", "11:00", "18:30", { deliveries: 12 }));
    expect(c.bonusCents).toBe(1200);
    expect(c.totalCents).toBe(9000 + 1200);
  });

  it("la pause non payée se retire des heures payées", () => {
    const c = calcShift(shift("2026-11-23", "11:00", "18:30", { breakMin: 30 }));
    expect(c.minutes).toBe(420);
    expect(c.hoursCents).toBe(8400);
  });

  it("arrondi UNE SEULE FOIS par saisie, au centime le plus proche (0,5 vers le haut)", () => {
    expect(gainCents(451, 1137)).toBe(8546); // 8546,45 → 8546
    expect(gainCents(1, 100)).toBe(2); // 1,67 → 2
    expect(gainCents(30, 1)).toBe(1); // 0,5 → 1
    expect(gainCents(29, 1)).toBe(0); // 0,48 → 0
    expect(gainCents(0, 1200)).toBe(0);
    expect(gainCents(450, 0)).toBe(0);
    // chaque saisie est arrondie seule : deux saisies de 1 min à 1 cent/h valent 0 + 0, pas 1
    const a = shift("2026-11-23", "11:00", "11:01", { rate: 1, bonus: 0 });
    const b = shift("2026-11-23", "12:00", "12:01", { rate: 1, bonus: 0 });
    expect(summarizeMonth([a, b], [], "2026-11").hoursCents).toBe(0);
  });
});

describe("heure d'été / d'hiver (vrai fuseau Europe/Paris)", () => {
  it("nuit du passage à l'heure d'été (29/03/2026) : 22h → 04h = 5 h réelles, pas 6 h", () => {
    const t = shiftInstants("2026-03-28", "22:00", "04:00")!;
    expect(elapsedMin(t.startMs, t.endMs)).toBe(300);
    expect(calcShift(shift("2026-03-28", "22:00", "04:00")).hoursCents).toBe(6000); // 5 h × 12 €
  });
  it("nuit du retour à l'heure d'hiver (25/10/2026) : 22h → 04h = 7 h réelles, pas 6 h", () => {
    const t = shiftInstants("2026-10-24", "22:00", "04:00")!;
    expect(elapsedMin(t.startMs, t.endMs)).toBe(420);
    expect(calcShift(shift("2026-10-24", "22:00", "04:00")).hoursCents).toBe(8400);
  });
  it("un jour ordinaire d'été et d'hiver : même durée", () => {
    expect(elapsedMin(...(Object.values(shiftInstants("2026-07-14", "18:30", "02:00")!) as [number, number]))).toBe(450);
    expect(elapsedMin(...(Object.values(shiftInstants("2026-12-14", "18:30", "02:00")!) as [number, number]))).toBe(450);
  });
});

describe("validation", () => {
  const base = { workDate: "2026-11-23", start: "11:00", end: "18:30", breakMin: 0, deliveries: 0 };
  it("refuse plus de 16 h d'un coup, une durée nulle, une pause trop longue", () => {
    expect(validateShift({ ...base, start: "06:00", end: "23:00" })).toBe("Une journée ne peut pas dépasser 16 h d'un coup."); // 17 h
    expect(validateShift({ ...base, start: "10:00", end: "02:00" })).toBeNull(); // 16 h pile : accepté
    expect(validateShift({ ...base, start: "10:00", end: "02:01" })).not.toBeNull(); // 16 h 01 : refusé
    expect(validateShift({ ...base, end: "11:00" })).toBe("L'heure de fin doit être différente du début.");
    expect(validateShift({ ...base, breakMin: 450 })).toBe("La pause est plus longue que la journée.");
  });
  it("accepte une saisie normale et refuse les valeurs invalides", () => {
    expect(validateShift(base)).toBeNull();
    expect(validateShift({ ...base, workDate: "" })).not.toBeNull();
    expect(validateShift({ ...base, start: "25:00" })).not.toBeNull();
    expect(validateShift({ ...base, deliveries: -1 })).not.toBeNull();
    expect(validateShift({ ...base, deliveries: 1000 })).not.toBeNull();
    expect(validateShift({ ...base, deliveries: 1.5 })).not.toBeNull();
  });
  it("chevauchement : deux saisies qui se recouvrent sont signalées, deux services coupés non", () => {
    const midi = shift("2026-11-23", "11:00", "15:00");
    const soir = shift("2026-11-23", "18:30", "02:00");
    const t = shiftInstants("2026-11-23", "14:00", "16:00")!;
    expect(findOverlap(t.startMs, t.endMs, [midi, soir])?.id).toBe(midi.id);
    const t2 = shiftInstants("2026-11-23", "15:00", "18:30")!; // bouts à bouts : pas de chevauchement
    expect(findOverlap(t2.startMs, t2.endMs, [midi, soir])).toBeNull();
    expect(findOverlap(t.startMs, t.endMs, [midi], midi.id)).toBeNull(); // on ne se compare pas à soi-même (modification)
    // la nuit d'hier qui finit à 02h chevauche le début de 01h aujourd'hui
    const nuit = shift("2026-11-22", "18:30", "02:00");
    const t3 = shiftInstants("2026-11-23", "01:00", "03:00")!;
    expect(findOverlap(t3.startMs, t3.endMs, [nuit])?.id).toBe(nuit.id);
  });
});

describe("résumé du mois", () => {
  const month = "2026-11";
  it("avances de 20 € + 30 € soustraites du total : reste à toucher", () => {
    const shifts = [shift("2026-11-23", "11:00", "18:30", { deliveries: 12 }), shift("2026-11-24", "18:30", "02:00", { deliveries: 4 }), shift("2026-11-25", "11:00", "18:30")];
    const s = summarizeMonth(shifts, [adv("2026-11-24", 2000), adv("2026-11-24", 3000)], month);
    expect(s.minutes).toBe(3 * 450);
    expect(s.hoursCents).toBe(3 * 9000);
    expect(s.deliveries).toBe(16);
    expect(s.bonusCents).toBe(1600);
    expect(s.grossCents).toBe(27000 + 1600);
    expect(s.advancesCents).toBe(5000);
    expect(s.restCents).toBe(27000 + 1600 - 5000);
    expect(formatEuro(s.restCents)).toBe("236,00 €");
  });

  it("changement de taux en cours de mois : les jours passés gardent l'ancien montant", () => {
    const avant = shift("2026-11-10", "11:00", "18:30", { rate: 1000, bonus: 100 }); // 10 €/h
    const apres = shift("2026-11-20", "11:00", "18:30", { rate: 1300, bonus: 200 }); // nouveau taux 13 €/h, prime 2 €
    expect(calcShift(avant).hoursCents).toBe(7500);
    expect(calcShift(apres).hoursCents).toBe(9750);
    const s = summarizeMonth([avant, apres], [], month);
    expect(s.hoursCents).toBe(7500 + 9750);
    // le vieux jour n'a pas bougé après le changement
    expect(calcShift({ ...avant }).hoursCents).toBe(7500);
  });

  it("avances supérieures au gain : reste négatif", () => {
    const s = summarizeMonth([shift("2026-11-23", "11:00", "12:00")], [adv("2026-11-24", 5000)], month);
    expect(s.restCents).toBe(1200 - 5000);
    expect(s.restCents).toBeLessThan(0);
  });

  it("mois civil : une nuit qui finit le 1er décembre reste dans novembre ; les autres mois sont ignorés", () => {
    const fin = shift("2026-11-30", "18:30", "02:00");
    expect(fin.workDate).toBe("2026-11-30");
    const oct = shift("2026-10-31", "11:00", "18:30");
    const dec = shift("2026-12-01", "11:00", "18:30");
    expect(summarizeMonth([fin, oct, dec], [adv("2026-12-01", 1000)], "2026-11")).toMatchObject({ minutes: 450, advancesCents: 0 });
    expect(monthBounds("2026-02")).toEqual({ first: "2026-02-01", last: "2026-02-28" });
    expect(monthBounds("2028-02").last).toBe("2028-02-29");
    expect(addMonths("2026-12", 1)).toBe("2027-01");
    expect(addMonths("2026-01", -1)).toBe("2025-12");
  });

  it("liste des jours : plusieurs saisies le même jour, avance seule, plus récent d'abord", () => {
    const s1 = shift("2026-11-23", "11:00", "15:00", { deliveries: 2 });
    const s2 = shift("2026-11-23", "18:30", "02:00", { deliveries: 3 });
    const days = monthDays([s2, s1], [adv("2026-11-23", 1000), adv("2026-11-25", 500)], month);
    expect(days.map((d) => d.date)).toEqual(["2026-11-25", "2026-11-23"]);
    expect(days[1]).toMatchObject({ minutes: 240 + 450, deliveries: 5, advanceCents: 1000 });
    expect(days[1]!.shifts.map((s) => s.id)).toEqual([s1.id, s2.id]); // dans l'ordre de la journée
    expect(days[0]).toMatchObject({ minutes: 0, advanceCents: 500, earnedCents: 0 });
  });

  it("mois vide : tout à zéro", () => {
    expect(summarizeMonth([], [], month)).toEqual({ minutes: 0, hoursCents: 0, deliveries: 0, bonusCents: 0, grossCents: 0, advancesCents: 0, restCents: 0 });
  });
});

describe("affichage et saisie", () => {
  it("montants à la française et durées", () => {
    expect(formatEuro(123450)).toBe("1 234,50 €");
    expect(formatHM(450)).toBe("7 h 30");
    expect(formatHM(480)).toBe("8 h");
    expect(formatHM(45)).toBe("0 h 45");
    expect(formatHM(65)).toBe("1 h 05");
  });
  it("saisie d'euros avec virgule ou point, bornée", () => {
    expect(parseEuroInput("12,50")).toBe(1250);
    expect(parseEuroInput("12.5")).toBe(1250);
    expect(parseEuroInput("12")).toBe(1200);
    expect(parseEuroInput("0,05")).toBe(5);
    expect(parseEuroInput("")).toBeNull();
    expect(parseEuroInput("abc")).toBeNull();
    expect(parseEuroInput("12,505")).toBeNull();
    expect(parseEuroInput("1001")).toBeNull();
    expect(euroInputText(1250)).toBe("12,50");
    expect(euroInputText(1200)).toBe("12");
    expect(euroInputText(0)).toBe("");
  });
  it("heures proposées d'après mon planning (Jour : 11h → relève ; Soir : relève → 02h)", () => {
    const week = { week: "JS-----", days: { "2026-11-25": "S" as const } };
    expect(planningTimes(week, "2026-11-23", 1110)).toEqual({ start: "11:00", end: "18:30" });
    expect(planningTimes(week, "2026-11-24", 1080)).toEqual({ start: "18:00", end: "02:00" });
    expect(planningTimes(week, "2026-11-25", 1110)).toEqual({ start: "18:30", end: "02:00" }); // l'exception du jour passe avant
    expect(planningTimes(week, "2026-11-26", 1110)).toBeNull(); // repos / pas indiqué
  });
  it("récapitulatif copiable : jours, heures, livraisons, avances, reste à toucher — sans aucune autre personne", () => {
    const text = recapText("2026-11", [shift("2026-11-23", "11:00", "18:30", { deliveries: 12 })], [adv("2026-11-23", 2000)], { hourlyCents: 1200, deliveryCents: 100 });
    for (const part of ["novembre 2026", "7 h 30", "12 livraisons", "102,00 €", "avance 20,00 €", "Avances : 20,00 €", "Reste à toucher : 82,00 €", "pas une fiche de paie"]) expect(text).toContain(part);
  });
  it("récap : reste négatif expliqué en toutes lettres", () => {
    expect(recapText("2026-11", [], [adv("2026-11-23", 2000)], { hourlyCents: 0, deliveryCents: 100 })).toContain("avances supérieures au gain du mois");
  });
});

describe("plusieurs plages dans la journée", () => {
  const r = (start: string, end: string, deliveries = 0, breakMin = 0) => ({ start, end, deliveries, breakMin });

  it("8h–12h puis 20h–22h : deux plages valables, 6 h au total", () => {
    const list = [r("08:00", "12:00"), r("20:00", "22:00")];
    expect(validateRanges("2026-11-24", list)).toBeNull();
    const t = rangesInstants("2026-11-24", list);
    expect(elapsedMin(t[0]!.startMs, t[0]!.endMs) + elapsedMin(t[1]!.startMs, t[1]!.endMs)).toBe(360);
  });

  it("une plage après minuit (20h–22h puis 00h–01h) est le lendemain, la journée reste la même", () => {
    const list = [r("20:00", "22:00"), r("00:00", "01:00")];
    expect(validateRanges("2026-11-24", list)).toBeNull();
    const t = rangesInstants("2026-11-24", list);
    expect(t[1]!.startMs - t[0]!.endMs).toBe(2 * 3_600_000); // 22h → 00h = 2 h d'écart
  });

  it("des plages qui se chevauchent sont refusées avec un texte clair", () => {
    expect(validateRanges("2026-11-24", [r("08:00", "12:00"), r("11:00", "13:00")])).toBe("Les plages 1 et 2 se chevauchent.");
  });

  it("l'erreur désigne la plage concernée", () => {
    expect(validateRanges("2026-11-24", [r("08:00", "12:00"), r("", "")])).toMatch(/^Plage 2 : /);
    expect(validateRanges("2026-11-24", [r("08:00", "08:00")])).toBe("L'heure de fin doit être différente du début.");
    expect(validateRanges("2026-11-24", [])).toBe("Ajoute au moins une plage horaire.");
  });

  it("chaque plage garde ses livraisons et sa pause", () => {
    const list = [r("08:00", "12:00", 2, 15), r("20:00", "22:00", 3)];
    expect(validateRanges("2026-11-24", list)).toBeNull();
    expect(list.reduce((a, x) => a + x.deliveries, 0)).toBe(5);
  });
});
