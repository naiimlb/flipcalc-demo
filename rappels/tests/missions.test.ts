// Missions et tâches « Dans la journée » : le moteur (créneaux, planning, après minuit), les textes en français et le planificateur.
import { describe, expect, it } from "vitest";
import { describeTask } from "@/lib/describe";
import { pendingTasks } from "@/lib/bilan";
import { describeMission, missionAppliesOn, missionReachWarning, missionScheduleLabel, missionSlots, missionUrl, nextMissionSlot, validateMission, type Mission } from "@/lib/missions";
import { describeFrequency, frequencyLabel, notificationSlots, parseDateKey, planForService, planSortKey, timeLabel, validateFrequency, visiblePlan } from "@/lib/service";
import { runTick, type Target } from "@/server/push-tick";
import { testMissions } from "@/lib/testmode/suite-missions";
import type { Ctx } from "@/lib/testmode/types";
import type { Task } from "@/lib/types";

const mission = (extra: Partial<Mission> = {}): Mission => ({ id: "m1", title: "Tour de table", days: [0, 1, 2, 3, 4, 5, 6], team: "both", mode: "interval", times: [], everyMin: 30, startTime: "12:00", endTime: "18:00", paused: false, ...extra });
const task = (extra: Partial<Task> = {}): Task => ({ id: "t1", title: "Compter le fond de caisse", category: "Autre", time: "12:00", days: [0, 1, 2, 3, 4, 5, 6], team: "both", remind: 0, untilDone: true, paused: false, ...extra });
const MON = parseDateKey("2026-11-23"); // un lundi
const hhmm = (d: Date) => d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" }).replace(":", "h");

describe("missions : créneaux", () => {
  it("toutes les 30 min de 12h à 18h : 13 rappels, 12h00 → 18h00", () => {
    const s = missionSlots(mission(), MON, "jour", 1110);
    expect(s).toHaveLength(13);
    expect([hhmm(s[0]!.at), hhmm(s[12]!.at)]).toEqual(["12h00", "18h00"]);
  });

  it("horaires fixes : triés, sans doublon", () => {
    const s = missionSlots(mission({ mode: "times", times: ["20:00", "12:00", "15:00", "12:00"] }), MON, "soir", 1110);
    expect(s.map((x) => hhmm(x.at))).toEqual(["20h00"]); // le Soir ne reçoit que ce qui tombe pendant son service
    expect(missionSlots(mission({ mode: "times", times: ["20:00", "12:00", "15:00", "12:00"] }), MON, "jour", 1110).map((x) => hhmm(x.at))).toEqual(["12h00", "15h00"]);
  });

  it("jamais en dehors du service : le Jour s'arrête à la relève, le Soir commence à la relève", () => {
    const m = mission({ mode: "times", times: ["10:00", "10:30", "18:00", "18:30", "19:00", "23:30", "01:30", "02:00"] });
    expect(missionSlots(m, MON, "jour", 1110).map((x) => hhmm(x.at))).toEqual(["10h30", "18h00", "18h30"]);
    expect(missionSlots(m, MON, "soir", 1110).map((x) => hhmm(x.at))).toEqual(["18h30", "19h00", "23h30", "01h30"]); // 02h00 : le service est fini
    expect(missionSlots(m, MON, "jour", 1080).map((x) => hhmm(x.at))).toEqual(["10h30", "18h00"]); // relève à 18h00
  });

  it("après minuit : 00h30 tombe le lendemain, dans la journée de la veille", () => {
    const s = missionSlots(mission({ mode: "times", times: ["00:30"], team: "soir" }), MON, "soir", 1110);
    expect(s[0]!.at.toISOString()).toBe("2026-11-23T23:30:00.000Z"); // mardi 00h30 à Paris
  });

  it("jour de repos, planning vide, mauvaise équipe, mauvais jour, pause : aucun rappel", () => {
    expect(missionAppliesOn(mission(), MON, null)).toBe(false);
    expect(missionAppliesOn(mission({ team: "jour" }), MON, "soir")).toBe(false);
    expect(missionAppliesOn(mission({ days: [1, 2] }), MON, "jour")).toBe(false);
    expect(missionAppliesOn(mission({ days: [0] }), MON, "jour")).toBe(true);
    expect(missionAppliesOn(mission({ paused: true }), MON, "jour")).toBe(false);
    expect(missionSlots(mission({ paused: true }), MON, "jour", 1110)).toEqual([]);
  });

  it("prochain rappel", () => {
    const s = missionSlots(mission(), MON, "jour", 1110);
    const at = (h: number, m: number) => Date.UTC(2026, 10, 23, h - 1, m); // Paris = UTC+1 en novembre
    expect(hhmm(nextMissionSlot(s, at(12, 10))!.at)).toBe("12h30");
    expect(hhmm(nextMissionSlot(s, at(12, 0))!.at)).toBe("12h30"); // strictement après
    expect(nextMissionSlot(s, at(18, 5))).toBeNull();
  });
});

