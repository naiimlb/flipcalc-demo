// Rôles et planning : seul le RESPONSABLE gère les tâches, chaque caissier remplit son planning et ne reçoit que
// ce qui correspond. Teste le VRAI schéma SQL (supabase/schema.sql) dans PGlite, comme tests/rls.test.ts.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

const STUB = `
  create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}'::jsonb);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create schema vault;
  create table vault.decrypted_secrets (name text, decrypted_secret text);
  insert into vault.decrypted_secrets values ('hb_cron_secret', 'secret-de-test');
  create role anon nologin; create role authenticated nologin;
  grant usage on schema public, auth to anon, authenticated;
  grant execute on function auth.uid() to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
`;
const SECRET = "secret-de-test";

let db: PGlite;
const ids = { boss: "", lea: "", tom: "", zoe: "" };
let today = "";
let tomorrow = "";
let yesterday = "";
let inTwoDays = "";

async function as<T>(userId: string | null, fn: () => Promise<T>): Promise<T> {
  await db.exec(`select set_config('request.jwt.claim.sub', '${userId ?? ""}', false); set role ${userId ? "authenticated" : "anon"};`);
  try {
    return await fn();
  } finally {
    await db.exec("reset role;");
  }
}
const q = (sql: string, params?: unknown[]) => db.query<Record<string, unknown>>(sql, params);
const fails = async (fn: () => Promise<unknown>) => {
  try {
    await fn();
    return false;
  } catch {
    return true;
  }
};
const newUser = async (email: string, prenom: string) => (await q("insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id", [email, JSON.stringify({ prenom })])).rows[0]!.id as string;
/** Une tâche du RESPONSABLE (comme le fait l'app). */
const mkTask = async (title: string, team: "jour" | "soir" | "both", extra: { target?: string | null; time?: string; mode?: string } = {}) =>
  (await q(
    "insert into public.tasks (user_id, title, category, at_time, days, team, target_user, share_mode) values ($1, $2, 'Autre', $3, '{0,1,2,3,4,5,6}', $4, $5, $6) returning id",
    [ids.boss, title, extra.time ?? "15:00", team, extra.target ?? null, extra.mode ?? "each"],
  )).rows[0]!.id as string;
const setWeek = (user: string, schedule: string | null) => q("update public.settings set schedule = $2 where user_id = $1", [user, schedule]);
const titlesOf = async (user: string) => (await as(user, () => q("select title from public.tasks order by title"))).rows.map((r) => r.title as string);
const receives = async (user: string, task: string, date: string) => (await q("select public.receives_task($1, $2, $3::date) as r", [user, task, date])).rows[0]!.r as boolean;
const planningNotices = async (user: string) => (await q("select who, detail, service_date::text as d from public.push_outbox where kind = 'planning' and user_id = $1 order by id", [user])).rows;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(STUB);
  await db.exec(readFileSync(join(__dirname, "../supabase/schema.sql"), "utf8"));
  ids.boss = await newUser("sam@hb.fr", "Sam");
  ids.lea = await newUser("lea@hb.fr", "Léa");
  ids.tom = await newUser("tom@hb.fr", "Tom");
  ids.zoe = await newUser("zoe@hb.fr", "Zoé");
  await q("update public.profiles set role = 'responsable' where id = $1", [ids.boss]);
  const d = async (n: number) => (await q("select (public.current_service_date() + $1::int)::text as d", [n])).rows[0]!.d as string;
  today = await d(0);
  tomorrow = await d(1);
  yesterday = await d(-1);
  inTwoDays = await d(2);
});

