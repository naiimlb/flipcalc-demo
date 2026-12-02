// Missions et tâches « Dans la journée » sur le VRAI schéma SQL : seul le responsable écrit (même par un appel direct à l'API),
// un caissier ne lit que les missions de son équipe d'après son planning, une mission ne crée ni suivi ni bilan, le verrou
// anti-doublon ne laisse partir un rappel qu'une fois.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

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
const ids = { boss: "", lea: "", tom: "", zoe: "" };
const q = (sql: string, p?: unknown[]) => db.query<Record<string, unknown>>(sql, p);
async function as<T>(uid: string | null, fn: () => Promise<T>): Promise<T> {
  await db.exec(`select set_config('request.jwt.claim.sub', '${uid ?? ""}', false); set role ${uid ? "authenticated" : "anon"};`);
  try { return await fn(); } finally { await db.exec("reset role;"); }
}
const fails = (fn: () => Promise<unknown>) => fn().then(() => null, (e: { code?: string; message: string }) => e);
const user = async (email: string, prenom: string) => (await q("insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id", [email, JSON.stringify({ prenom })])).rows[0]!.id as string;
const setWeek = (uid: string, week: string) => q("update public.settings set schedule = $2 where user_id = $1", [uid, week]);

const addMission = (uid: string, title: string, team = "both", extra = "") =>
  as(uid, () => q(`insert into public.missions (user_id, title, days, team, mode, times ${extra ? ", " + extra.split("|")[0] : ""}) values ($1, $2, '{0,1,2,3,4,5,6}', $3, 'times', '{12:00,15:00}' ${extra ? ", " + extra.split("|")[1] : ""}) returning id`, [uid, title, team]));

const titles = async (uid: string) => (await as(uid, () => q("select title from public.missions order by title"))).rows.map((r) => r.title);

beforeAll(async () => {
  db = new PGlite();
  await db.exec(STUB);
  await db.exec(readFileSync(join(__dirname, "../supabase/schema.sql"), "utf8"));
  ids.boss = await user("sam@hb.fr", "Sam");
  ids.lea = await user("lea@hb.fr", "Léa");
  ids.tom = await user("tom@hb.fr", "Tom");
  ids.zoe = await user("zoe@hb.fr", "Zoé");
  await q("update public.profiles set role = 'responsable' where id = $1", [ids.boss]);
  await setWeek(ids.lea, "JJJJJJJ");
  await setWeek(ids.tom, "SSSSSSS");
  await setWeek(ids.zoe, "RRRRRRR");
  await addMission(ids.boss, "Pour tous");
  await addMission(ids.boss, "Équipe Jour", "jour");
  await addMission(ids.boss, "Équipe Soir", "soir");
  await addMission(ids.boss, "En pause", "both", "paused|true");
  await addMission(ids.boss, "Mission de test", "both", "is_test|true");
});

describe("droits : seul le responsable écrit", () => {
  it("le responsable crée, modifie, met en pause et supprime", async () => {
    const { id } = (await addMission(ids.boss, "À modifier")).rows[0]!;
    await as(ids.boss, () => q("update public.missions set title = 'Modifiée', paused = true, updated_at = now() where id = $1", [id]));
    expect((await q("select title, paused from public.missions where id = $1", [id])).rows[0]).toEqual({ title: "Modifiée", paused: true });
    expect((await as(ids.boss, () => q("delete from public.missions where id = $1 returning id", [id]))).rows).toHaveLength(1);
  });

  it("un caissier ne peut NI créer NI modifier NI supprimer une mission, même par un appel direct", async () => {
    for (const uid of [ids.lea, ids.tom, ids.zoe]) {
      expect(await fails(() => addMission(uid, "Intruse"))).not.toBeNull();
      expect(await fails(() => as(uid, () => q("insert into public.missions (user_id, title, days, mode, times) values ($1, 'x', '{0}', 'times', '{12:00}')", [ids.boss])))).not.toBeNull(); // au nom du responsable
    }
    const target = (await q("select id from public.missions where title = 'Pour tous'")).rows[0]!.id as string;
    for (const uid of [ids.lea, ids.tom]) {
      expect((await as(uid, () => q("update public.missions set title = 'Piratée' where id = $1 returning id", [target]))).rows).toHaveLength(0);
      expect((await as(uid, () => q("delete from public.missions where id = $1 returning id", [target]))).rows).toHaveLength(0);
      expect((await as(uid, () => q("update public.missions set paused = true where id = $1 returning id", [target]))).rows).toHaveLength(0);
    }
    expect((await q("select title, paused from public.missions where id = $1", [target])).rows[0]).toEqual({ title: "Pour tous", paused: false });
  });

  it("personne ne change le propriétaire d'une mission (pas de droit sur user_id)", async () => {
    expect(await fails(() => as(ids.boss, () => q("update public.missions set user_id = $1", [ids.lea])))).not.toBeNull();
  });

  it("un visiteur non connecté n'a aucun accès", async () => {
    expect(await fails(() => as(null, () => q("select * from public.missions")))).not.toBeNull();
    expect(await fails(() => as(null, () => q("select * from public.mission_sends")))).not.toBeNull();
  });
});