describe("missions : textes et validation", () => {
  it("aperçu : « Tous les jours, équipe Jour, toutes les 30 min de 12h à 18h. »", () => {
    expect(describeMission(mission({ team: "jour" }))).toBe("Tous les jours, équipe jour, toutes les 30 min de 12h à 18h.");
    expect(describeMission(mission({ mode: "times", times: ["12:00", "15:00", "20:00"], days: [0, 3], team: "soir" }))).toBe("Chaque lundi et jeudi, équipe soir, à 12h00, 15h00 et 20h00.");
    expect(describeMission(mission({ everyMin: 60 }))).toContain("toutes les heures");
  });
  it("horaires en une ligne", () => {
    expect(missionScheduleLabel(mission({ mode: "times", times: ["20:00", "12:00"] }))).toBe("12h00 · 20h00");
    expect(missionScheduleLabel(mission())).toBe("toutes les 30 min, de 12h à 18h");
  });
  it("validation", () => {
    expect(validateMission(mission())).toBeNull();
    expect(validateMission(mission({ title: " " }))).toBe("Donne un nom à ta mission.");
    expect(validateMission(mission({ days: [] }))).toBe("Choisis au moins un jour.");
    expect(validateMission(mission({ mode: "times", times: [] }))).toBe("Ajoute au moins un horaire.");
    expect(validateMission(mission({ mode: "times", times: ["25:00"] }))).toBe("Un horaire est invalide.");
    expect(validateMission(mission({ everyMin: 2 }))).toMatch(/5 et 720/);
    expect(validateMission(mission({ startTime: "18:00", endTime: "12:00" }))).toBe("L'heure de fin doit être après l'heure de début.");
    expect(validateMission(mission({ startTime: "22:00", endTime: "01:00" }))).toBeNull(); // la fin peut passer minuit
  });
  it("avertit quand aucun rappel ne tombe pendant le service", () => {
    expect(missionReachWarning(mission({ team: "jour", mode: "times", times: ["21:00"] }))).toMatch(/Aucun rappel/);
    expect(missionReachWarning(mission())).toBeNull();
  });
  it("la notification ouvre la page de la mission, pas une tâche", () => {
    expect(missionUrl("m1", "2026-11-23")).toBe("/mission/m1?j=2026-11-23");
  });
});