describe("seul le responsable crée, modifie, duplique et supprime les tâches", () => {
  it("un caissier ne peut PAS créer de tâche (même directement par l'API)", async () => {
    expect(await fails(() => as(ids.lea, () => q("insert into public.tasks (user_id, title, category, at_time, days, team) values ($1, 'Pirate', 'Autre', '12:00', '{0}', 'soir')", [ids.lea])))).toBe(true);
    expect(await fails(() => as(ids.lea, () => q("insert into public.tasks (user_id, title, category, at_time, days, team) values ($1, 'Faux', 'Autre', '12:00', '{0}', 'soir')", [ids.boss])))).toBe(true);
    expect((await q("select count(*)::int as n from public.tasks where title in ('Pirate', 'Faux')")).rows[0]!.n).toBe(0);
  });

  it("le responsable crée une tâche, puis la modifie, la met en pause et la supprime", async () => {
    const id = await as(ids.boss, async () => (await q("insert into public.tasks (user_id, title, category, at_time, days, team) values ($1, 'Vérifier la caisse', 'Caisse', '22:30', '{0,1,2,3,4,5,6}', 'soir') returning id", [ids.boss])).rows[0]!.id as string);
    await as(ids.boss, () => q("update public.tasks set title = 'Vérifier la caisse du soir', paused = true where id = $1", [id]));
    expect((await q("select title, paused from public.tasks where id = $1", [id])).rows[0]).toEqual({ title: "Vérifier la caisse du soir", paused: true });
    await as(ids.boss, () => q("delete from public.tasks where id = $1", [id]));
    expect((await q("select count(*)::int as n from public.tasks where id = $1", [id])).rows[0]!.n).toBe(0);
  });

  it("un caissier ne peut ni modifier, ni mettre en pause, ni supprimer une tâche qu'il reçoit", async () => {
    await setWeek(ids.lea, "SSSSSSS");
    const t = await mkTask("Compter le fond de caisse", "soir");
    await as(ids.lea, async () => {
      expect((await q("update public.tasks set title = 'piraté' where id = $1 returning id", [t])).rows).toHaveLength(0);
      expect((await q("update public.tasks set paused = true where id = $1 returning id", [t])).rows).toHaveLength(0);
      expect((await q("delete from public.tasks where id = $1 returning id", [t])).rows).toHaveLength(0);
    });
    expect((await q("select title, paused from public.tasks where id = $1", [t])).rows[0]).toEqual({ title: "Compter le fond de caisse", paused: false });
  });

  it("le partage libre disparaît : un caissier ne peut pas partager, et ne voit pas la liste de ses collègues", async () => {
    const t = await mkTask("Vider les bacs", "soir");
    expect(await fails(() => as(ids.lea, () => q("select public.share_task($1, array[$2]::uuid[], 'each')", [t, ids.tom])))).toBe(true);
    expect((await as(ids.lea, () => q("select * from public.colleagues()"))).rows).toEqual([]); // la liste est vide pour un caissier
    expect(await fails(() => as(ids.lea, () => q("select * from public.share_overview($1, $2)", [t, today])))).toBe(true);
  });

  it("un caissier ne peut pas se donner le rôle responsable", async () => {
    await as(ids.lea, () => q("update public.profiles set role = 'responsable' where id = $1", [ids.lea]).catch(() => undefined));
    expect((await q("select role from public.profiles where id = $1", [ids.lea])).rows[0]!.role).toBe("caissier");
  });
});

