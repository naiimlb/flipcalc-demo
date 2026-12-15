import { describe, expect, it } from "vitest";
import { buildSlotNotification } from "@/lib/notification-text";
import { runTick, type BilanReminder, type Followups, type ManagerSummary, type Notice, type Notices, type PushPayload, type Sender, type Target, type TickDb } from "@/server/push-tick";
import type { Task } from "@/lib/types";

const task = (extra: Partial<Task>): Task => ({ id: "t1", title: "Sortir les poubelles", category: "Hygiène", time: "12:00", days: [0, 1, 2, 3, 4, 5, 6], team: "both", remind: 0, untilDone: true, paused: false, ...extra });
const sub = (n: number) => ({ endpoint: `https://push.example/${n}`, p256dh: "k", auth: "a" });

/** Fausse base : mémorise les créneaux réservés comme le ferait la clé primaire de push_sent. */
function fakeDb(targets: Target[], extra: { followups?: Followups; notices?: Notices; reminders?: BilanReminder[]; summary?: (date: string, team: string) => ManagerSummary } = {}) {
  const claimed = new Set<string>();
  const bilans = new Set<string>();
  const bilanCalls: { userId: string; date: string; team: string; remaining: number }[] = [];
  const removed: string[] = [];
  const summaryCalls: string[] = [];
  const closeCalls: string[] = [];
  const db: TickDb = {
    loadTargets: async () => targets,
    claim: async (_u, taskId, day, slot) => {
      const k = `${taskId}|${day}|${slot}`;
      if (claimed.has(k)) return false;
      claimed.add(k);
      return true;
    },
    removeSubscription: async (e) => void removed.push(e),
    followups: async () => extra.followups ?? { relances: [], postponed: [] },
    notices: async () => extra.notices ?? { claims: [], outbox: [] },
    closeService: async (date, team) => {
      closeCalls.push(`${date}|${team}`);
      return 2;
    },
    managerSummary: async (date, team) => {
      summaryCalls.push(`${date}|${team}`);
      return extra.summary?.(date, team) ?? { total: 0, lines: [], managers: [] };
    },
    bilanClaim: async (userId, date, team, remaining) => {
      const k = `${userId}|${date}|${team}`;
      if (bilans.has(k)) return false;
      bilans.add(k);
      bilanCalls.push({ userId, date, team, remaining });
      return true;
    },
    bilanReminders: async () => extra.reminders ?? [],
  };
  return { db, claimed, removed, bilanCalls, summaryCalls, closeCalls };
}
const okSender = () => {
  const sent: { sub: string; payload: PushPayload }[] = [];
  const send: Sender = async (s, payload) => (sent.push({ sub: s.endpoint, payload }), "ok");
  return { send, sent };
};
const target = (tasks: Task[], extra: Partial<Target> = {}): Target => ({ userId: "u1", schedule: "SSSSSSS", subs: [sub(1)], tasks, done: new Set(), claims: new Map(), outcomes: new Map(), handover: 1110, bilanLead: 15, transferTasks: [], transferIn: new Set(), ...extra });

// 2026-11-23 (lundi), heure de Paris = UTC + 1 l'hiver.
const at = (iso: string) => new Date(iso);

