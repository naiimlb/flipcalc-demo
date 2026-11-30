import { describe, expect, it } from "vitest";
import {
  addDays,
  dateKey,
  dayPlanFor,
  describeFrequency,
  frequencyLabel,
  isOutsideService,
  isOutsideTeamRange,
  isServiceLive,
  notificationSlots,
  occurrenceAt,
  parisInstant,
  planForService,
  reminderAt,
  serviceDate,
  sortKey,
  validateFrequency,
  visiblePlan,
  weekdayIndex,
  nextWorkDay,
  worksInTeam,
} from "@/lib/service";
import type { Task } from "@/lib/types";

// Les instants sont donnés en UTC ; à Paris : UTC+1 l'hiver (CET), UTC+2 l'été (CEST).
const utc = (iso: string) => new Date(iso);
const monday = new Date(Date.UTC(2026, 10, 23)); // lundi 23 novembre 2026
const task = (extra: Partial<Task>): Task => ({ id: "x", title: "T", category: "Caisse", time: "12:00", days: [0, 1, 2, 3, 4, 5, 6], team: "both", remind: 0, untilDone: true, paused: false, ...extra });

describe("journée de service 11h → 2h (Europe/Paris)", () => {
  it("01h30 appartient à la journée de la veille", () => {
    expect(dateKey(serviceDate(utc("2026-11-24T00:30:00Z")))).toBe("2026-11-23"); // mardi 01h30 Paris
    expect(dateKey(serviceDate(utc("2026-11-24T00:59:00Z")))).toBe("2026-11-23"); // 01h59
  });

  it("à partir de 02h00 on bascule sur la journée du jour", () => {
    expect(dateKey(serviceDate(utc("2026-11-24T01:00:00Z")))).toBe("2026-11-24"); // 02h00
    expect(dateKey(serviceDate(utc("2026-11-24T10:00:00Z")))).toBe("2026-11-24"); // 11h00
  });

  it("le service est « en cours » de 11h à 2h seulement", () => {
    expect(isServiceLive(utc("2026-11-24T09:59:00Z"))).toBe(false); // 10h59
    expect(isServiceLive(utc("2026-11-24T10:00:00Z"))).toBe(true); // 11h00
    expect(isServiceLive(utc("2026-11-24T00:59:00Z"))).toBe(true); // 01h59
    expect(isServiceLive(utc("2026-11-24T01:00:00Z"))).toBe(false); // 02h00
  });

  it("le résultat ne dépend pas du fuseau du téléphone (calcul à l'heure de Paris)", () => {
    // 23h30 UTC le 23 = 00h30 à Paris le 24 : encore la journée du lundi 23.
    expect(dateKey(serviceDate(utc("2026-11-23T23:30:00Z")))).toBe("2026-11-23");
  });

  it("une tâche à 01h30 de la journée du lundi sonne mardi à 01h30 (heure de Paris)", () => {
    const at = occurrenceAt({ time: "01:30" }, monday);
    expect(at.toISOString()).toBe("2026-11-24T00:30:00.000Z");
  });

  it("une tâche à 23h30 reste le même jour ; 10h50 précède l'ouverture du même jour", () => {
    expect(occurrenceAt({ time: "23:30" }, monday).toISOString()).toBe("2026-11-23T22:30:00.000Z");
    expect(occurrenceAt({ time: "10:50" }, monday).toISOString()).toBe("2026-11-23T09:50:00.000Z");
  });

  it("trie 10h50 → 23h59 puis 00h00 → 01h55", () => {
    const times = ["01:30", "10:50", "00:30", "23:00", "14:00"];
    expect([...times].sort((a, b) => sortKey(a) - sortKey(b))).toEqual(["10:50", "14:00", "23:00", "00:30", "01:30"]);
  });

  it("répétition : suit le jour de service, pas le jour calendaire", () => {
    const closing = task({ time: "01:30", days: [0] }); // clôture, journée du lundi seulement
    expect(planForService([closing], monday)).toHaveLength(1);
    expect(planForService([closing], new Date(Date.UTC(2026, 10, 24)))).toHaveLength(0);
    expect(weekdayIndex(monday)).toBe(0);
  });
});

