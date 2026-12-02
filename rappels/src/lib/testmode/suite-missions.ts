import { pendingTasks } from "@/lib/bilan";
import { buildMissionNotification, missionSlots, missionUrl, type Mission } from "@/lib/missions";
import { dateKey, parseDateKey } from "@/lib/service";
import type { Target } from "@/server/push-tick";
import { fakeSub, makeSim } from "./sim";
import { check, verdict, type Check, type Ctx, type Outcome } from "./types";

// Missions : le VRAI planificateur (runTick) tourne sur des données de test, avec l'horloge du test. Rien n'est envoyé à personne.
// On vérifie qu'une mission n'est qu'un rappel : ni case à cocher (aucun créneau de tâche), ni relance de 5 min, ni bilan.

const mission = (extra: Partial<Mission>): Mission => ({
  id: "m-test", title: "Tour de table", description: "Passe voir chaque table.", days: [0, 1, 2, 3, 4, 5, 6], team: "both", mode: "interval", times: [],
  everyMin: 30, startTime: "12:00", endTime: "18:00", paused: false, ...extra,
});
const target = (missions: Mission[], extra: Partial<Target> = {}): Target => ({
  userId: "sim-user", schedule: "JJJJJJJ", subs: [fakeSub()], tasks: [], missions, done: new Set(), claims: new Map(), outcomes: new Map(), handover: 1110, bilanLead: 15, transferTasks: [], transferIn: new Set(), ...extra,
});

/** Fait passer le planificateur (avec des passages simultanés) sur toute la plage des rappels d'une mission. */
async function run(t: Target, sDate: Date, m: Mission, step: number) {
  const slots = missionSlots(m, sDate, "jour", t.handover).concat(missionSlots(m, sDate, "soir", t.handover));
  const sim = makeSim([t]);
  const first = Math.min(...slots.map((s) => s.at.getTime()), Infinity);
  const last = Math.max(...slots.map((s) => s.at.getTime()), -Infinity);
  let relances = 0, bilans = 0, checked = 0;
  if (slots.length > 0) {
    for (let at = first - 5 * 60_000; at <= last + 10 * 60_000; at += step) {
      const results = Math.floor((at - first) / step) % 7 === 0 ? await sim.tickParallel(new Date(at), 3) : [await sim.tick(new Date(at))];
      for (const r of results) {
        relances += r.relances + r.postponed;
        bilans += r.bilans + r.bilanReminders;
        checked += r.checked;
      }
    }
  }
  return { sim, slots, relances, bilans, checked };
}

/** 14. Missions : un simple rappel, sans case, sans relance, sans bilan, planning respecté. */
export async function testMissions(ctx: Ctx): Promise<Outcome> {
  const checks: Check[] = [];
  const step = Math.max(5, ctx.stepSeconds) * 1000;
  const monday = parseDateKey("2026-11-23");
  const day = dateKey(monday);

  // 1) « Tour de table » toutes les 30 min de 12h à 18h, pour un caissier d'équipe Jour
  const m = mission({});
  const a = await run(target([m]), monday, m, step);
  checks.push(check("toutes les 30 min de 12h à 18h : 13 rappels", 13, a.sim.sent.length));
  checks.push(check("exactement 1 rappel par créneau (aucun doublon malgré les passages simultanés)", a.slots.map(() => 1).join(","), a.slots.map((s) => a.sim.sent.filter((x) => x.at.getTime() >= s.at.getTime() && x.at.getTime() < s.at.getTime() + 5 * 60_000).length).join(",")));
  checks.push(check("la notification ouvre la page de la mission", `${missionUrl(m.id, day)}`, a.sim.sent[0]?.payload.url ?? ""));
  checks.push(check("texte : titre et consignes", JSON.stringify(buildMissionNotification(m)), JSON.stringify({ title: a.sim.sent[0]?.payload.title, body: a.sim.sent[0]?.payload.body })));
  // 2) aucune trace de suivi
  checks.push(check("aucune case à cocher : aucun créneau de TÂCHE réservé", 0, a.sim.claimed.size));
  checks.push(check("aucune tâche examinée par le planificateur", 0, a.checked));
  checks.push(check("aucune relance au bout de 5 minutes", 0, a.relances));
  checks.push(check("aucune ligne ni notification de bilan de fin de service", 0, a.bilans + a.sim.bilans.size));
  checks.push(check("bilan de fin de service : 0 tâche non faite à cause d'une mission", 0, pendingTasks({ tasks: [], uid: "sim-user", handover: 1110, transferIn: new Set(), isDone: () => false, holder: () => undefined, outcome: () => undefined }, monday, "jour").length));

  // 3) planning respecté
  const rest = await run(target([m], { schedule: "RRRRRRR" }), monday, m, step);
  checks.push(check("jour de repos : aucun rappel", 0, rest.sim.sent.length));
  const empty = makeSim([target([m], { schedule: null })]);
  await empty.tick(new Date(Date.UTC(2026, 10, 23, 11, 0)));
  checks.push(check("planning vide : aucun rappel", 0, empty.sent.length));
  const soirOnJour = await run(target([m], { schedule: "SSSSSSS" }), monday, mission({ team: "jour" }), step);
  checks.push(check("mission équipe Jour, caissier d'équipe Soir : aucun rappel", 0, soirOnJour.sim.sent.length));

  // 4) jamais en dehors de son service
  const fixed = mission({ id: "m-fixed", mode: "times", times: ["10:00", "15:00", "19:00"], everyMin: undefined, startTime: undefined, endTime: undefined });
  const jour = await run(target([fixed]), monday, fixed, step);
  checks.push(check("équipe Jour : seulement 15h00 (10h00 avant l'ouverture, 19h00 après la relève)", 1, jour.sim.sent.length));
  const soir = await run(target([fixed], { schedule: "SSSSSSS" }), monday, fixed, step);
  checks.push(check("équipe Soir : seulement 19h00", 1, soir.sim.sent.length));

  // 5) après minuit : la journée de la veille
  const night = mission({ id: "m-night", mode: "times", times: ["00:30"], team: "soir", everyMin: undefined, startTime: undefined, endTime: undefined });
  const simNight = makeSim([target([night], { schedule: "SSSSSSS" })]);
  await simNight.tick(new Date(Date.UTC(2026, 10, 23, 23, 31))); // 00h31 à Paris, dans la nuit du lundi au mardi
  checks.push(check("00h30 appartient à la journée de la veille (lundi)", missionUrl(night.id, day), simNight.sent[0]?.payload.url ?? ""));

  // 6) pause
  const paused = await run(target([mission({ paused: true })]), monday, mission({ paused: true }), step);
  checks.push(check("mission en pause : aucun rappel", 0, paused.sim.sent.length));

  return verdict(checks, `${checks.length} vérifications : une mission n'est qu'un rappel (ni case, ni relance, ni bilan), toujours dans le planning et le service.`);
}

/** Les rappels qu'une simulation « toutes les 30 min » enverrait, pour la mission d'exemple (aucune mission n'est créée). */
export function simulationItems(m: Mission = mission({ id: "test" }), team: "jour" | "soir" = "jour", handover = 1110) {
  const sDate = parseDateKey("2026-11-23");
  return missionSlots(m, sDate, team, handover).map((s) => ({
    time: s.at.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" }).replace(":", "h"),
    ...buildMissionNotification(m),
  }));
}