describe("les tâches arrivent d'après le planning du caissier", () => {
  let soir = "";
  let jour = "";
  let both = "";
  beforeAll(async () => {
    await q("delete from public.tasks");
    await setWeek(ids.lea, "SSSSSSS");
    await setWeek(ids.tom, "JJJJJJJ");
    await setWeek(ids.zoe, null); // planning pas rempli
    soir = await mkTask("Équipe Soir seulement", "soir");
    jour = await mkTask("Équipe Jour seulement", "jour");
    both = await mkTask("Les deux équipes", "both");
    await mkTask("Rien que pour Léa", "both", { target: ids.lea });
  });

  it("chacun voit les tâches de son équipe, et celles qui le visent", async () => {
    expect(await titlesOf(ids.lea)).toEqual(["Les deux équipes", "Rien que pour Léa", "Équipe Soir seulement"]);
    expect(await titlesOf(ids.tom)).toEqual(["Les deux équipes", "Équipe Jour seulement"]);
  });

  it("planning pas rempli = aucune tâche reçue", async () => {
    expect(await titlesOf(ids.zoe)).toEqual([]);
    for (const t of [soir, jour, both]) expect(await receives(ids.zoe, t, today)).toBe(false);
  });

  it("le responsable voit tout", async () => {
    expect((await titlesOf(ids.boss)).length).toBe(4);
  });

  it("repos = rien ce jour-là ; l'exception d'un jour change l'équipe de ce jour seulement", async () => {
    expect(await receives(ids.lea, soir, tomorrow)).toBe(true);
    await as(ids.lea, () => q("insert into public.planning_days (user_id, service_date, team) values ($1, $2, 'R')", [ids.lea, tomorrow]));
    expect(await receives(ids.lea, soir, tomorrow)).toBe(false);
    expect(await receives(ids.lea, both, tomorrow)).toBe(false);
    expect(await receives(ids.lea, soir, today)).toBe(true); // les autres jours ne changent pas
    // exception « Jour » un autre jour : elle reçoit l'équipe Jour ce jour-là
    await as(ids.lea, () => q("insert into public.planning_days (user_id, service_date, team) values ($1, $2, 'J')", [ids.lea, inTwoDays]));
    expect(await receives(ids.lea, jour, inTwoDays)).toBe(true);
    expect(await receives(ids.lea, soir, inTwoDays)).toBe(false);
  });

  it("un caissier en repos ne peut pas agir sur la tâche ce jour-là (« non autorisé »)", async () => {
    expect(await fails(() => as(ids.lea, () => q("select public.occ_act($1, $2, 'done')", [soir, tomorrow])))).toBe(true);
    const ok = (await as(ids.lea, () => q("select public.occ_act($1, $2, 'seen') as r", [soir, today]))).rows[0]!.r as { ok: boolean };
    expect(ok.ok).toBe(true);
  });

  it("une tâche mise en pause ou archivée n'arrive plus à personne ; archivée = invisible pour les caissiers", async () => {
    const t = await mkTask("À archiver", "soir");
    expect(await titlesOf(ids.lea)).toContain("À archiver");
    await q("update public.tasks set paused = true where id = $1", [t]);
    expect(await receives(ids.lea, t, today)).toBe(false);
    await q("update public.tasks set paused = false, archived = true where id = $1", [t]);
    expect(await titlesOf(ids.lea)).not.toContain("À archiver");
    expect(await titlesOf(ids.boss)).toContain("À archiver"); // le responsable la retrouve
  });

  it("une tâche de test n'arrive jamais à un vrai caissier", async () => {
    const t = (await q("insert into public.tasks (user_id, title, category, at_time, days, team, is_test) values ($1, 'Test', 'Autre', '12:00', '{0,1,2,3,4,5,6}', 'both', true) returning id", [ids.boss])).rows[0]!.id as string;
    expect(await receives(ids.lea, t, today)).toBe(false);
    expect(await titlesOf(ids.lea)).not.toContain("Test");
  });
});