describe("heure d'été / heure d'hiver", () => {
  it("passage à l'heure d'été (dimanche 29 mars 2026, 02h → 03h)", () => {
    const sat = new Date(Date.UTC(2026, 2, 28));
    const sun = new Date(Date.UTC(2026, 2, 29));
    expect(occurrenceAt({ time: "01:30" }, sat).toISOString()).toBe("2026-03-29T00:30:00.000Z"); // 01h30 CET (+1)
    expect(occurrenceAt({ time: "11:00" }, sun).toISOString()).toBe("2026-03-29T09:00:00.000Z"); // 11h00 CEST (+2)
    expect(occurrenceAt({ time: "01:30" }, sun).toISOString()).toBe("2026-03-29T23:30:00.000Z"); // lundi 01h30 CEST
  });

  it("passage à l'heure d'hiver (dimanche 25 octobre 2026, 03h → 02h)", () => {
    const sat = new Date(Date.UTC(2026, 9, 24));
    const sun = new Date(Date.UTC(2026, 9, 25));
    expect(occurrenceAt({ time: "01:30" }, sat).toISOString()).toBe("2026-10-24T23:30:00.000Z"); // 01h30 CEST (+2)
    expect(occurrenceAt({ time: "11:00" }, sun).toISOString()).toBe("2026-10-25T10:00:00.000Z"); // 11h00 CET (+1)
  });

  it("le rappel part bien à la bonne heure y compris après minuit", () => {
    const closing = planForService([task({ time: "01:30", remind: 15 })], new Date(Date.UTC(2026, 9, 24)))[0]!;
    expect(reminderAt(closing).toISOString()).toBe("2026-10-24T23:15:00.000Z"); // 01h15 Paris, nuit du 24 au 25 octobre
  });

  it("parisInstant convertit une heure murale de Paris en instant", () => {
    expect(new Date(parisInstant(2026, 7, 1, 12, 0)).toISOString()).toBe("2026-07-01T10:00:00.000Z");
    expect(new Date(parisInstant(2026, 12, 1, 12, 0)).toISOString()).toBe("2026-12-01T11:00:00.000Z");
  });
});

describe("équipes Jour / Soir et planning", () => {
  const tasks = [task({ id: "j", team: "jour", time: "14:00" }), task({ id: "s", team: "soir", time: "20:30" }), task({ id: "b", team: "both", time: "12:00" })];

  it("planning : lit la lettre du jour de service", () => {
    expect(dayPlanFor("JSRJSR-", monday)).toBe("J");
    expect(dayPlanFor("JSRJSR-", new Date(Date.UTC(2026, 10, 24)))).toBe("S");
    expect(dayPlanFor("JSRJSR-", new Date(Date.UTC(2026, 10, 29)))).toBeNull(); // dimanche : « - »
    expect(dayPlanFor(null, monday)).toBeNull();
  });

  it("montre uniquement les tâches de l'équipe du jour", () => {
    expect(visiblePlan(tasks, monday, "J------").map((p) => p.task.id)).toEqual(["b", "j"]);
    expect(visiblePlan(tasks, monday, "S------").map((p) => p.task.id)).toEqual(["b", "s"]);
  });

  it("jour de repos : aucune tâche ; planning NON REMPLI : aucune tâche non plus", () => {
    expect(visiblePlan(tasks, monday, "R------")).toHaveLength(0);
    expect(visiblePlan(tasks, monday, null)).toHaveLength(0);
    expect(visiblePlan(tasks, monday, "-------")).toHaveLength(0);
    expect(visiblePlan(tasks, monday, { week: null, days: {} })).toHaveLength(0);
  });

  it("l'exception d'un jour précis passe avant la semaine type (et change l'équipe de CE jour seulement)", () => {
    const tuesday = addDays(monday, 1);
    const planning = { week: "SSSSSSS", days: { "2026-11-23": "J" as const, "2026-11-24": "R" as const } };
    expect(visiblePlan(tasks, monday, planning).map((p) => p.task.id)).toEqual(visiblePlan(tasks, monday, "J------").map((p) => p.task.id));
    expect(visiblePlan(tasks, tuesday, planning)).toHaveLength(0); // exception « Repos »
    expect(visiblePlan(tasks, addDays(monday, 2), planning).map((p) => p.task.id)).toEqual(visiblePlan(tasks, addDays(monday, 2), "SSSSSSS").map((p) => p.task.id)); // mercredi : semaine type
    expect(dayPlanFor(planning, monday)).toBe("J");
    expect(dayPlanFor({ week: null, days: { "2026-11-23": "S" } }, monday)).toBe("S"); // exception sans semaine type
  });

  it("worksInTeam : une équipe me concerne si elle apparaît dans ma semaine type OU dans une exception", () => {
    expect(worksInTeam({ week: "S------", days: {} }, "soir")).toBe(true);
    expect(worksInTeam({ week: "S------", days: {} }, "jour")).toBe(false);
    expect(worksInTeam({ week: "S------", days: { "2026-11-26": "J" } }, "jour")).toBe(true);
    expect(worksInTeam({ week: "R------", days: {} }, "both")).toBe(false);
    expect(worksInTeam({ week: null, days: {} }, "both")).toBe(false);
  });

  it("avertit quand l'heure sort de la plage de l'équipe (relève 18h30)", () => {
    expect(isOutsideTeamRange("14:00", "jour", 1110)).toBe(false);
    expect(isOutsideTeamRange("10:50", "jour", 1110)).toBe(false); // ouverture de caisse
    expect(isOutsideTeamRange("19:00", "jour", 1110)).toBe(true);
    expect(isOutsideTeamRange("18:30", "jour", 1110)).toBe(false);
    expect(isOutsideTeamRange("18:30", "soir", 1110)).toBe(false);
    expect(isOutsideTeamRange("18:00", "soir", 1110)).toBe(true);
    expect(isOutsideTeamRange("01:30", "soir", 1110)).toBe(false);
    expect(isOutsideTeamRange("01:30", "jour", 1110)).toBe(true);
    expect(isOutsideTeamRange("22:00", "both", 1110)).toBe(false);
    expect(isOutsideTeamRange("18:10", "soir", 1080)).toBe(false); // relève à 18h00
  });

  it("repère les anciennes tâches hors des horaires (entre 02h et 10h30)", () => {
    expect(isOutsideService("02:30")).toBe(true);
    expect(isOutsideService("10:29")).toBe(true);
    expect(isOutsideService("10:30")).toBe(false);
    expect(isOutsideService("01:55")).toBe(false);
  });
});