describe("planificateur de rappels (serveur)", () => {
  it("envoie le rappel à la minute prévue, avec le bon texte", async () => {
    const { db } = fakeDb([target([task({ time: "12:00" })])]);
    const { send, sent } = okSender();
    const r = await runTick(at("2026-11-23T11:00:20Z"), db, send); // 12h00 Paris
    expect(r.sent).toBe(1);
    expect(sent[0]!.payload).toMatchObject({ title: "⏰ Sortir les poubelles", body: "12h00 · Hygiène — c'est l'heure !", tag: "t1@2026-11-23", url: "/taches/t1?j=2026-11-23" });
  });

  it("n'envoie rien avant l'heure, ni plus de 5 min après", async () => {
    const { db } = fakeDb([target([task({ time: "12:00" })])]);
    const { send, sent } = okSender();
    await runTick(at("2026-11-23T10:59:00Z"), db, send); // 11h59
    await runTick(at("2026-11-23T11:06:00Z"), db, send); // 12h06 : trop tard
    expect(sent).toHaveLength(0);
  });

  it("ANTI-DOUBLON : le même rappel ne part qu'une fois, même si le planificateur passe plusieurs fois", async () => {
    const { db } = fakeDb([target([task({ time: "12:00" })])]);
    const { send, sent } = okSender();
    await runTick(at("2026-11-23T11:00:05Z"), db, send);
    await runTick(at("2026-11-23T11:01:05Z"), db, send); // le minuit suivant : encore dans la tolérance
    const r = await runTick(at("2026-11-23T11:02:05Z"), db, send);
    expect(sent).toHaveLength(1);
    expect(r.duplicates).toBe(1);
  });

  it("ANTI-DOUBLON : deux appels simultanés n'envoient qu'une fois", async () => {
    const { db } = fakeDb([target([task({ time: "12:00" })])]);
    const { send, sent } = okSender();
    await Promise.all([runTick(at("2026-11-23T11:00:05Z"), db, send), runTick(at("2026-11-23T11:00:06Z"), db, send)]);
    expect(sent).toHaveLength(1);
  });

  it("répétition toutes les 30 min : un envoi par créneau, jamais deux", async () => {
    const { db } = fakeDb([target([task({ time: "11:00", repeatEvery: 30, endTime: "12:00" })])]);
    const { send, sent } = okSender();
    for (const t of ["10:00", "10:15", "10:30", "10:31", "11:00", "11:20"]) await runTick(at(`2026-11-23T${t}:10Z`), db, send); // 11h00, 11h30, 12h00 Paris
    expect(sent.map((s) => s.payload.body)).toEqual(["11h00 · Hygiène — c'est l'heure !", "11h00 · Hygiène — toujours à faire (depuis 30 min) !", "11h00 · Hygiène — toujours à faire (depuis 60 min) !"]);
  });

  it("une tâche cochée arrête les rappels (option « jusqu'à ce que je coche »)", async () => {
    const t = task({ time: "11:00", repeatEvery: 30, endTime: "13:00", untilDone: true });
    const { db } = fakeDb([target([t])]);
    const { send, sent } = okSender();
    await runTick(at("2026-11-23T10:00:10Z"), db, send); // 11h00 : envoyé
    const done = fakeDb([target([t], { done: new Set(["t1@2026-11-23"]) })]);
    const r = await runTick(at("2026-11-23T10:30:10Z"), done.db, send); // 11h30 : cochée → rien
    expect(sent).toHaveLength(1);
    expect(r.skippedDone).toBe(1);
  });

  it("sans l'option, les rappels continuent même si la tâche est cochée", async () => {
    const t = task({ time: "11:00", repeatEvery: 30, endTime: "13:00", untilDone: false });
    const { db } = fakeDb([target([t], { done: new Set(["t1@2026-11-23"]) })]);
    const { send, sent } = okSender();
    await runTick(at("2026-11-23T10:30:10Z"), db, send);
    expect(sent).toHaveLength(1);
  });

  it("une tâche à 01h00 de la veille sonne à 01h00, et les répétitions passent minuit", async () => {
    const t = task({ time: "23:30", repeatEvery: 30, endTime: "01:00" });
    const { db } = fakeDb([target([t])]);
    const { send, sent } = okSender();
    for (const iso of ["2026-11-23T22:30:10Z", "2026-11-23T23:00:10Z", "2026-11-23T23:30:10Z", "2026-11-24T00:00:10Z"]) await runTick(at(iso), db, send); // 23h30, 00h00, 00h30, 01h00
    expect(sent).toHaveLength(4);
    expect(new Set(sent.map((s) => s.payload.tag))).toEqual(new Set(["t1@2026-11-23"])); // journée du lundi, même après minuit
  });

  it("respecte la pause, le planning (repos / autre équipe) et les réglages", async () => {
    const jour = task({ id: "j", team: "jour" });
    const soir = task({ id: "s", team: "soir" });
    const { send, sent } = okSender();
    const run = (t: Target) => runTick(at("2026-11-23T11:00:10Z"), fakeDb([t]).db, send);
    await run(target([task({ paused: true })])); // en pause (filtrée aussi côté base)
    await run(target([jour], { schedule: "S------" })); // lundi = Soir : tâche du jour ignorée
    await run(target([jour], { schedule: "R------" })); // repos
    expect(sent).toHaveLength(0);
    await run(target([jour, soir], { schedule: "J------" })); // équipe Jour : seulement « jour »
    expect(sent.map((s) => s.payload.tag)).toEqual(["j@2026-11-23"]);
  });

  it("supprime un abonnement expiré (410) et continue avec les autres appareils", async () => {
    const { db, removed } = fakeDb([target([task({ time: "12:00" })], { subs: [sub(1), sub(2)] })]);
    const sent: string[] = [];
    const send: Sender = async (s) => (s.endpoint.endsWith("/1") ? "gone" : (sent.push(s.endpoint), "ok"));
    const r = await runTick(at("2026-11-23T11:00:10Z"), db, send);
    expect(removed).toEqual(["https://push.example/1"]);
    expect(sent).toEqual(["https://push.example/2"]);
    expect(r.removedSubs).toBe(1);
  });

  it("heure d'hiver : un rappel à 01h30 la nuit du 24 au 25 octobre part à 01h30 heure de Paris (23h30 UTC)", async () => {
    const { db } = fakeDb([target([task({ time: "01:30" })])]);
    const { send, sent } = okSender();
    await runTick(at("2026-10-24T23:30:10Z"), db, send); // samedi 24 oct, 01h30 CEST du dimanche
    expect(sent).toHaveLength(1);
    expect(sent[0]!.payload.tag).toBe("t1@2026-10-24");
  });

  it("texte des rappels répétés : avant, à l'heure, après", () => {
    const t = task({ time: "12:00", remind: 10 });
    expect(buildSlotNotification(t, 710).body).toBe("12h00 · Hygiène — dans 10 min, prépare-toi !");
    expect(buildSlotNotification(t, 720).body).toBe("12h00 · Hygiène — c'est l'heure !");
    expect(buildSlotNotification(t, 750).body).toBe("12h00 · Hygiène — toujours à faire (depuis 30 min) !");
  });

  // ---------------------------------------------------------------- partage, relances ---
  const notice = (extra: Partial<Notice> = {}): Notice => ({ userId: "u1", subs: [sub(1)], taskId: "t1", serviceDate: "2026-11-23", title: "Sortir les poubelles", ...extra });

  it("mode « un seul » : si un collègue a pris la tâche, je ne reçois pas le rappel", async () => {
    const t = task({ time: "12:00", shareMode: "one" });
    const { send, sent } = okSender();
    const r1 = await runTick(at("2026-11-23T11:00:10Z"), fakeDb([target([t], { claims: new Map([["t1@2026-11-23", "u2"]]) })]).db, send);
    expect(sent).toHaveLength(0);
    expect(r1.skippedClaimed).toBe(1);
    // si c'est moi qui l'ai prise, je suis rappelé normalement
    await runTick(at("2026-11-23T11:00:10Z"), fakeDb([target([t], { claims: new Map([["t1@2026-11-23", "u1"]]) })]).db, send);
    expect(sent).toHaveLength(1);
  });

  it("une tâche d'une AUTRE équipe que la mienne ne sonne pas (le planning décide)", async () => {
    const soir = task({ id: "s", team: "soir" });
    const { send, sent } = okSender();
    await runTick(at("2026-11-23T11:00:10Z"), fakeDb([target([soir], { schedule: "J------" })]).db, send);
    expect(sent).toHaveLength(0);
  });

  it("planning PAS REMPLI : aucun rappel ; l'exception d'un jour précis passe avant la semaine type", async () => {
    const { send, sent } = okSender();
    const jour = task({ id: "j", team: "jour" });
    await runTick(at("2026-11-23T11:00:10Z"), fakeDb([target([jour], { schedule: null })]).db, send);
    expect(sent).toHaveLength(0);
    // semaine type « Soir » le lundi, mais exception « Jour » ce lundi-là : la tâche du jour sonne
    await runTick(at("2026-11-23T11:00:10Z"), fakeDb([target([jour], { schedule: "S------", planDays: { "2026-11-23": "J" } })]).db, send);
    expect(sent.map((x) => x.payload.tag)).toEqual(["j@2026-11-23"]);
    // semaine type « Jour », mais exception « Repos » ce lundi-là : rien
    sent.length = 0;
    await runTick(at("2026-11-23T11:00:10Z"), fakeDb([target([jour], { schedule: "J------", planDays: { "2026-11-23": "R" } })]).db, send);
    expect(sent).toHaveLength(0);
  });

  it("relance : « Rappel : titre », même lien profond, un envoi par appareil", async () => {
    const { db } = fakeDb([], { followups: { relances: [notice({ subs: [sub(1), sub(2)] })], postponed: [] } });
    const { send, sent } = okSender();
    const r = await runTick(at("2026-11-23T11:05:10Z"), db, send);
    expect(r.relances).toBe(1);
    expect(sent.map((x) => x.sub)).toEqual(["https://push.example/1", "https://push.example/2"]);
    expect(sent[0]!.payload).toEqual({ title: "🔔 Rappel : Sortir les poubelles", body: "Touche pour ouvrir la tâche.", tag: "t1@2026-11-23", url: "/taches/t1?j=2026-11-23" });
  });

  it("tâche reportée qui revient", async () => {
    const { db } = fakeDb([], { followups: { relances: [], postponed: [notice()] } });
    const { send, sent } = okSender();
    const r = await runTick(at("2026-11-23T11:05:10Z"), db, send);
    expect(r.postponed).toBe(1);
    expect(sent[0]!.payload.title).toBe("⏱️ C'est reparti : Sortir les poubelles");
  });

  it("un collègue s'en occupe : « Prénom s'en occupe : titre », même étiquette que le rappel (il le remplace)", async () => {
    const { db } = fakeDb([], { notices: { claims: [notice({ who: "Tom" })], outbox: [] } });
    const { send, sent } = okSender();
    const r = await runTick(at("2026-11-23T11:05:10Z"), db, send);
    expect(r.claims).toBe(1);
    expect(sent[0]!.payload).toMatchObject({ title: "🙌 Tom s'en occupe : Sortir les poubelles", tag: "t1@2026-11-23" });
  });

  it("appareil expiré pendant une relance : abonnement supprimé", async () => {
    const { db, removed } = fakeDb([], { followups: { relances: [notice({ subs: [sub(1), sub(2)] })], postponed: [] } });
    const send: Sender = async (s) => (s.endpoint.endsWith("/1") ? "gone" : "ok");
    const r = await runTick(at("2026-11-23T11:05:10Z"), db, send);
    expect(removed).toEqual(["https://push.example/1"]);
    expect(r.relances).toBe(1); // l'autre appareil l'a reçue
  });

  it("une tâche refusée, transmise ou abandonnée ne sonne plus", async () => {
    const { send, sent } = okSender();
    const r = await runTick(at("2026-11-23T11:00:10Z"), fakeDb([target([task({ time: "12:00" })], { outcomes: new Map([["t1@2026-11-23", "declined"]]) })]).db, send);
    expect(sent).toHaveLength(0);
    expect(r.skippedOutcome).toBe(1);
  });

  it("outbox : refus, transmission reçue, transmission refusée, sans réponse, début d'équipe", async () => {
    const out: Notice[] = [
      notice({ kind: "declined", who: "Tom", detail: "en panne" }),
      notice({ kind: "transfer", who: "Léa", detail: "Il manque 20 €", serviceDate: "2026-11-24" }),
      notice({ kind: "transfer_declined", who: "Zoé" }),
      notice({ kind: "transfer_declined", who: undefined }),
      notice({ kind: "transfer_expired", who: "Zoé" }),
      notice({ kind: "planning", who: "Léa", taskId: "", serviceDate: "2026-11-24", detail: "Demain (24/11) : Soir → Repos" }),
      notice({ kind: "courses", who: "Max", taskId: "", detail: "Salamarket : 12 achetés, 3 manquants" }),
    ];
    const { db } = fakeDb([], { notices: { claims: [], outbox: out }, followups: { relances: [], postponed: [notice({ why: "transfer", who: "Léa" })] } });
    const { send, sent } = okSender();
    const r = await runTick(at("2026-11-23T11:05:10Z"), db, send);
    expect(r.outbox).toBe(7);
    expect(sent.map((x) => [x.payload.title, x.payload.body, x.payload.url])).toEqual([
      ["📥 À toi : Sortir les poubelles", "Transmise par Léa.", "/taches/t1?j=2026-11-23"],
      ["Tom a refusé : Sortir les poubelles", "en panne", "/suivi?j=2026-11-23"], // le refus d'un caissier va au RESPONSABLE : il ouvre le suivi
      ["Léa t'a transmis : Sortir les poubelles", "Il manque 20 €", "/taches/t1?j=2026-11-24"],
      ["Zoé a refusé : Sortir les poubelles", "Touche pour voir.", "/bilan?j=2026-11-23"],
      ["La prochaine équipe a refusé : Sortir les poubelles", "Touche pour voir.", "/bilan?j=2026-11-23"],
      ["Pas de réponse : Sortir les poubelles", "Zoé n'a pas répondu. La tâche te revient.", "/bilan?j=2026-11-23"],
      ["📅 Léa a changé son planning", "Demain (24/11) : Soir → Repos", "/equipe"],
      ["🛒 Max a terminé les courses", "Salamarket : 12 achetés, 3 manquants", "/courses/comptes-rendus"],
    ]);
  });

  // -------------------------------------------------------------- bilan de fin de service ---
  // Lundi 2026-11-23. Équipe Jour : fin à 18h30 (relève) = 17h30 UTC ; bilan 15 min avant = 18h15 = 17h15 UTC.
  // Équipe Soir : fin à 02h00 le mardi = 01h00 UTC ; bilan à 01h45 = 00h45 UTC.
  const day = (extra: Partial<Task> = {}) => task({ id: "j1", title: "Compter le fond", time: "14:00", team: "jour", remind: 0, ...extra });
  const bilanTarget = (tasks: Task[], extra: Partial<Target> = {}) => target(tasks, { schedule: "J------", ...extra });

  it("équipe Jour : « Il te reste X tâches non faites » 15 min avant la relève, avec le lien du bilan", async () => {
    const { db, bilanCalls } = fakeDb([bilanTarget([day(), day({ id: "j2", title: "Ranger", time: "16:00" })])]);
    const { send, sent } = okSender();
    const r = await runTick(at("2026-11-23T17:15:10Z"), db, send); // 18h15 Paris
    expect(r.bilans).toBe(1);
    const b = sent.find((x) => x.payload.tag === "bilan:2026-11-23")!;
    expect(b.payload).toEqual({ title: "📋 Il te reste 2 tâches non faites", body: "Touche pour faire le bilan du service.", tag: "bilan:2026-11-23", url: "/bilan?j=2026-11-23&e=jour" });
    expect(bilanCalls).toEqual([{ userId: "u1", date: "2026-11-23", team: "jour", remaining: 2 }]);
  });

  it("un seul bilan par équipe et par journée, même si le planificateur repasse", async () => {
    const { db } = fakeDb([bilanTarget([day()])]);
    const { send, sent } = okSender();
    for (const t of ["17:15:10", "17:16:10", "17:17:10", "17:25:10"]) await runTick(at(`2026-11-23T${t}Z`), db, send);
    expect(sent.filter((x) => x.payload.tag === "bilan:2026-11-23")).toHaveLength(1);
  });

  it("rien avant l'heure, rien après la fin d'équipe (+5 min), rien s'il ne reste rien à faire", async () => {
    const { send, sent } = okSender();
    await runTick(at("2026-11-23T17:14:00Z"), fakeDb([bilanTarget([day()])]).db, send); // 18h14
    await runTick(at("2026-11-23T17:40:00Z"), fakeDb([bilanTarget([day()])]).db, send); // 18h40 : trop tard
    const done = fakeDb([bilanTarget([day()], { done: new Set(["j1@2026-11-23"]) })]);
    await runTick(at("2026-11-23T17:15:10Z"), done.db, send);
    expect(sent.filter((x) => x.payload.tag.startsWith("bilan"))).toHaveLength(0);
    expect(done.bilanCalls).toHaveLength(0); // pas de verrou posé : aucune notification
  });

  it("équipe Soir : fin à 2h du matin, la journée est celle de la veille (heure d'hiver : 01h45 Paris = 00h45 UTC)", async () => {
    const t = task({ id: "s1", title: "Clôture", time: "23:00", team: "soir", remind: 0 });
    const { db, bilanCalls } = fakeDb([target([t], { schedule: "S------" })]);
    const { send, sent } = okSender();
    await runTick(at("2026-11-24T00:45:10Z"), db, send);
    expect(sent.find((x) => x.payload.tag === "bilan:2026-11-23")?.payload.url).toBe("/bilan?j=2026-11-23&e=soir");
    expect(bilanCalls[0]).toMatchObject({ date: "2026-11-23", team: "soir", remaining: 1 });
  });

  it("heure d'été : l'équipe Soir finit à 02h00 Paris = 00h00 UTC, bilan à 23h45 UTC", async () => {
    // mardi 2026-07-14 (jour de service lundi 13) : 01h45 Paris (CEST) = 23h45 UTC le 13
    const t = task({ id: "s1", title: "Clôture", time: "23:00", team: "soir", remind: 0 });
    const { send, sent } = okSender();
    await runTick(at("2026-07-13T23:44:00Z"), fakeDb([target([t], { schedule: "S------" })]).db, send);
    expect(sent.filter((x) => x.payload.tag.startsWith("bilan"))).toHaveLength(0);
    await runTick(at("2026-07-13T23:45:10Z"), fakeDb([target([t], { schedule: "S------" })]).db, send);
    expect(sent.filter((x) => x.payload.tag === "bilan:2026-07-13")).toHaveLength(1);
  });

  it("le délai du bilan est un réglage : 30 min avant la fin", async () => {
    const { send, sent } = okSender();
    await runTick(at("2026-11-23T16:59:00Z"), fakeDb([bilanTarget([day()], { bilanLead: 30 })]).db, send);
    expect(sent).toHaveLength(0);
    await runTick(at("2026-11-23T17:00:10Z"), fakeDb([bilanTarget([day()], { bilanLead: 30 })]).db, send); // 18h00
    expect(sent.filter((x) => x.payload.tag.startsWith("bilan"))).toHaveLength(1);
  });

  it("ne compte PAS : faites, refusées, transmises, abandonnées, prises par un collègue, de l'autre équipe, tâche « les deux » hors de mon équipe", async () => {
    const ts = [
      day({ id: "a", title: "A faite" }),
      day({ id: "b", title: "B refusée" }),
      day({ id: "c", title: "C transmise" }),
      day({ id: "d", title: "D abandonnée" }),
      day({ id: "e", title: "E prise", shareMode: "one" }),
      day({ id: "f", title: "F équipe soir", team: "soir", time: "20:00" }),
      day({ id: "g", title: "G les deux le soir", team: "both", time: "21:00" }),
      day({ id: "h", title: "H les deux l'après-midi", team: "both", time: "15:00" }),
    ];
    const t = bilanTarget(ts, {
      done: new Set(["a@2026-11-23"]),
      outcomes: new Map([["b@2026-11-23", "declined"], ["c@2026-11-23", "handed"], ["d@2026-11-23", "abandoned"]]),
      claims: new Map([["e@2026-11-23", "u2"]]),
    });
    const { db, bilanCalls } = fakeDb([t]);
    await runTick(at("2026-11-23T17:15:10Z"), db, okSender().send);
    expect(bilanCalls[0]!.remaining).toBe(1); // seulement « H »
  });

  it("compte une tâche transmise acceptée (même hors des heures de mon équipe)", async () => {
    const own = day({ id: "s", title: "À moi", time: "15:00", team: "jour" });
    const moved = day({ id: "m", title: "Transmise", transferOnly: true, time: "10:00", team: "soir", ownerId: "u2" });
    const { db, bilanCalls } = fakeDb([bilanTarget([own], { transferTasks: [moved], transferIn: new Set(["m@2026-11-23"]) })]);
    await runTick(at("2026-11-23T17:15:10Z"), db, okSender().send);
    expect(bilanCalls[0]!.remaining).toBe(2);
  });

  it("pas de bilan sans équipe : jour de repos, ou planning non indiqué", async () => {
    const { send, sent } = okSender();
    await runTick(at("2026-11-23T17:15:10Z"), fakeDb([target([day()], { schedule: "R------" })]).db, send);
    await runTick(at("2026-11-23T17:15:10Z"), fakeDb([target([day()], { schedule: null })]).db, send);
    expect(sent.filter((x) => x.payload.tag.startsWith("bilan"))).toHaveLength(0);
  });

  it("second rappel du bilan : « Dernier rappel » avec le nombre ACTUEL ; rien s'il ne reste plus rien", async () => {
    const reminder: BilanReminder = { userId: "u1", serviceDate: "2026-11-23", team: "jour", subs: [sub(1)] };
    const { send, sent } = okSender();
    const r = await runTick(at("2026-11-23T17:25:10Z"), fakeDb([bilanTarget([day()])], { reminders: [reminder] }).db, send);
    expect(r.bilanReminders).toBe(1);
    expect(sent.find((x) => x.payload.title === "📋 Bilan du service")?.payload).toMatchObject({ body: "Il te reste 1 tâche non faite. Dernier rappel : touche pour faire le bilan.", tag: "bilan:2026-11-23", url: "/bilan?j=2026-11-23&e=jour" });
    const none = await runTick(at("2026-11-23T17:25:10Z"), fakeDb([bilanTarget([day()], { done: new Set(["j1@2026-11-23"]) })], { reminders: [reminder] }).db, okSender().send);
    expect(none.bilanReminders).toBe(0);
  });

  it("compteurs et journal d'anomalies : envois réussis, échecs, abonnement expiré", async () => {
    const base = fakeDb([target([task({ time: "12:00" })], { subs: [sub(1), sub(2), sub(3)] })]);
    const anomalies: [string, string | null, string][] = [];
    const db: TickDb = { ...base.db, anomaly: async (kind, userId, detail) => void anomalies.push([kind, userId, detail]) };
    const send: Sender = async (s) => (s.endpoint.endsWith("/1") ? "ok" : s.endpoint.endsWith("/2") ? "error" : "gone");
    const r = await runTick(at("2026-11-23T11:00:10Z"), db, send);
    expect(r).toMatchObject({ delivered: 1, failed: 1, removedSubs: 1 });
    expect(anomalies.map((a) => a[0])).toEqual(["echec_envoi", "abonnement_expire"]);
    expect(anomalies[0]![1]).toBe("u1");
    expect(JSON.stringify(anomalies)).not.toContain("push.example"); // jamais l'adresse de l'appareil
  });

  it("une écriture de journal qui échoue ne bloque jamais le planificateur", async () => {
    const base = fakeDb([target([task({ time: "12:00" })])]);
    const db: TickDb = { ...base.db, anomaly: async () => { throw new Error("base indisponible"); } };
    const r = await runTick(at("2026-11-23T11:00:10Z"), db, async () => "error");
    expect(r.failed).toBe(1);
  });

  // ------------------------------------------------ résumé de fin d'équipe pour le responsable ---
  // Relève 18h30 = 17h30 UTC (équipe Jour) ; fin du soir = 02h00 le lendemain = 01h00 UTC.
  const manager = { userId: "boss", subs: [sub(9)] };
  const summary = (): ManagerSummary => ({ total: 3, lines: [{ prenom: "Léa", count: 2 }, { prenom: "Tom", count: 1 }], managers: [manager] });

  it("à la fin de l'équipe Jour, le responsable reçoit « N tâches non faites » avec le détail par caissier", async () => {
    const { db, summaryCalls } = fakeDb([], { summary });
    const { send, sent } = okSender();
    const r = await runTick(at("2026-11-23T17:31:00Z"), db, send); // 18h31 Paris
    expect(summaryCalls).toContain("2026-11-23|jour");
    expect(r.summaries).toBe(1);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.sub).toBe("https://push.example/9");
    expect(sent[0]!.payload).toEqual({ title: "📋 Fin de l'équipe Jour : 3 tâches non faites", body: "Léa : 2 · Tom : 1", tag: "resume:2026-11-23:jour", url: "/suivi?j=2026-11-23" });
  });

  it("équipe Soir : fin à 02h00 (journée de la veille) ; rien avant la fin, ni plus de 15 min après", async () => {
    const { db, summaryCalls } = fakeDb([], { summary });
    const { send, sent } = okSender();
    await runTick(at("2026-11-24T00:59:00Z"), db, send); // 01h59 : pas encore
    expect(summaryCalls.filter((c) => c.endsWith("|soir") && c.startsWith("2026-11-23"))).toHaveLength(0);
    await runTick(at("2026-11-24T01:01:00Z"), db, send); // 02h01
    expect(summaryCalls).toContain("2026-11-23|soir");
    expect(sent.some((x) => x.payload.tag === "resume:2026-11-23:soir")).toBe(true);
    sent.length = 0;
    await runTick(at("2026-11-24T01:20:00Z"), db, send); // 02h20 : trop tard, plus d'envoi
    expect(sent.filter((x) => x.payload.tag.startsWith("resume:2026-11-23:soir"))).toHaveLength(0);
  });

  it("rien à signaler = aucune notification", async () => {
    const { db } = fakeDb([]);
    const { send, sent } = okSender();
    const r = await runTick(at("2026-11-23T17:31:00Z"), db, send);
    expect(r.summaries).toBe(0);
    expect(sent).toHaveLength(0);
  });

  // ------------------------------------------------ bilan de fin de service enregistré tout seul ---
  it("à la fin de l'équipe Jour (relève 18h30), le bilan de chaque personne du Jour s'enregistre ; pas avant", async () => {
    const { db, closeCalls } = fakeDb([]);
    const { send } = okSender();
    await runTick(at("2026-11-23T17:29:00Z"), db, send); // 18h29 : pas encore
    expect(closeCalls.filter((c) => c.endsWith("|jour") && c.startsWith("2026-11-23"))).toHaveLength(0);
    const r = await runTick(at("2026-11-23T17:31:00Z"), db, send); // 18h31
    expect(closeCalls).toContain("2026-11-23|jour");
    expect(r.closures).toBeGreaterThanOrEqual(2);
  });

  it("équipe Soir : fin à 02h00 (journée de la veille), rattrapée jusqu'à une heure après (un cron en retard ne perd rien)", async () => {
    const { db, closeCalls } = fakeDb([]);
    await runTick(at("2026-11-24T01:40:00Z"), db, okSender().send); // 02h40
    expect(closeCalls).toContain("2026-11-23|soir");
    closeCalls.length = 0;
    await runTick(at("2026-11-24T03:10:00Z"), db, okSender().send); // 04h10 : trop tard pour cet appel (la base a déjà tout)
    expect(closeCalls.filter((c) => c === "2026-11-23|soir")).toHaveLength(0);
  });
});