describe("planning : chacun le sien, jamais un jour passé", () => {
  it("un caissier ne peut écrire que son propre planning", async () => {
    expect(await fails(() => as(ids.lea, () => q("insert into public.planning_days (user_id, service_date, team) values ($1, $2, 'J')", [ids.tom, inTwoDays])))).toBe(true);
    expect((await as(ids.lea, () => q("select user_id from public.planning_days"))).rows.every((r) => r.user_id === ids.lea)).toBe(true);
    await as(ids.lea, () => q("update public.settings set schedule = 'JJJJJJJ' where user_id = $1", [ids.tom]));
    expect((await q("select schedule from public.settings where user_id = $1", [ids.tom])).rows[0]!.schedule).toBe("JJJJJJJ"); // inchangé
  });

  it("il ne peut pas modifier un jour passé, ni en ajouter", async () => {
    expect(await fails(() => as(ids.lea, () => q("insert into public.planning_days (user_id, service_date, team) values ($1, $2, 'R')", [ids.lea, yesterday])))).toBe(true);
    await q("insert into public.planning_days (user_id, service_date, team, frozen) values ($1, $2, 'S', true)", [ids.lea, yesterday]);
    await as(ids.lea, () => q("update public.planning_days set team = 'R' where user_id = $1 and service_date = $2", [ids.lea, yesterday]));
    await as(ids.lea, () => q("delete from public.planning_days where user_id = $1 and service_date = $2", [ids.lea, yesterday]));
    expect((await q("select team from public.planning_days where user_id = $1 and service_date = $2", [ids.lea, yesterday])).rows).toEqual([{ team: "S" }]);
  });

  it("changer la semaine type FIGE les jours passés (ils ne changent jamais)", async () => {
    await setWeek(ids.tom, "JJJJJJJ");
    await setWeek(ids.tom, "SSSSSSS");
    const frozen = await q("select team, frozen from public.planning_days where user_id = $1 and service_date = $2", [ids.tom, yesterday]);
    expect(frozen.rows).toEqual([{ team: "J", frozen: true }]);
    await setWeek(ids.tom, "JJJJJJJ");
  });

  it("le responsable lit le planning de toute l'équipe et le corrige ; un caissier ne le peut pas", async () => {
    const rows = (await as(ids.boss, () => q("select user_id, prenom, service_date::text as d, team from public.team_planning($1::date, 3)", [today]))).rows;
    expect(new Set(rows.map((r) => r.prenom))).toEqual(new Set(["Léa", "Tom", "Zoé", "Sam"])); // le responsable travaille aussi : il a sa ligne
    expect(rows.filter((r) => r.prenom === "Zoé").every((r) => r.team === null)).toBe(true); // pas rempli → mis en évidence côté écran
    expect(await fails(() => as(ids.lea, () => q("select * from public.team_planning($1::date, 3)", [today])))).toBe(true);
    await as(ids.boss, () => q("select public.planning_set_day($1, $2::date, 'S')", [ids.zoe, today]));
    expect((await q("select public.plan_letter($1, $2::date) as l", [ids.zoe, today])).rows[0]!.l).toBe("S");
    await as(ids.boss, () => q("select public.planning_set_day($1, $2::date, null)", [ids.zoe, today])); // retire l'exception
    expect((await q("select public.plan_letter($1, $2::date) as l", [ids.zoe, today])).rows[0]!.l).toBe(null);
    expect(await fails(() => as(ids.lea, () => q("select public.planning_set_day($1, $2::date, 'R')", [ids.tom, today])))).toBe(true);
    expect(await fails(() => as(ids.lea, () => q("select public.planning_set_week($1, 'RRRRRRR')", [ids.tom])))).toBe(true);
    await as(ids.boss, () => q("select public.planning_set_week($1, 'JJJJJ--')", [ids.zoe]));
    expect((await q("select schedule from public.settings where user_id = $1", [ids.zoe])).rows[0]!.schedule).toBe("JJJJJ--");
    await setWeek(ids.zoe, null);
  });
});