describe("lecture : chaque caissier voit les missions de SON équipe d'après SON planning", () => {
  it("le responsable voit tout (sauf rien de caché)", async () => {
    expect(await titles(ids.boss)).toEqual(["En pause", "Mission de test", "Pour tous", "Équipe Jour", "Équipe Soir"].sort((a, b) => a.localeCompare(b, "fr")).sort());
  });
  it("équipe Jour : « Pour tous » et « Équipe Jour » (+ la mission en pause, que l'app n'affiche pas)", async () => {
    const t = await titles(ids.lea);
    expect(t).toContain("Pour tous");
    expect(t).toContain("Équipe Jour");
    expect(t).not.toContain("Équipe Soir");
  });
  it("équipe Soir : « Pour tous » et « Équipe Soir »", async () => {
    const t = await titles(ids.tom);
    expect(t).toContain("Équipe Soir");
    expect(t).not.toContain("Équipe Jour");
  });
  it("jour de repos / planning de repos : aucune mission lisible", async () => {
    expect(await titles(ids.zoe)).toEqual([]);
  });
  it("les missions de test ne sont jamais lisibles par un caissier", async () => {
    for (const uid of [ids.lea, ids.tom]) expect(await titles(uid)).not.toContain("Mission de test");
  });
  it("une exception de planning change ce qu'il lit (Léa passe en Soir pour un jour : sa semaine type reste Jour, elle voit toujours Jour)", async () => {
    await q("insert into public.planning_days (user_id, service_date, team, updated_by) values ($1, '2026-12-01', 'S', $1)", [ids.lea]);
    expect(await titles(ids.lea)).toContain("Équipe Soir"); // « travaille en équipe Soir quelque part » suffit à lire (l'app filtre jour par jour)
    await q("delete from public.planning_days where user_id = $1", [ids.lea]);
  });
});

describe("planificateur : missions actives et verrou anti-doublon", () => {
  it("push_missions refuse sans le secret", async () => {
    expect(await fails(() => q("select public.push_missions('mauvais')"))).not.toBeNull();
    expect(await fails(() => q("select public.push_mission_claim('mauvais', $1, $2, '2026-11-23', now())", [ids.lea, ids.boss]))).not.toBeNull();
  });
  it("push_missions ne renvoie ni les missions en pause ni celles de test", async () => {
    const list = (await q("select public.push_missions('s') as m")).rows[0]!.m as { title: string }[];
    expect(list.map((m) => m.title).sort()).toEqual(["Pour tous", "Équipe Jour", "Équipe Soir"].sort());
  });
  it("un rappel ne part qu'une fois par personne, mission, journée et créneau", async () => {
    const mid = (await q("select id from public.missions where title = 'Pour tous'")).rows[0]!.id as string;
    const claim = async (user: string, slot: string, date = "2026-11-23") => (await q("select public.push_mission_claim('s', $1, $2, $3, $4) as ok", [user, mid, date, slot])).rows[0]!.ok;
    expect(await claim(ids.lea, "2026-11-23T11:00:00Z")).toBe(true);
    expect(await claim(ids.lea, "2026-11-23T11:00:00Z")).toBe(false); // doublon
    expect(await claim(ids.lea, "2026-11-23T11:30:00Z")).toBe(true); // autre créneau
    expect(await claim(ids.tom, "2026-11-23T11:00:00Z")).toBe(true); // autre personne
    expect((await q("select count(*)::int as n from public.mission_sends")).rows[0]!.n).toBe(3);
  });
  it("le verrou est illisible et inécrivable par les utilisateurs", async () => {
    for (const uid of [ids.boss, ids.lea]) {
      expect(await fails(() => as(uid, () => q("select * from public.mission_sends")))).not.toBeNull();
      expect(await fails(() => as(uid, () => q("delete from public.mission_sends")))).not.toBeNull();
    }
  });
  it("supprimer une mission efface ses verrous (rien ne traîne)", async () => {
    const { id } = (await addMission(ids.boss, "Éphémère")).rows[0]!;
    await q("select public.push_mission_claim('s', $1, $2, '2026-11-23', now())", [ids.lea, id]);
    await as(ids.boss, () => q("delete from public.missions where id = $1", [id]));
    expect((await q("select count(*)::int as n from public.mission_sends where mission_id = $1", [id])).rows[0]!.n).toBe(0);
  });
});

