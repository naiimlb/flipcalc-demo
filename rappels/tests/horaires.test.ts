// Étape 6 : horaires, relève, fuseau et catégories lus depuis la FICHE du resto (rien en dur).
// Trois restos : #hb (11h → 2h, Paris, inchangé), « La Nuit » (18h → 4h, relève 22h, Paris) et « Midi » (8h → 16h, New York,
// sans passage de minuit). Même calcul côté app (TypeScript) et côté base (SQL), heure d'été et d'hiver comprises.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { pendingTasks } from "@/lib/bilan";
import { missionSlots, type Mission } from "@/lib/missions";
import { planningTimes } from "@/lib/pay";
import {
  DEFAULT_SERVICE,
  dateKey,
  handoverChoices,
  isAfterMidnight,
  isOutsideService,
  isServiceLive,
  normalizeServiceConfig,
  notificationSlots,
  occurrenceAt,
  parseDateKey,
  serviceConfig,
  serviceDate,
  serviceHourList,
  serviceHoursLabel,
  setServiceConfig,
  sortKey,
  teamEndAt,
  teamRange,
  type ServiceConfig,
} from "@/lib/service";
import { normalizeCategories, type Task } from "@/lib/types";
import { runTick, type PushPayload, type Target, type TickDb } from "@/server/push-tick";

const NUIT: ServiceConfig = { tz: "Europe/Paris", open: 1080, end: 240, prep: 1050, handover: 1320 };
const MIDI: ServiceConfig = { tz: "America/New_York", open: 480, end: 960, prep: 450, handover: 720 };
const iso = (d: Date) => d.toISOString();
const sd = (c: ServiceConfig, at: string) => dateKey(serviceDate(new Date(at), c));
const task = (extra: Partial<Task> = {}): Task => ({ id: "t", title: "Tâche", category: "Autre", time: "20:00", days: [0, 1, 2, 3, 4, 5, 6], team: "both", remind: 0, untilDone: true, paused: false, ...extra });

afterEach(() => setServiceConfig(DEFAULT_SERVICE));

describe("#hb : rien ne change (valeurs par défaut)", () => {
  it("11h → 2h, premières tâches 10h30, relève 18h30, Paris", () => {
    expect(serviceConfig()).toEqual({ tz: "Europe/Paris", open: 660, end: 120, prep: 630, handover: 1110 });
    expect(serviceHoursLabel()).toBe("11h → 2h");
    expect(teamRange("jour", 1110)).toEqual([630, 1110]);
    expect(teamRange("soir", 1080)).toEqual([1080, 1559]);
    expect(sd(DEFAULT_SERVICE, "2026-11-24T00:59:00Z")).toBe("2026-11-23"); // 01h59 → encore lundi
    expect(sd(DEFAULT_SERVICE, "2026-11-24T01:00:00Z")).toBe("2026-11-24"); // 02h00 → mardi
    expect(iso(teamEndAt("soir", 1110, parseDateKey("2026-11-23")))).toBe("2026-11-24T01:00:00.000Z");
    expect(isOutsideService("05:00")).toBe(true);
    expect(isOutsideService("10:30")).toBe(false);
  });
  it("listes : heures 10 h → 1 h, relèves 18h00 et 18h30 proposées", () => {
    expect(serviceHourList()).toEqual([10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 0, 1]);
    expect(handoverChoices()).toEqual(expect.arrayContaining([1080, 1110]));
    expect(handoverChoices().every((h) => h >= 780 && h <= 1410)).toBe(true);
  });
});