describe("historique du planning et notification du responsable", () => {
  beforeAll(async () => {
    await q("delete from public.planning_log");
    await q("delete from public.push_outbox");
    await q("delete from public.planning_days where user_id = $1", [ids.tom]);
    await setWeek(ids.tom, "SSSSSSS");
    await q("delete from public.push_outbox");
    await q("delete from public.planning_log");
  });

  it("un changement pour AUJOURD'HUI ou DEMAIN prévient le responsable ; après-demain, non", async () => {
    await as(ids.tom, () => q("insert into public.planning_days (user_id, service_date, team) values ($1, $2, 'R')", [ids.tom, today]));
    await as(ids.tom, () => q("insert into public.planning_days (user_id, service_date, team) values ($1, $2, 'J')", [ids.tom, tomorrow]));
    await as(ids.tom, () => q("insert into public.planning_days (user_id, service_date, team) values ($1, $2, 'J')", [ids.tom, inTwoDays]));
    const n = await planningNotices(ids.boss);
    expect(n.map((x) => x.d).sort()).toEqual([today, tomorrow].sort());
    expect(n.every((x) => x.who === "Tom")).toBe(true);
    expect(n.find((x) => x.d === today)!.detail).toContain("Soir → Repos");
    expect(n.find((x) => x.d === tomorrow)!.detail).toContain("Soir → Jour");
    expect(await planningNotices(ids.lea)).toEqual([]); // les caissiers ne sont jamais prévenus
  });

  it("pas de notification quand le responsable corrige lui-même, ni quand rien ne change", async () => {
    await q("delete from public.push_outbox");
    await as(ids.boss, () => q("select public.planning_set_day($1, $2::date, 'J')", [ids.tom, today]));
    await as(ids.tom, () => q("update public.planning_days set team = 'J' where user_id = $1 and service_date = $2", [ids.tom, tomorrow])); // identique : rien
    expect(await planningNotices(ids.boss)).toEqual([]);
  });

  it("le réglage « me prévenir » peut être coupé", async () => {
    await q("update public.settings set manager_notify = false where user_id = $1", [ids.boss]);
    await as(ids.tom, () => q("update public.planning_days set team = 'S' where user_id = $1 and service_date = $2", [ids.tom, tomorrow]));
    expect(await planningNotices(ids.boss)).toEqual([]);
    await q("update public.settings set manager_notify = true where user_id = $1", [ids.boss]);
  });

  it("l'historique garde qui, quand, avant / après ; le responsable lit tout, un caissier le sien", async () => {
    const all = (await as(ids.boss, () => q("select prenom, actor, before_team, after_team from public.planning_history(null, 50)"))).rows;
    expect(all.length).toBeGreaterThanOrEqual(3);
    expect(all.some((r) => r.prenom === "Tom" && r.actor === "Tom" && r.before_team === "S" && r.after_team === "R")).toBe(true);
    expect(all.some((r) => r.actor === "Sam")).toBe(true); // la correction du responsable est tracée aussi
    const own = (await as(ids.tom, () => q("select prenom from public.planning_history(null, 50)"))).rows;
    expect(own.length).toBeGreaterThan(0);
    expect(own.every((r) => r.prenom === "Tom")).toBe(true);
    expect((await as(ids.lea, () => q("select * from public.planning_history($1, 50)", [ids.tom]))).rows.every((r) => r.prenom === "Léa")).toBe(true); // p_user ignoré
    expect(await fails(() => as(null, () => q("select * from public.planning_history(null, 5)")))).toBe(true);
  });
});