describe("tâches « Dans la journée » (sans heure)", () => {
  const free = (extra: Partial<Task> = {}) => task({ noTime: true, time: "11:00", ...extra });

  it("les rappels démarrent au début de service du caissier : 11h pour le Jour, la relève pour le Soir", () => {
    expect(hhmm(notificationSlots(free(), MON, { team: "jour", handover: 1110 })[0]!.at)).toBe("11h00");
    expect(hhmm(notificationSlots(free(), MON, { team: "soir", handover: 1110 })[0]!.at)).toBe("18h30");
    expect(hhmm(notificationSlots(free(), MON, { team: "soir", handover: 1080 })[0]!.at)).toBe("18h00");
  });
  it("ou à l'heure de début choisie par le responsable", () => {
    expect(hhmm(notificationSlots(free({ remindFrom: "15:00" }), MON, { team: "jour", handover: 1110 })[0]!.at)).toBe("15h00");
  });
  it("toutes les 15 min jusqu'à la fin de l'équipe, sans heure de fin", () => {
    const jour = notificationSlots(free({ repeatEvery: 15 }), MON, { team: "jour", handover: 1110 });
    expect([hhmm(jour[0]!.at), hhmm(jour[jour.length - 1]!.at)]).toEqual(["11h00", "18h30"]);
    const soir = notificationSlots(free({ repeatEvery: 15 }), MON, { team: "soir", handover: 1110 });
    expect([hhmm(soir[0]!.at), hhmm(soir[soir.length - 1]!.at)]).toEqual(["18h30", "02h00"]);
  });
  it("heure de fin facultative respectée, et nombre maximum de rappels", () => {
    expect(notificationSlots(free({ repeatEvery: 30, endTime: "13:00" }), MON, { team: "jour", handover: 1110 })).toHaveLength(5);
    expect(notificationSlots(free({ repeatEvery: 30, maxReminders: 3 }), MON, { team: "jour", handover: 1110 })).toHaveLength(3);
    expect(notificationSlots(task({ time: "12:00", repeatEvery: 30, endTime: "18:00", maxReminders: 4 }), MON)).toHaveLength(4); // aussi avec une heure
    expect(notificationSlots(task({ time: "12:00" }), MON)).toHaveLength(1); // une seule fois
  });
  it("tâche avec une heure et sans fin : jusqu'à la fin de l'équipe", () => {
    const s = notificationSlots(task({ time: "17:00", team: "jour", repeatEvery: 30 }), MON, { team: "jour", handover: 1110 });
    expect(hhmm(s[s.length - 1]!.at)).toBe("18h30");
  });
  it("classement : après les tâches avec heure, jamais « après minuit » ni en retard", () => {
    const plan = planForService([free({ id: "a" }), task({ id: "b", time: "23:00" }), task({ id: "c", time: "01:00" })], MON);
    expect(plan.map((p) => p.task.id)).toEqual(["b", "c", "a"]);
    expect(plan.find((p) => p.task.id === "a")!.afterMidnight).toBe(false);
    expect(planSortKey(free())).toBeGreaterThan(planSortKey(task({ time: "01:55" })));
    expect(timeLabel(free())).toBe("Dans la journée");
    expect(timeLabel(task())).toBe("12h00");
  });
  it("elle compte dans le bilan de MON équipe, quelle que soit l'heure de repère", () => {
    const base = { uid: "u", handover: 1110, transferIn: new Set<string>(), isDone: () => false, holder: () => undefined, outcome: () => undefined };
    expect(pendingTasks({ ...base, tasks: [free({ team: "both" })] }, MON, "soir")).toHaveLength(1);
    expect(pendingTasks({ ...base, tasks: [free({ team: "both" })] }, MON, "jour")).toHaveLength(1);
    expect(pendingTasks({ ...base, tasks: [free({ team: "soir" })] }, MON, "jour")).toHaveLength(0);
  });
  it("aperçu en français", () => {
    const t = free({ date: "2026-11-23", days: [0], team: "soir", repeatEvery: 30 });
    expect(describeTask(t, undefined, "2026-11-23")).toBe("Aujourd'hui, sans heure précise, équipe soir. Rappel toutes les 30 min jusqu'à ce que ce soit fait. Chacun la fait.");
    expect(describeTask(free({ repeatEvery: 15, remindFrom: "15:00", maxReminders: 5 }))).toContain("toutes les 15 min à partir de 15h00 jusqu'à ce que ce soit fait (5 rappels au maximum)");
    expect(describeTask(free())).toContain("Un seul rappel, au début du service.");
    expect(describeFrequency(free({ repeatEvery: 30 }))).toContain("dès le début de ton service");
    expect(frequencyLabel(free({ repeatEvery: 30 }))).toBe("toutes les 30 min");
  });
  it("les anciennes tâches gardent exactement leur texte", () => {
    expect(describeTask(task({ repeatEvery: 30, endTime: "18:00" }))).toBe("Tous les jours, les deux équipes, à 12h00. Rappel toutes les 30 min jusqu'à ce que ce soit fait (au plus tard 18h00).");
    expect(describeTask(task())).toBe("Tous les jours, les deux équipes, à 12h00. Un seul rappel, à l'heure.");
  });
  it("validation de la fréquence", () => {
    expect(validateFrequency(free({ repeatEvery: 30 }))).toBeNull();
    expect(validateFrequency(free({ repeatEvery: 30, maxReminders: 0 }))).toMatch(/1 à 100/);
    expect(validateFrequency(free({ repeatEvery: 30, remindFrom: "15:00", endTime: "14:00" }))).toMatch(/après le début/);
    expect(validateFrequency(task({ repeatEvery: 30 }))).toBeNull(); // la fin est facultative
  });
});