describe("une mission ne crée ni case, ni statut, ni relance, ni bilan", () => {
  it("après des envois, aucune ligne de suivi n'existe nulle part", async () => {
    for (const t of ["task_done", "task_occurrences", "task_outcomes", "task_events", "task_claims", "task_transfers", "push_outbox", "service_reports"]) {
      expect((await q(`select count(*)::int as n from public.${t}`)).rows[0]!.n, t).toBe(0);
    }
  });
  it("le bilan de fin de service d'un caissier ne compte AUCUNE mission", async () => {
    await q("select public.push_close_services('s', '2026-11-23', 'jour')");
    const rows = (await q("select user_id, total, done, missed from public.service_closures where service_date = '2026-11-23'")).rows;
    expect(rows.find((r) => r.user_id === ids.lea)).toMatchObject({ total: 0, done: 0, missed: 0 });
    const sum = (await q("select public.missed_summary('2026-11-23', 'jour') as s")).rows[0]!.s as { total: number };
    expect(sum.total).toBe(0);
  });
  it("le suivi du service du responsable ne liste pas les missions", async () => {
    expect((await as(ids.boss, () => q("select * from public.service_overview('2026-11-23')"))).rows).toHaveLength(0);
  });
  it("le mode test et son nettoyage ne touchent pas aux vraies missions", async () => {
    const before = (await q("select count(*)::int as n from public.missions where not is_test")).rows[0]!.n;
    await as(ids.boss, () => q("select public.test_cleanup()"));
    expect((await q("select count(*)::int as n from public.missions where not is_test")).rows[0]!.n).toBe(before);
  });
});

describe("contraintes des missions", () => {
  const bad = (cols: string, vals: string) => fails(() => as(ids.boss, () => q(`insert into public.missions (user_id, title, ${cols}) values ($1, 'x', ${vals})`, [ids.boss])));
  it("refuse les valeurs invalides", async () => {
    expect(await bad("days, mode, times", "'{}', 'times', '{12:00}'")).not.toBeNull(); // aucun jour
    expect(await bad("days, mode, times", "'{7}', 'times', '{12:00}'")).not.toBeNull(); // jour 7
    expect(await bad("days, mode, times", "'{0}', 'times', '{}'")).not.toBeNull(); // horaires fixes sans horaire
    expect(await bad("days, mode, times", "'{0}', 'times', '{25:00}'")).not.toBeNull(); // heure invalide
    expect(await bad("days, mode", "'{0}', 'interval'")).not.toBeNull(); // intervalle sans paramètres
    expect(await bad("days, mode, every_min, start_time, end_time", "'{0}', 'interval', 2, '12:00', '18:00'")).not.toBeNull(); // trop fréquent
    expect(await bad("days, mode, every_min, start_time, end_time", "'{0}', 'interval', 30, '12:00', '99:00'")).not.toBeNull();
    expect(await bad("days, mode, times, team", "'{0}', 'times', '{12:00}', 'nuit'")).not.toBeNull();
    expect(await fails(() => as(ids.boss, () => q("insert into public.missions (user_id, title, days, mode, times) values ($1, '   ', '{0}', 'times', '{12:00}')", [ids.boss])))).not.toBeNull();
  });
  it("accepte les deux modes", async () => {
    await as(ids.boss, () => q("insert into public.missions (user_id, title, days, mode, every_min, start_time, end_time) values ($1, 'Intervalle', '{0}', 'interval', 30, '12:00', '18:00')", [ids.boss]));
    await as(ids.boss, () => q("insert into public.missions (user_id, title, days, mode, times) values ($1, 'Horaires', '{0}', 'times', '{12:00,15:00,20:00}')", [ids.boss]));
  });
});