describe("suivi du service, refus et résumé de fin d'équipe", () => {
  let t1 = "";
  let t2 = "";
  beforeAll(async () => {
    await q("delete from public.tasks");
    await q("delete from public.push_outbox");
    await q("delete from public.planning_days where user_id in ($1, $2, $3)", [ids.lea, ids.tom, ids.zoe]);
    await setWeek(ids.lea, "SSSSSSS");
    await setWeek(ids.tom, "SSSSSSS");
    await setWeek(ids.zoe, "JJJJJJJ");
    await q("delete from public.planning_days where user_id in ($1, $2, $3)", [ids.lea, ids.tom, ids.zoe]);
    await q("delete from public.push_outbox");
    t1 = await mkTask("Compter la caisse", "soir", { time: "21:00" });
    t2 = await mkTask("Sortir les poubelles", "soir", { time: "23:00" });
  });

  it("le suivi (responsable) liste chaque tâche et le statut de chaque caissier concerné", async () => {
    await as(ids.lea, () => q("select public.occ_act($1, $2, 'seen')", [t1, today]));
    await as(ids.tom, () => q("select public.occ_act($1, $2, 'done')", [t1, today]));
    const rows = (await as(ids.boss, () => q("select title, prenom, status from public.service_overview($1::date)", [today]))).rows;
    const get = (title: string, prenom: string) => rows.find((r) => r.title === title && r.prenom === prenom)?.status;
    expect(get("Compter la caisse", "Léa")).toBe("seen");
    expect(get("Compter la caisse", "Tom")).toBe("done");
    expect(get("Sortir les poubelles", "Léa")).toBe("todo");
    expect(rows.some((r) => r.prenom === "Zoé")).toBe(false); // équipe Jour : pas concernée
    expect(await fails(() => as(ids.lea, () => q("select * from public.service_overview($1::date)", [today])))).toBe(true);
  });

  it("un caissier ne voit pas les statuts des autres", async () => {
    expect(await fails(() => as(ids.lea, () => q("select * from public.share_overview($1, $2)", [t1, today])))).toBe(true);
    const h = (await as(ids.lea, () => q("select concerned from public.task_history($1, $2)", [t1, today]))).rows;
    expect(h.every((r) => r.concerned === "Léa")).toBe(true);
  });

  it("un refus prévient le responsable (« Léa a refusé »), sauf s'il a coupé ses notifications", async () => {
    await as(ids.lea, () => q("select public.occ_act($1, $2, 'decline', 10, 'Je n''ai pas le temps')", [t2, today]));
    const refusals = (await q("select user_id, kind, who from public.push_outbox where task_id = $1 and kind = 'declined'", [t2])).rows;
    expect(refusals).toEqual([{ user_id: ids.boss, kind: "declined", who: "Léa" }]);
  });

  it("résumé du responsable : seulement ce qui n'est pas fait, une seule fois par équipe et par jour, désactivable", async () => {
    const s = (await q("select public.missed_summary($1::date, 'soir') as r", [today])).rows[0]!.r as { total: number; lines: { prenom: string; count: number }[] };
    expect(s.total).toBe(s.lines.reduce((n, l) => n + l.count, 0));
    expect(s.lines.find((l) => l.prenom === "Tom")?.count).toBe(1); // Tom : il lui reste « Sortir les poubelles »
    const first = (await q("select public.push_manager_summary($1, $2::date, 'soir') as r", [SECRET, today])).rows[0]!.r as { total: number; managers: { user_id: string }[] };
    expect(first.total).toBeGreaterThan(0);
    expect(first.managers.map((m) => m.user_id)).toEqual([ids.boss]);
    const again = (await q("select public.push_manager_summary($1, $2::date, 'soir') as r", [SECRET, today])).rows[0]!.r as { managers: unknown[] };
    expect(again.managers).toEqual([]); // jamais deux fois
    expect(await fails(() => q("select public.push_manager_summary('mauvais', $1::date, 'soir')", [today]))).toBe(true);
    await q("delete from public.service_reports");
    await q("update public.settings set manager_notify = false where user_id = $1", [ids.boss]);
    const off = (await q("select public.push_manager_summary($1, $2::date, 'soir') as r", [SECRET, today])).rows[0]!.r as { managers: unknown[] };
    expect(off.managers).toEqual([]);
    await q("update public.settings set manager_notify = true where user_id = $1", [ids.boss]);
  });

  it("l'heure de relève (18h00 / 18h30) est un réglage du responsable", async () => {
    expect((await as(ids.lea, () => q("select public.get_handover() as h"))).rows[0]!.h).toBe(1110);
    expect(await fails(() => as(ids.lea, () => q("select public.set_handover(1080)")))).toBe(true);
    await as(ids.boss, () => q("select public.set_handover(1080)"));
    expect((await as(ids.lea, () => q("select public.get_handover() as h"))).rows[0]!.h).toBe(1080);
    expect(await fails(() => as(ids.boss, () => q("select public.set_handover(1000)")))).toBe(true);
    await as(ids.boss, () => q("select public.set_handover(1110)"));
  });
});

describe("tâches « un seul s'en occupe » : le responsable voit tout, le caissier seulement « Prénom s'en occupe »", () => {
  it("le premier qui la prend la garde, l'autre est informé ; les statuts des autres restent cachés", async () => {
    const t = await mkTask("Passer la serpillière", "soir", { mode: "one", time: "20:00" });
    const a = (await as(ids.lea, () => q("select public.occ_act($1, $2, 'taken') as r", [t, today]))).rows[0]!.r as { ok: boolean };
    expect(a.ok).toBe(true);
    const claims = (await as(ids.tom, () => q("select * from public.claims_overview(array[$1::date])", [today]))).rows;
    expect(claims.map((c) => c.prenom)).toEqual(["Léa"]);
    const tom = (await as(ids.tom, () => q("select public.occ_act($1, $2, 'taken') as r", [t, today]))).rows[0]!.r as { ok: boolean; taken_by?: string };
    expect(tom).toMatchObject({ ok: false, taken_by: "Léa" }); // « Léa s'en occupe »
  });
});