// ---------------------------------------------------------------- planificateur (vrai code) ---
const sub = { endpoint: "https://push.example/1", p256dh: "k", auth: "a" };
const target = (extra: Partial<Target> = {}): Target => ({ userId: "u1", schedule: "JJJJJJJ", subs: [sub], tasks: [], missions: [], done: new Set(), claims: new Map(), outcomes: new Map(), handover: 1110, bilanLead: 15, transferTasks: [], transferIn: new Set(), ...extra });

async function tickAt(t: Target, at: Date) {
  const claimed = new Set<string>();
  const sent: { title: string; url: string; tag: string }[] = [];
  const db = {
    loadTargets: async () => [t],
    claim: async (u: string, t: string, d: string, s: string) => (claimed.has(`t${u}${t}${d}${s}`) ? false : (claimed.add(`t${u}${t}${d}${s}`), true)),
    missionClaim: async (u: string, m: string, d: string, s: string) => (claimed.has(`${u}${m}${d}${s}`) ? false : (claimed.add(`${u}${m}${d}${s}`), true)),
    removeSubscription: async () => undefined,
    followups: async () => ({ relances: [], postponed: [] }),
    notices: async () => ({ claims: [], outbox: [] }),
    bilanClaim: async () => true,
    bilanReminders: async () => [],
  };
  const send = async (_s: unknown, p: { title: string; url: string; tag: string }) => (sent.push(p), "ok" as const);
  const first = await runTick(at, db as never, send as never);
  const second = await runTick(at, db as never, send as never); // 2e passage au même instant : le verrou l'écarte
  return { sent, first, second };
}

describe("missions : planificateur", () => {
  const noon = new Date("2026-11-23T11:00:30Z"); // lundi 12h00 à Paris

  it("envoie le rappel de 12h00, une seule fois (verrou)", async () => {
    const r = await tickAt(target({ missions: [mission()] }), noon);
    expect(r.sent).toHaveLength(1);
    expect(r.first.missions).toBe(1);
    expect(r.second.missions).toBe(0);
    expect(r.second.missionDuplicates).toBe(1);
    expect(r.sent[0]).toMatchObject({ title: "🔔 Tour de table", url: "/mission/m1?j=2026-11-23" });
    expect(r.sent[0]!.tag.startsWith("mission:")).toBe(true);
  });
  it("rien un jour de repos, ni sans planning, ni hors horaires", async () => {
    expect((await tickAt(target({ missions: [mission()], schedule: "RRRRRRR" }), noon)).sent).toHaveLength(0);
    expect((await tickAt(target({ missions: [mission()], schedule: null }), noon)).sent).toHaveLength(0);
    expect((await tickAt(target({ missions: [mission()] }), new Date("2026-11-23T11:20:00Z"))).sent).toHaveLength(0); // 12h20 : entre deux rappels
    expect((await tickAt(target({ missions: [mission()] }), new Date("2026-11-23T11:07:00Z"))).sent).toHaveLength(0); // 7 min de retard : trop tard
  });
  it("une mission ne touche ni aux tâches, ni aux relances, ni au bilan", async () => {
    const r = await tickAt(target({ missions: [mission()] }), noon);
    expect(r.first).toMatchObject({ checked: 0, relances: 0, postponed: 0, bilans: 0, bilanReminders: 0, skippedDone: 0 });
  });
  it("une mission et une tâche coexistent sans se gêner", async () => {
    const t = target({ missions: [mission()], tasks: [task({ time: "12:00" })] });
    const r = await tickAt(t, noon);
    expect(r.sent.map((s) => s.url).sort()).toEqual(["/mission/m1?j=2026-11-23", "/taches/t1?j=2026-11-23"]);
  });
  it("test de mode test : le vrai planificateur, sans case ni relance ni bilan", async () => {
    const ctx = { stepSeconds: 20 } as Ctx;
    const out = await testMissions(ctx);
    expect(out.detail, JSON.stringify(out.checks?.filter((c) => !c.ok))).toMatch(/vérifications/);
    expect(out.status).toBe("ok");
  });
  it("visiblePlan : une mission n'apparaît jamais comme une tâche", () => {
    expect(visiblePlan([], MON, { week: "JJJJJJJ", days: {} })).toEqual([]);
  });
});