describe("fréquence des rappels", () => {
  const iso = (slots: { at: Date }[]) => slots.map((s) => s.at.toISOString());

  it("une seule fois à l'heure (ou X min avant)", () => {
    expect(iso(notificationSlots(task({ time: "12:00" }), monday))).toEqual(["2026-11-23T11:00:00.000Z"]);
    expect(iso(notificationSlots(task({ time: "12:00", remind: 15 }), monday))).toEqual(["2026-11-23T10:45:00.000Z"]);
  });

  it("toutes les 30 min de 11h00 à 18h00 : 15 rappels, 11h00 et 18h00 compris", () => {
    const slots = notificationSlots(task({ time: "11:00", repeatEvery: 30, endTime: "18:00" }), monday);
    expect(slots).toHaveLength(15);
    expect(slots[0]!.at.toISOString()).toBe("2026-11-23T10:00:00.000Z"); // 11h00 Paris
    expect(slots[14]!.at.toISOString()).toBe("2026-11-23T17:00:00.000Z"); // 18h00 Paris
  });

  it("le premier rappel part X min avant, puis le rythme continue jusqu'à la fin", () => {
    const slots = notificationSlots(task({ time: "11:00", remind: 10, repeatEvery: 30, endTime: "12:00" }), monday);
    expect(iso(slots)).toEqual(["2026-11-23T09:50:00.000Z", "2026-11-23T10:20:00.000Z", "2026-11-23T10:50:00.000Z"]); // 10h50, 11h20, 11h50
  });

  it("les répétitions passent minuit : 23h00 → 01h00 toutes les 30 min, dans la journée de la veille", () => {
    const slots = notificationSlots(task({ time: "23:00", repeatEvery: 30, endTime: "01:00" }), monday);
    expect(iso(slots)).toEqual([
      "2026-11-23T22:00:00.000Z", // 23h00
      "2026-11-23T22:30:00.000Z", // 23h30
      "2026-11-23T23:00:00.000Z", // 00h00 (mardi)
      "2026-11-23T23:30:00.000Z", // 00h30
      "2026-11-24T00:00:00.000Z", // 01h00
    ]);
  });

  it("une tâche à 01h00 appartient à la journée de la veille", () => {
    const plan = planForService([task({ time: "01:00" })], monday);
    expect(plan[0]!.at.toISOString()).toBe("2026-11-24T00:00:00.000Z"); // mardi 01h00 Paris
    expect(plan[0]!.afterMidnight).toBe(true);
  });

  it("heure d'été : la répétition de la nuit du 28 au 29 mars reste à l'heure de Paris", () => {
    const sat = new Date(Date.UTC(2026, 2, 28));
    const slots = notificationSlots(task({ time: "23:30", repeatEvery: 30, endTime: "01:30" }), sat);
    expect(iso(slots)).toEqual(["2026-03-28T22:30:00.000Z", "2026-03-28T23:00:00.000Z", "2026-03-28T23:30:00.000Z", "2026-03-29T00:00:00.000Z", "2026-03-29T00:30:00.000Z"]);
  });

  it("jamais plus de 200 rappels", () => {
    expect(notificationSlots(task({ time: "11:00", repeatEvery: 5, endTime: "01:55" }), monday).length).toBeLessThanOrEqual(200);
  });

  it("valide la fréquence", () => {
    expect(validateFrequency({ time: "11:00" })).toBeNull();
    expect(validateFrequency({ time: "11:00", repeatEvery: 30, endTime: "18:00" })).toBeNull();
    expect(validateFrequency({ time: "11:00", repeatEvery: 3, endTime: "18:00" })).toMatch(/entre 5 et 720/);
    expect(validateFrequency({ time: "18:00", repeatEvery: 30, endTime: "11:00" })).toMatch(/après l'heure de début/);
    expect(validateFrequency({ time: "23:00", repeatEvery: 30, endTime: "01:00" })).toBeNull(); // après minuit = plus tard
  });

  it("aperçu en français", () => {
    expect(describeFrequency(task({ time: "11:00", repeatEvery: 30, endTime: "18:00" }))).toBe(
      "Tu seras notifié toutes les 30 min, de 11h00 à 18h00 : 15 rappels au plus, jusqu'à ce que tu coches la tâche.",
    );
    expect(describeFrequency(task({ time: "11:00", repeatEvery: 60, endTime: "13:00", untilDone: false }))).toBe("Tu seras notifié toutes les heures, de 11h00 à 13h00 : 3 rappels au plus.");
    expect(describeFrequency(task({ time: "14:00" }))).toBe("Tu seras notifié une seule fois, à 14h00.");
    expect(describeFrequency(task({ time: "14:00", remind: 15 }))).toBe("Tu seras notifié une seule fois, 15 min avant (à 13h45).");
    expect(frequencyLabel(task({ time: "11:00", repeatEvery: 30, endTime: "18:00" }))).toBe("toutes les 30 min jusqu'à 18h00");
  });

  it("une tâche en pause n'apparaît plus", () => {
    expect(planForService([task({ paused: true })], monday)).toHaveLength(0);
    expect(visiblePlan([task({ paused: true })], monday, null)).toHaveLength(0);
  });
});

describe("prochain jour de travail (mode repos après la fin de service)", () => {
  it("saute les jours de repos et les jours sans planning, exception du jour comprise", () => {
    const planning = { week: "J-RS---", days: { "2026-11-24": "R" as const, "2026-11-27": "J" as const } };
    // lundi 23 : J ; mardi 24 : exception Repos ; mercredi 25 : R ; jeudi 26 : S ; vendredi 27 : exception J
    expect(nextWorkDay(planning, new Date(Date.UTC(2026, 10, 23)))).toMatchObject({ team: "soir", date: new Date(Date.UTC(2026, 10, 26)) });
    expect(nextWorkDay(planning, new Date(Date.UTC(2026, 10, 26)))).toMatchObject({ team: "jour", date: new Date(Date.UTC(2026, 10, 27)) });
  });
  it("la veille incluse = le jour même compte (après la nuit du Soir, avant mon service)", () => {
    const planning = { week: "JJJJJJJ", days: {} };
    expect(nextWorkDay(planning, new Date(Date.UTC(2026, 10, 22)))!.date).toEqual(new Date(Date.UTC(2026, 10, 23)));
  });
  it("planning vide ou tout en repos : rien", () => {
    expect(nextWorkDay({ week: null, days: {} }, new Date(Date.UTC(2026, 10, 23)))).toBeNull();
    expect(nextWorkDay({ week: "RRRRRRR", days: {} }, new Date(Date.UTC(2026, 10, 23)))).toBeNull();
  });
});