describe("La Nuit : 18h → 4h, relève 22h (le service passe minuit)", () => {
  it("après minuit, jusqu'à 4h, c'est encore la journée de la veille", () => {
    expect(sd(NUIT, "2026-11-24T02:59:00Z")).toBe("2026-11-23"); // 03h59 Paris
    expect(sd(NUIT, "2026-11-24T03:00:00Z")).toBe("2026-11-24"); // 04h00 Paris
    expect(isAfterMidnight("03:30", NUIT)).toBe(true);
    expect(isAfterMidnight("05:00", NUIT)).toBe(false);
    expect(sortKey("03:30", NUIT)).toBe(1650);
  });
  it("équipes, fin de service et heures hors service", () => {
    expect(teamRange("jour", NUIT.handover, NUIT)).toEqual([1050, 1320]);
    expect(teamRange("soir", NUIT.handover, NUIT)).toEqual([1320, 1679]);
    expect(iso(teamEndAt("jour", NUIT.handover, parseDateKey("2026-11-23"), NUIT))).toBe("2026-11-23T21:00:00.000Z");
    expect(iso(teamEndAt("soir", NUIT.handover, parseDateKey("2026-11-23"), NUIT))).toBe("2026-11-24T03:00:00.000Z");
    expect(isOutsideService("12:00", NUIT)).toBe(true);
    expect(isOutsideService("17:30", NUIT)).toBe(false);
    expect(isOutsideService("03:00", NUIT)).toBe(false);
    expect(isServiceLive(new Date("2026-11-24T02:00:00Z"), NUIT)).toBe(true); // 03h00
    expect(isServiceLive(new Date("2026-11-23T12:00:00Z"), NUIT)).toBe(false); // 13h00
  });
  it("une tâche de 03h30 tombe le lendemain matin, rappels compris", () => {
    const d = parseDateKey("2026-11-23");
    expect(iso(occurrenceAt({ time: "03:30" }, d, NUIT))).toBe("2026-11-24T02:30:00.000Z");
    const slots = notificationSlots(task({ time: "03:30", remind: 15 }), d, { svc: NUIT });
    expect(slots.map((s) => iso(s.at))).toEqual(["2026-11-24T02:15:00.000Z"]);
    // sans heure : rappel au début de l'équipe Soir (22h), pas à 11h
    const noTime = notificationSlots(task({ noTime: true, team: "soir" }), d, { team: "soir", handover: 1320, svc: NUIT });
    expect(iso(noTime[0]!.at)).toBe("2026-11-23T21:00:00.000Z");
  });
  it("le bilan de l'équipe Soir compte la tâche de 03h30, pas celle de 12h", () => {
    const tasks = [task({ id: "a", time: "03:30" }), task({ id: "b", time: "12:00" })];
    const left = pendingTasks({ tasks, uid: "u", handover: 1320, transferIn: new Set(), isDone: () => false, holder: () => undefined, outcome: () => undefined, svc: NUIT }, parseDateKey("2026-11-23"), "soir");
    expect(left.map((p) => p.task.id)).toEqual(["a"]);
  });
  it("missions et heures proposées dans « Ma paie » suivent le resto", () => {
    const m: Mission = { id: "m", title: "Tour", days: [0, 1, 2, 3, 4, 5, 6], team: "both", mode: "times", times: ["12:00", "19:00", "23:00", "03:00"], paused: false };
    expect(missionSlots(m, parseDateKey("2026-11-23"), "soir", 1320, NUIT).map((s) => s.ext)).toEqual([1380, 1620]);
    expect(missionSlots(m, parseDateKey("2026-11-23"), "jour", 1320, NUIT).map((s) => s.ext)).toEqual([1140]);
    expect(planningTimes({ week: "SSSSSSS", days: {} }, "2026-11-23", 1320, NUIT)).toEqual({ start: "22:00", end: "04:00" });
    expect(planningTimes({ week: "JJJJJJJ", days: {} }, "2026-11-23", 1320, NUIT)).toEqual({ start: "18:00", end: "22:00" });
  });
  it("le resto actif de l'app : listes et libellés", () => {
    setServiceConfig(NUIT);
    expect(serviceHoursLabel()).toBe("18h → 4h");
    expect(serviceHourList()).toEqual([17, 18, 19, 20, 21, 22, 23, 0, 1, 2, 3]);
    expect(handoverChoices()).toEqual([1200, 1230, 1260, 1290, 1320, 1350, 1380, 1410]);
    expect(dateKey(serviceDate(new Date("2026-11-24T02:00:00Z")))).toBe("2026-11-23");
  });
});