describe("tâches « Dans la journée » et fréquence des rappels", () => {
  const ins = (uid: string, cols: string, vals: string) =>
    as(uid, () => q(`insert into public.tasks (user_id, title, category, at_time, days, ${cols}) values ($1, 't', 'Autre', '11:00', '{0,1,2,3,4,5,6}', ${vals}) returning id`, [uid]));

  it("le responsable crée une tâche sans heure, un caissier non", async () => {
    await ins(ids.boss, "no_time, remind_from, max_reminders, repeat_every", "true, '15:00', 5, 15");
    expect(await fails(() => ins(ids.lea, "no_time", "true"))).not.toBeNull();
  });
  it("répétition sans heure de fin acceptée ; maximum et heure de début contrôlés", async () => {
    await ins(ids.boss, "repeat_every", "30");
    expect(await fails(() => ins(ids.boss, "max_reminders", "0"))).not.toBeNull();
    expect(await fails(() => ins(ids.boss, "max_reminders", "101"))).not.toBeNull();
    expect(await fails(() => ins(ids.boss, "remind_from", "'25:00'"))).not.toBeNull();
  });
  it("les nouvelles colonnes sont modifiables par le responsable (droits de colonne)", async () => {
    const id = (await ins(ids.boss, "no_time", "false")).rows[0]!.id as string;
    await as(ids.boss, () => q("update public.tasks set no_time = true, remind_from = '16:00', max_reminders = 3 where id = $1", [id]));
    expect((await q("select no_time, remind_from, max_reminders from public.tasks where id = $1", [id])).rows[0]).toEqual({ no_time: true, remind_from: "16:00", max_reminders: 3 });
    expect((await as(ids.lea, () => q("update public.tasks set no_time = false where id = $1 returning id", [id]))).rows).toHaveLength(0); // un caissier : refusé
  });
  it("le bilan de l'équipe Soir compte une tâche sans heure (repère 11h) mais pas une tâche à 11h", async () => {
    await q("delete from public.tasks");
    const free = (await ins(ids.boss, "no_time, team", "true, 'both'")).rows[0]!.id as string;
    const timed = (await ins(ids.boss, "no_time, team", "false, 'both'")).rows[0]!.id as string;
    await q("delete from public.service_closures");
    await q("select public.push_close_services('s', '2026-11-23', 'soir')");
    const tom = (await q("select total from public.service_closures where user_id = $1 and service_date = '2026-11-23' and team = 'soir'", [ids.tom])).rows[0]!;
    expect(tom.total).toBe(1); // la tâche sans heure seulement
    const sum = (await q("select public.missed_summary('2026-11-23', 'soir') as s")).rows[0]!.s as { total: number };
    expect(sum.total).toBe(1);
    expect(free).not.toBe(timed);
  });
});

describe("migration", () => {
  it("se rejoue sans erreur et ne supprime aucune donnée", async () => {
    const sql = readFileSync(join(__dirname, "../supabase/migrations/2026-12-07_taches-et-missions.sql"), "utf8");
    const before = (await q("select (select count(*) from public.missions)::int as m, (select count(*) from public.tasks)::int as t")).rows[0];
    await db.exec(sql);
    await db.exec(sql);
    expect((await q("select (select count(*) from public.missions)::int as m, (select count(*) from public.tasks)::int as t")).rows[0]).toEqual(before);
    // seule suppression : le ménage des verrous techniques de plus de 4 jours (comme push_purge) ; jamais une tâche, une mission ni un statut
    const without = sql.replace(/delete from public\.mission_sends where sent_at < now\(\) - interval '4 days';/, "");
    expect(without).not.toMatch(/\bdelete\s+from\b|\bdrop\s+table\b|\btruncate\b/i);
  });
  it("aucune mission ni tâche d'exemple n'est créée par la migration", () => {
    const sql = readFileSync(join(__dirname, "../supabase/migrations/2026-12-07_taches-et-missions.sql"), "utf8");
    expect(sql).not.toMatch(/insert\s+into\s+public\.(missions|tasks)/i);
  });
});