describe("le responsable travaille aussi en salle : il a son planning et reçoit ses tâches", () => {
  let t = "";
  beforeAll(async () => {
    await q("delete from public.tasks");
    await q("delete from public.push_outbox");
    await q("delete from public.planning_days where user_id = any($1::uuid[])", [[ids.boss, ids.lea]]);
    await setWeek(ids.lea, "SSSSSSS");
    await setWeek(ids.boss, "SSSSSSS");
    await q("delete from public.planning_days where user_id = $1", [ids.boss]);
    t = await mkTask("Compter le fond", "soir", { time: "21:00" });
  });

  it("planning rempli : il reçoit la tâche de son équipe ; planning vide ou repos : rien", async () => {
    expect(await receives(ids.boss, t, today)).toBe(true);
    await as(ids.boss, () => q("insert into public.planning_days (user_id, service_date, team) values ($1, $2, 'R')", [ids.boss, tomorrow]));
    expect(await receives(ids.boss, t, tomorrow)).toBe(false);
    await setWeek(ids.boss, null);
    expect(await receives(ids.boss, t, today)).toBe(false); // planning pas rempli
    await setWeek(ids.boss, "SSSSSSS");
  });

  it("il agit comme un caissier : Fait, Plus tard, Refuser ; statut « faite » enregistré", async () => {
    expect((await as(ids.boss, () => q("select public.occ_act($1, $2::date, 'seen') as r", [t, today]))).rows[0]!.r).toMatchObject({ ok: true });
    expect((await as(ids.boss, () => q("select public.occ_act($1, $2::date, 'postpone', 15) as r", [t, today]))).rows[0]!.r).toMatchObject({ ok: true });
    await as(ids.boss, () => q("insert into public.task_done (task_id, service_date, user_id) values ($1, $2, $3) on conflict do nothing", [t, today, ids.boss]));
    expect(((await as(ids.boss, () => q("select public.my_status($1, $2::date) as r", [t, today]))).rows[0]!.r as { status: string }).status).toBe("done");
  });

  it("il apparaît dans le suivi du service avec son propre statut, à côté de Léa", async () => {
    const rows = (await as(ids.boss, () => q("select prenom, status from public.service_overview($1::date) where title = 'Compter le fond' order by prenom", [today]))).rows;
    expect(rows).toEqual(expect.arrayContaining([{ prenom: "Léa", status: "todo" }, { prenom: "Sam", status: "done" }]));
  });

  it("le planificateur lui envoie ses tâches (comme aux caissiers) et il compte dans le résumé de fin d'équipe", async () => {
    await q("insert into public.push_subscriptions (user_id, endpoint, p256dh, auth_key) values ($1, 'https://push/boss', 'k', 'a') on conflict do nothing", [ids.boss]);
    const d = (await q("select public.push_tick_data($1, array[$2::date]) as r", [SECRET, today])).rows[0]!.r as { tasks: { for_user: string }[]; settings: { user_id: string; role: string }[] };
    expect(d.tasks.some((x) => x.for_user === ids.boss)).toBe(true);
    expect(d.settings.find((x) => x.user_id === ids.boss)?.role).toBe("responsable");
    await q("delete from public.task_done where user_id = $1", [ids.boss]);
    const sum = (await q("select public.missed_summary($1::date, 'soir') as r", [today])).rows[0]!.r as { lines: { prenom: string }[] };
    expect(sum.lines.map((l) => l.prenom)).toContain("Sam");
  });

  it("il change son propre planning sans se notifier lui-même ; il peut aussi être choisi pour une transmission", async () => {
    await q("delete from public.push_outbox");
    await as(ids.boss, () => q("insert into public.planning_days (user_id, service_date, team) values ($1, $2, 'J') on conflict (user_id, service_date) do update set team = 'J'", [ids.boss, today]));
    expect(await planningNotices(ids.boss)).toEqual([]);
    await as(ids.boss, () => q("delete from public.planning_days where user_id = $1 and service_date = $2", [ids.boss, today]));
    const mem = (await as(ids.lea, () => q("select prenom from public.next_team_members($1::date, 'soir')", [today]))).rows.map((r) => r.prenom);
    expect(mem).toContain("Sam");
    await as(ids.boss, () => q("select public.planning_set_day($1, $2::date, 'J')", [ids.boss, inTwoDays])); // il peut aussi corriger son planning ici
    expect(await receives(ids.boss, await mkTask("Du jour", "jour"), inTwoDays)).toBe(true);
  });
});