describe("Midi (New York) : 8h → 16h, sans passage de minuit", () => {
  it("la journée change à minuit, rien n'est « après minuit »", () => {
    expect(sd(MIDI, "2026-11-24T04:59:00Z")).toBe("2026-11-23"); // 23h59 à New York
    expect(sd(MIDI, "2026-11-24T05:00:00Z")).toBe("2026-11-24"); // 00h00 à New York
    expect(isAfterMidnight("01:00", MIDI)).toBe(false);
    expect(isOutsideService("17:00", MIDI)).toBe(true);
    expect(isOutsideService("01:00", MIDI)).toBe(true);
    expect(teamRange("soir", 720, MIDI)).toEqual([720, 959]);
  });
  it("heure d'été américaine (8 mars 2026) et d'hiver (1er novembre 2026)", () => {
    expect(iso(teamEndAt("soir", 720, parseDateKey("2026-03-07"), MIDI))).toBe("2026-03-07T21:00:00.000Z"); // 16h EST
    expect(iso(teamEndAt("soir", 720, parseDateKey("2026-03-08"), MIDI))).toBe("2026-03-08T20:00:00.000Z"); // 16h EDT
    expect(iso(occurrenceAt({ time: "08:00" }, parseDateKey("2026-10-31"), MIDI))).toBe("2026-10-31T12:00:00.000Z"); // EDT
    expect(iso(occurrenceAt({ time: "08:00" }, parseDateKey("2026-11-01"), MIDI))).toBe("2026-11-01T13:00:00.000Z"); // EST
  });
});

describe("fiche invalide : jamais de calcul faux", () => {
  it("valeur absente ou fausse → celle de #hb ; relève hors service → au milieu", () => {
    expect(normalizeServiceConfig(null)).toEqual(DEFAULT_SERVICE);
    expect(normalizeServiceConfig({ tz: "Mars/Olympus", open: 9999, end: -3 })).toEqual(DEFAULT_SERVICE);
    expect(normalizeServiceConfig({ ...NUIT, prep: 1200 }).prep).toBe(1080); // premières tâches ramenées à l'ouverture
    expect(normalizeServiceConfig({ ...MIDI, handover: 1300 }).handover).toBe(720); // milieu de 8h → 16h
  });
  it("catégories : propres, sans doublon, « Autre » toujours en dernier", () => {
    expect(normalizeCategories(undefined)).toEqual(["Caisse", "Salle", "Stock", "Hygiène", "Autre"]);
    expect(normalizeCategories([" Bar ", "Cuisine", "Bar", "", "Autre", 3])).toEqual(["Bar", "Cuisine", "Autre"]);
  });
});

describe("planificateur : chaque personne à l'heure de SON resto", () => {
  const sub = { endpoint: "e", p256dh: "k", auth: "a" };
  const target = (userId: string, svc: ServiceConfig | undefined, t: Task, schedule = "SSSSSSS"): Target => ({ userId, schedule, subs: [sub], tasks: [t], done: new Set(), claims: new Map(), outcomes: new Map(), handover: svc?.handover ?? 1110, svc, bilanLead: 15, transferTasks: [], transferIn: new Set() });
  const make = (targets: Target[]) => {
    const sent: { user: string; p: PushPayload }[] = [];
    const db: TickDb = {
      loadTargets: async () => targets,
      claim: async () => true,
      removeSubscription: async () => undefined,
      followups: async () => ({ relances: [], postponed: [] }),
      notices: async () => ({ claims: [], outbox: [] }),
      bilanClaim: async () => true,
      bilanReminders: async () => [],
    };
    let who = "";
    const send = async (_s: unknown, p: PushPayload) => (sent.push({ user: who, p }), "ok" as const);
    return { db, sent, run: async (at: string) => { for (const t of targets) { who = t.userId; await runTick(new Date(at), { ...db, loadTargets: async () => [t] }, send as never); } } };
  };
  it("03h30 à Paris : pour La Nuit, c'est la journée de la veille ; pour #hb (fermé), celle du jour", async () => {
    const x = make([target("nina", NUIT, task({ id: "n", time: "03:30" })), target("lea", undefined, task({ id: "h", time: "03:30" }))]);
    await x.run("2026-11-24T02:30:00Z");
    expect(x.sent.map((s) => `${s.user}:${s.p.tag}`)).toEqual(["nina:n@2026-11-23", "lea:h@2026-11-24"]);
  });
  it("New York : le rappel de 10h part à 15h UTC (hiver), pas à 9h UTC", async () => {
    const x = make([target("joe", MIDI, task({ id: "j", time: "10:00" }), "JJJJJJJ")]);
    await x.run("2026-11-23T09:00:00Z");
    expect(x.sent).toHaveLength(0);
    await x.run("2026-11-23T15:00:00Z");
    expect(x.sent.map((s) => s.p.tag)).toEqual(["j@2026-11-23"]);
  });
});

// --------------------------------------------------------------------------------- base (vrai schéma) ---
const STUB = `
  create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}'::jsonb);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create schema vault; create table vault.decrypted_secrets (name text, decrypted_secret text); insert into vault.decrypted_secrets values ('hb_cron_secret', 's');
  create role anon nologin; create role authenticated nologin;
  grant usage on schema public, auth to anon, authenticated; grant execute on function auth.uid() to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
`;
let db: PGlite;
const r = { hb: "", nuit: "", midi: "" };
const u = { sam: "", nora: "", nina: "" };
const q = (sql: string, p?: unknown[]) => db.query<Record<string, unknown>>(sql, p);
const one = async (sql: string, p?: unknown[]) => (await q(sql, p)).rows[0]!;
const val = async (sql: string, p?: unknown[]) => Object.values(await one(sql, p))[0];
async function as<T>(uid: string, fn: () => Promise<T>): Promise<T> {
  await db.exec(`select set_config('request.jwt.claim.sub', '${uid}', false); set role authenticated;`);
  try { return await fn(); } finally { await db.exec("reset role; select set_config('request.jwt.claim.sub', '', false);"); }
}
const fails = (fn: () => Promise<unknown>) => fn().then(() => false, () => true);
const user = async (email: string, prenom: string) => (await q("insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id", [email, JSON.stringify({ prenom })])).rows[0]!.id as string;
const isoOf = (v: unknown) => new Date(v as string).toISOString();

describe("base : la fiche du resto décide", () => {
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(STUB);
    await db.exec(readFileSync(join(__dirname, "../supabase/schema.sql"), "utf8"));
    r.hb = (await one("select id from public.restaurants where slug = 'hb'")).id as string;
    r.nuit = (await one("insert into public.restaurants (slug, nom, ouverture_min, fin_service_min, prep_min, releve_min, categories) values ('la-nuit', 'La Nuit', 1080, 240, 1050, 1320, '{Cuisine, Bar}') returning id")).id as string;
    r.midi = (await one("insert into public.restaurants (slug, nom, fuseau, ouverture_min, fin_service_min, prep_min, releve_min) values ('midi', 'Midi', 'America/New_York', 480, 960, 450, 720) returning id")).id as string;
    u.sam = await user("sam@hb.fr", "Sam");
    u.nora = await user("nora@nuit.fr", "Nora");
    u.nina = await user("nina@nuit.fr", "Nina");
    await q("update public.profiles set role = 'responsable' where id = $1", [u.sam]);
    for (const [uid, role] of [[u.nora, "responsable"], [u.nina, "caissier"]] as const) {
      await q("insert into public.membres (restaurant_id, user_id, role) values ($1, $2, $3)", [r.nuit, uid, role]);
      await q("delete from public.membres where restaurant_id = $1 and user_id = $2", [r.hb, uid]);
    }
    await q("update public.settings set schedule = 'SSSSSSS' where user_id = $1", [u.nina]);
  });

  it("#hb : journée de service, fin d'équipe et catégories inchangées", async () => {
    expect(await val("select public.service_date_of($1, '2026-11-24T00:59:00Z')::text", [r.hb])).toBe("2026-11-23");
    expect(await val("select public.service_date_of($1, '2026-11-24T01:00:00Z')::text", [r.hb])).toBe("2026-11-24");
    expect(isoOf(await val("select public.team_end_at($1, '2026-11-23', 'soir')", [r.hb]))).toBe("2026-11-24T01:00:00.000Z");
    expect(await val("select public.time_key_resto($1, '01:30')", [r.hb])).toBe(1530);
    expect(await val("select categories from public.restaurants where id = $1", [r.hb])).toEqual(["Caisse", "Salle", "Stock", "Hygiène", "Autre"]);
    // sans compte (planificateur) : heures de #hb, comme avant
    expect(await val("select public.current_service_date() = public.service_date_of($1, now())", [r.hb])).toBe(true);
  });

  it("La Nuit : jusqu'à 4h c'est la veille ; fin de l'équipe Soir à 4h", async () => {
    expect(await val("select public.service_date_of($1, '2026-11-24T02:59:00Z')::text", [r.nuit])).toBe("2026-11-23");
    expect(await val("select public.service_date_of($1, '2026-11-24T03:00:00Z')::text", [r.nuit])).toBe("2026-11-24");
    expect(isoOf(await val("select public.team_end_at($1, '2026-11-23', 'jour')", [r.nuit]))).toBe("2026-11-23T21:00:00.000Z");
    expect(isoOf(await val("select public.team_end_at($1, '2026-11-23', 'soir')", [r.nuit]))).toBe("2026-11-24T03:00:00.000Z");
    expect(await val("select public.time_key_resto($1, '03:30')", [r.nuit])).toBe(1650);
    // la journée « en cours » d'une personne : celle de SON resto
    expect(await as(u.nina, () => val("select public.current_service_date() = public.service_date_of($1, now())", [r.nuit]))).toBe(true);
  });

  it("Midi (New York) : à son heure, été comme hiver, sans passage de minuit", async () => {
    expect(await val("select public.service_date_of($1, '2026-11-24T04:59:00Z')::text", [r.midi])).toBe("2026-11-23");
    expect(await val("select public.service_date_of($1, '2026-11-24T05:00:00Z')::text", [r.midi])).toBe("2026-11-24");
    expect(isoOf(await val("select public.team_end_at($1, '2026-03-07', 'soir')", [r.midi]))).toBe("2026-03-07T21:00:00.000Z");
    expect(isoOf(await val("select public.team_end_at($1, '2026-03-08', 'soir')", [r.midi]))).toBe("2026-03-08T20:00:00.000Z");
    expect(await val("select public.time_key_resto($1, '01:00')", [r.midi])).toBe(60);
  });

  it("la fiche refuse les horaires impossibles et range les catégories", async () => {
    expect(await fails(() => q("update public.restaurants set fuseau = 'Mars/Olympus' where id = $1", [r.midi]))).toBe(true);
    expect(await fails(() => q("update public.restaurants set releve_min = 1000 where id = $1", [r.midi]))).toBe(true); // après la fin (16h)
    expect(await fails(() => q("update public.restaurants set prep_min = 500 where id = $1", [r.midi]))).toBe(true); // après l'ouverture
    expect(await fails(() => q("update public.restaurants set fin_service_min = 500 where id = $1", [r.midi]))).toBe(true); // 20 min de service
    await q("update public.restaurants set categories = '{\" Plonge \", Plonge, Autre, \"\", Salle}' where id = $1", [r.midi]);
    expect(await val("select categories from public.restaurants where id = $1", [r.midi])).toEqual(["Plonge", "Salle", "Autre"]);
  });

  it("relève : réglable par le responsable, dans le service de SON resto", async () => {
    expect(await as(u.nora, () => fails(() => q("select public.set_handover(1110)")))).toBe(true); // 18h30 : moins d'1 h après 18h
    expect(await as(u.nora, () => fails(() => q("select public.set_handover(1385)")))).toBe(true); // pas un quart d'heure
    expect(await as(u.nina, () => fails(() => q("select public.set_handover(1380)")))).toBe(true); // caissière
    await as(u.nora, () => q("select public.set_handover(1380)"));
    expect(await as(u.nina, () => val("select public.get_handover()"))).toBe(1380);
    expect(await val("select releve_min from public.restaurants where id = $1", [r.hb])).toBe(1110); // #hb n'a pas bougé
    await as(u.sam, () => q("select public.set_handover(1080)")); // #hb garde ses choix
    await as(u.sam, () => q("select public.set_handover(1110)"));
    await as(u.nora, () => q("select public.set_handover(1320)"));
  });

  it("catégories des tâches : celles du resto (et « Autre »)", async () => {
    const add = (uid: string, cat: string) => as(uid, () => fails(() => q("insert into public.tasks (user_id, title, category, at_time, days, team) values ($1, 'x', $2, '20:00', '{0}', 'both')", [uid, cat])));
    expect(await add(u.nora, "Cuisine")).toBe(false);
    expect(await add(u.nora, "Autre")).toBe(false);
    expect(await add(u.nora, "Caisse")).toBe(true); // pas dans la fiche de La Nuit
    expect(await add(u.sam, "Caisse")).toBe(false);
    expect(await add(u.sam, "Cuisine")).toBe(true);
    // une catégorie retirée de la fiche : la tâche reste modifiable tant qu'on ne change pas sa catégorie
    const id = (await as(u.nora, () => one("insert into public.tasks (user_id, title, category, at_time, days, team) values ($1, 'Bar', 'Bar', '20:00', '{0}', 'both') returning id", [u.nora]))).id;
    await q("update public.restaurants set categories = '{Cuisine}' where id = $1", [r.nuit]);
    expect(await as(u.nora, () => fails(() => q("update public.tasks set title = 'Bar (renommé)' where id = $1", [id])))).toBe(false);
    expect(await as(u.nora, () => fails(() => q("update public.tasks set category = 'Cuisine' where id = $1", [id])))).toBe(false);
    expect(await as(u.nora, () => fails(() => q("update public.tasks set category = 'Bar' where id = $1", [id])))).toBe(true); // retirée : on ne peut plus la choisir
    await q("update public.restaurants set categories = '{Cuisine, Bar}' where id = $1", [r.nuit]);
  });

  it("bilan de fin de service : la tâche de 03h30 compte pour l'équipe Soir de La Nuit", async () => {
    await as(u.nora, () => q("insert into public.tasks (user_id, title, category, at_time, days, team) values ($1, 'Fermer la cuisine', 'Cuisine', '03:30', '{0,1,2,3,4,5,6}', 'soir')", [u.nora]));
    await q("select public.push_close_services_resto('s', '2026-11-23', 'soir', $1)", [r.nuit]);
    const c = await one("select missed, missed_tasks from public.service_closures where user_id = $1 and service_date = '2026-11-23' and team = 'soir'", [u.nina]);
    expect((c.missed_tasks as { title: string }[]).map((x) => x.title)).toContain("Fermer la cuisine");
  });

  it("le planificateur reçoit les horaires de chaque resto", async () => {
    const d = (await val("select public.push_tick_data('s', '{2026-11-23}')")) as { restaurants: Record<string, unknown>[] };
    const nuit = d.restaurants.find((x) => x.id === r.nuit)!;
    expect(nuit).toMatchObject({ fuseau: "Europe/Paris", ouverture_min: 1080, fin_service_min: 240, prep_min: 1050, handover: 1320 });
  });
});
