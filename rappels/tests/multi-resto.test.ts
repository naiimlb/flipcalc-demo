// Plusieurs restaurants dans la MÊME base : un resto ne voit, ne modifie et ne reçoit JAMAIS rien d'un autre.
// Teste le vrai schéma SQL avec deux restos remplis (#hb et « Le B »), chacun avec son responsable et son caissier.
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
const D = "2026-11-23"; // un lundi
let db: PGlite;
const ids = { hb: "", b: "", sam: "", lea: "", zed: "", max: "", newbie: "" };
const t = { hb: "", b: "", hbTest: "" };
const m = { hb: "", b: "" };
const q = (sql: string, p?: unknown[]) => db.query<Record<string, unknown>>(sql, p);
async function as<T>(uid: string | null, fn: () => Promise<T>): Promise<T> {
  await db.exec(`select set_config('request.jwt.claim.sub', '${uid ?? ""}', false); set role ${uid ? "authenticated" : "anon"};`);
  // (après : plus personne de connecté, comme le planificateur du serveur qui appelle sans compte)
  try { return await fn(); } finally { await db.exec("reset role; select set_config('request.jwt.claim.sub', '', false);"); }
}
const fails = (fn: () => Promise<unknown>) => fn().then(() => null, (e: { code?: string; message: string }) => e);
const user = async (email: string, prenom: string) => (await q("insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id", [email, JSON.stringify({ prenom })])).rows[0]!.id as string;
const one = async (sql: string, p?: unknown[]) => (await q(sql, p)).rows[0]!;

/** Déplace une personne vers un resto (elle quitte le resto par défaut). */
async function moveTo(uid: string, resto: string, role: string) {
  await q("insert into public.membres (restaurant_id, user_id, role) values ($1, $2, $3)", [resto, uid, role]);
  await q("delete from public.membres where restaurant_id = $1 and user_id = $2", [ids.hb, uid]);
}
async function fill(boss: string, cashier: string, title: string) {
  const task = (await as(boss, () => q("insert into public.tasks (user_id, title, category, at_time, days, team) values ($1, $2, 'Autre', '20:00', '{0,1,2,3,4,5,6}', 'both') returning id", [boss, title]))).rows[0]!.id as string;
  const mission = (await as(boss, () => q("insert into public.missions (user_id, title, days, mode, times) values ($1, $2, '{0,1,2,3,4,5,6}', 'times', '{20:00}') returning id", [boss, `Mission ${title}`]))).rows[0]!.id as string;
  await as(cashier, () => q("insert into public.task_done (task_id, service_date, user_id) values ($1, $2, $3)", [task, D, cashier]));
  await as(cashier, () => q("select public.log_client_error('test', $1)", [`erreur ${title}`]));
  await as(cashier, () => q("select public.push_register($1, 'k', 'a')", [`https://push.example/${cashier}`]));
  await as(boss, () => q("select public.push_register($1, 'k', 'a')", [`https://push.example/${boss}`]));
  return { task, mission };
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(STUB);
  await db.exec(readFileSync(join(__dirname, "../supabase/schema.sql"), "utf8"));
  ids.hb = (await one("select id from public.restaurants where slug = 'hb'")).id as string;
  ids.b = (await one("insert into public.restaurants (slug, nom, sigle, releve_min) values ('le-b', 'Le B', 'B', 1080) returning id")).id as string;
  ids.sam = await user("sam@hb.fr", "Sam");
  ids.lea = await user("lea@hb.fr", "Léa");
  ids.zed = await user("zed@b.fr", "Zed");
  ids.max = await user("max@b.fr", "Max");
  await q("update public.profiles set role = 'responsable' where id = $1", [ids.sam]);
  await moveTo(ids.zed, ids.b, "responsable");
  await moveTo(ids.max, ids.b, "caissier");
  for (const u of [ids.sam, ids.lea, ids.zed, ids.max]) await q("update public.settings set schedule = 'SSSSSSS' where user_id = $1", [u]);
  ({ task: t.hb, mission: m.hb } = await fill(ids.sam, ids.lea, "HB"));
  ({ task: t.b, mission: m.b } = await fill(ids.zed, ids.max, "B"));
  t.hbTest = (await as(ids.sam, () => q("insert into public.tasks (user_id, title, category, at_time, days, team, is_test) values ($1, 'test HB', 'Autre', '20:00', '{0}', 'both', true) returning id", [ids.sam]))).rows[0]!.id as string;
  await as(ids.lea, () => q("select public.occ_act($1, $2::date, 'decline', 10, 'non')", [t.hb, "2026-11-24"])); // le responsable de #hb est prévenu
  await q("select public.push_close_services('s', $1::date, 'soir')", [D]);
});

describe("#hb devient le premier resto, sans rien perdre", () => {
  it("la fiche #hb reprend les valeurs actuelles", async () => {
    const hb = await one("select nom, sigle, adresse, fuseau, ouverture_min, fin_service_min, releve_min, par_defaut, couleurs ->> 'primary' as rose from public.restaurants where id = $1", [ids.hb]);
    expect(hb).toMatchObject({ nom: "Hashtag Bangers", sigle: "#HB", adresse: "75 Grande Rue, Roubaix", fuseau: "Europe/Paris", ouverture_min: 660, fin_service_min: 120, releve_min: 1110, par_defaut: true, rose: "#ff1f6e" });
  });
  it("chaque personne a un resto actif et son rôle y est le bon", async () => {
    const rows = (await q("select p.prenom, p.role, r.slug from public.profiles p join public.restaurants r on r.id = p.restaurant_id order by p.prenom")).rows;
    expect(rows).toEqual([
      { prenom: "Léa", role: "caissier", slug: "hb" },
      { prenom: "Max", role: "caissier", slug: "le-b" },
      { prenom: "Sam", role: "responsable", slug: "hb" },
      { prenom: "Zed", role: "responsable", slug: "le-b" },
    ]);
  });
  it("toutes les données métier portent le bon resto", async () => {
    expect((await one("select restaurant_id from public.tasks where id = $1", [t.hb])).restaurant_id).toBe(ids.hb);
    expect((await one("select restaurant_id from public.tasks where id = $1", [t.b])).restaurant_id).toBe(ids.b);
    expect((await one("select restaurant_id from public.task_done where task_id = $1", [t.b])).restaurant_id).toBe(ids.b);
    expect((await one("select restaurant_id from public.task_events where task_id = $1 limit 1", [t.b])).restaurant_id).toBe(ids.b);
    expect((await one("select restaurant_id from public.missions where id = $1", [m.b])).restaurant_id).toBe(ids.b);
    expect((await one("select restaurant_id from public.anomalies where user_id = $1", [ids.max])).restaurant_id).toBe(ids.b);
    expect((await one("select restaurant_id from public.service_closures where user_id = $1", [ids.max])).restaurant_id).toBe(ids.b);
    expect((await one("select restaurant_id from public.push_outbox where user_id = $1 limit 1", [ids.sam])).restaurant_id).toBe(ids.hb);
  });
  it("un nouveau compte rejoint le resto par défaut (#hb) comme caissier, en attendant les invitations", async () => {
    ids.newbie = await user("new@hb.fr", "Nina");
    expect(await one("select role, restaurant_id from public.profiles where id = $1", [ids.newbie])).toEqual({ role: "caissier", restaurant_id: ids.hb });
    expect((await q("select role from public.membres where user_id = $1", [ids.newbie])).rows).toEqual([{ role: "caissier" }]);
  });
  it("la commande « update profiles set role = 'responsable' » change le rôle dans le resto actif", async () => {
    await q("update public.profiles set role = 'responsable' where id = $1", [ids.newbie]);
    expect((await one("select role from public.membres where user_id = $1 and restaurant_id = $2", [ids.newbie, ids.hb])).role).toBe("responsable");
    await q("update public.profiles set role = 'caissier' where id = $1", [ids.newbie]);
    expect((await one("select role from public.membres where user_id = $1 and restaurant_id = $2", [ids.newbie, ids.hb])).role).toBe("caissier");
  });
});

describe("étanchéité : AUCUNE table ne laisse voir l'autre resto", () => {
  it("chaque table métier, lue par le responsable et le caissier du B, ne montre rien de #hb", async () => {
    const tables = (await q("select table_name from information_schema.columns where table_schema = 'public' and column_name = 'restaurant_id' and table_name <> 'profiles' order by 1")).rows.map((r) => r.table_name as string);
    expect(tables.length).toBeGreaterThanOrEqual(17);
    for (const who of [ids.zed, ids.max]) {
      for (const tb of tables) {
        const r = await as(who, () => q(`select count(*)::int as n from public.${tb} where restaurant_id = $1`, [ids.hb])).catch(() => ({ rows: [{ n: 0 }] }));
        expect(r.rows[0]!.n, `${tb} lu par ${who === ids.zed ? "le responsable" : "le caissier"} du B`).toBe(0);
      }
    }
  });
  it("et dans l'autre sens : #hb ne voit rien du B", async () => {
    for (const who of [ids.sam, ids.lea]) {
      expect((await as(who, () => q("select count(*)::int as n from public.tasks where restaurant_id = $1", [ids.b]))).rows[0]!.n).toBe(0);
      expect((await as(who, () => q("select count(*)::int as n from public.missions where restaurant_id = $1", [ids.b]))).rows[0]!.n).toBe(0);
    }
  });
  it("profils : le responsable du B ne voit que ses caissiers", async () => {
    const names = (await as(ids.zed, () => q("select prenom from public.profiles order by prenom"))).rows.map((r) => r.prenom);
    expect(names).toEqual(["Max", "Zed"]);
  });
  it("restaurants et membres : chacun ne voit que le sien", async () => {
    expect((await as(ids.zed, () => q("select slug from public.restaurants"))).rows).toEqual([{ slug: "le-b" }]);
    expect((await as(ids.max, () => q("select slug from public.restaurants"))).rows).toEqual([{ slug: "le-b" }]);
    expect((await as(ids.zed, () => q("select user_id from public.membres order by user_id"))).rows.map((r) => r.user_id).sort()).toEqual([ids.max, ids.zed].sort());
    expect((await as(ids.max, () => q("select user_id from public.membres"))).rows).toEqual([{ user_id: ids.max }]);
  });
  it("un visiteur non connecté ne lit aucun resto", async () => {
    expect(await fails(() => as(null, () => q("select * from public.restaurants")))).not.toBeNull();
  });
});

describe("étanchéité : les fonctions ne mélangent jamais deux restos", () => {
  const asZed = <T,>(fn: () => Promise<T>) => as(ids.zed, fn);
  it("suivi du service, planning d'équipe, historique, collègues : seulement le B", async () => {
    const follow = (await asZed(() => q("select distinct prenom, title from public.service_overview($1::date)", [D]))).rows;
    expect(follow.every((r) => (r.prenom === "Max" || r.prenom === "Zed") && r.title === "B"), JSON.stringify(follow)).toBe(true); // le responsable travaille aussi
    expect(follow.length).toBeGreaterThan(0);
    expect(new Set((await asZed(() => q("select prenom from public.team_planning($1::date, 2)", [D]))).rows.map((r) => r.prenom))).toEqual(new Set(["Max", "Zed"]));
    expect((await asZed(() => q("select prenom from public.colleagues()"))).rows).toEqual([{ prenom: "Max" }]);
    expect((await asZed(() => q("select * from public.planning_history(null, 50)"))).rows.every((r) => r.prenom === "Max" || r.prenom === "Zed")).toBe(true);
    expect((await as(ids.max, () => q("select prenom from public.next_team_members($1::date, 'soir')", [D]))).rows).toEqual([{ prenom: "Zed" }]);
  });
  it("une tâche de #hb est introuvable pour le B : historique, statut, suivi, action, transmission", async () => {
    for (const sql of [
      "select * from public.task_history($1, $2::date)",
      "select * from public.share_overview($1, $2::date)",
      "select public.my_status($1, $2::date)",
      "select public.occ_act($1, $2::date, 'done')",
      "select public.transfer_send($1, $2::date, null, $2::date, 'soir')",
    ]) {
      expect(await fails(() => asZed(() => q(sql, [t.hb, D]))), sql).not.toBeNull();
      expect(await fails(() => as(ids.max, () => q(sql, [t.hb, D]))), sql).not.toBeNull();
    }
    expect(await fails(() => as(ids.max, () => q("insert into public.task_done (task_id, service_date, user_id) values ($1, $2, $3)", [t.hb, "2026-11-25", ids.max])))).not.toBeNull();
  });
  it("le responsable du B ne modifie rien chez #hb (tâches, missions, planning, relève, compte de test)", async () => {
    expect((await asZed(() => q("update public.tasks set title = 'piraté' where id = $1 returning id", [t.hb]))).rows).toHaveLength(0);
    expect((await asZed(() => q("delete from public.tasks where id = $1 returning id", [t.hb]))).rows).toHaveLength(0);
    expect((await asZed(() => q("update public.missions set title = 'piraté' where id = $1 returning id", [m.hb]))).rows).toHaveLength(0);
    expect(await fails(() => asZed(() => q("select public.planning_set_day($1, $2::date, 'R')", [ids.lea, "2026-11-30"])))).not.toBeNull();
    expect(await fails(() => asZed(() => q("select public.planning_set_week($1, 'RRRRRRR')", [ids.lea])))).not.toBeNull();
    expect(await fails(() => asZed(() => q("select public.share_task($1, array[$2]::uuid[], 'each')", [t.b, ids.lea])))).not.toBeNull();
    expect(await fails(() => asZed(() => q("select public.test_set_account('lea@hb.fr')")))).not.toBeNull();
    await asZed(() => q("select public.set_handover(1110)"));
    expect((await one("select releve_min from public.restaurants where id = $1", [ids.hb])).releve_min).toBe(1110);
    expect((await one("select releve_min from public.restaurants where id = $1", [ids.b])).releve_min).toBe(1110);
    await asZed(() => q("select public.set_handover(1080)"));
    expect((await one("select title from public.tasks where id = $1", [t.hb])).title).toBe("HB");
  });
  it("forcer le resto d'une ligne est impossible : il est posé par la base, et ne change plus", async () => {
    const id = (await asZed(() => q("insert into public.tasks (user_id, title, category, at_time, days, team, restaurant_id) values ($1, 'ruse', 'Autre', '20:00', '{0}', 'both', $2) returning id", [ids.zed, ids.hb]))).rows[0]!.id;
    expect((await one("select restaurant_id from public.tasks where id = $1", [id])).restaurant_id).toBe(ids.b);
    await q("update public.tasks set restaurant_id = $1 where id = $2", [ids.hb, id]); // même en SQL direct
    expect((await one("select restaurant_id from public.tasks where id = $1", [id])).restaurant_id).toBe(ids.b);
    await as(ids.max, () => q("insert into public.planning_days (user_id, service_date, team, updated_by, restaurant_id) values ($1, '2030-01-01', 'R', $1, $2)", [ids.max, ids.hb]));
    expect((await one("select restaurant_id from public.planning_days where user_id = $1 and service_date = '2030-01-01'", [ids.max])).restaurant_id).toBe(ids.b);
  });
  it("lectures personnelles : rien de l'autre resto", async () => {
    for (const fn of ["my_outcomes($1::date)", "transfers_overview($1::date)", "my_closures($1::date)"]) {
      const rows = (await asZed(() => q(`select * from public.${fn}`, ["2026-01-01"]))).rows;
      expect(rows.every((r) => !("task_id" in r) || r.task_id !== t.hb), fn).toBe(true);
    }
    expect((await asZed(() => q("select * from public.claims_overview(array[$1::date])", [D]))).rows).toHaveLength(0);
  });
});

describe("mode test : réservé à SON resto", () => {
  it("le statut, le journal et le nettoyage ne touchent que le resto du responsable", async () => {
    const status = (await as(ids.zed, () => q("select public.test_status() as s"))).rows[0]!.s as { test_tasks: number; anomalies: number };
    expect(status.test_tasks).toBe(0); // la tâche de test de #hb n'apparaît pas
    expect(status.anomalies).toBe(1); // l'erreur de Max seulement
    const journal = (await as(ids.zed, () => q("select prenom from public.test_anomalies(100)"))).rows;
    expect(journal.every((r) => r.prenom === "Max")).toBe(true);
    expect(await fails(() => as(ids.zed, () => q("select public.test_inspect($1)", [t.hbTest])))).not.toBeNull();
    await as(ids.zed, () => q("select public.test_clear_anomalies()"));
    await as(ids.zed, () => q("select public.test_cleanup()"));
    expect((await one("select count(*)::int as n from public.tasks where id = $1", [t.hbTest])).n).toBe(1);
    expect((await one("select count(*)::int as n from public.anomalies where restaurant_id = $1", [ids.hb])).n).toBeGreaterThan(0);
  });
});

describe("planificateur : chacun reçoit ce qui vient de SON resto", () => {
  it("les tâches envoyées à un caissier sont celles de son resto, avec la relève de son resto", async () => {
    const data = (await one("select public.push_tick_data('s', array[$1::date]) as d", [D])).d as { tasks: { for_user: string; title: string }[]; settings: { user_id: string; restaurant_id: string; handover_min: number }[]; restaurants: { id: string; handover: number }[] };
    const titles = (u: string) => data.tasks.filter((x) => x.for_user === u).map((x) => x.title).sort();
    expect(titles(ids.max)).toEqual(["B", "ruse"]);
    expect(titles(ids.lea)).toEqual(["HB"]);
    expect(data.settings.find((s) => s.user_id === ids.max)).toMatchObject({ restaurant_id: ids.b, handover_min: 1080 });
    expect(data.settings.find((s) => s.user_id === ids.lea)).toMatchObject({ restaurant_id: ids.hb, handover_min: 1110 });
    expect(data.restaurants.map((r) => r.handover).sort()).toEqual([1080, 1110]);
  });
  it("le planificateur reçoit le nom et l'adresse de chaque resto, et le nombre de restos de chaque personne (icône des notifications)", async () => {
    const data = (await one("select public.push_tick_data('s', array[$1::date]) as d", [D])).d as { settings: { user_id: string; nb_restos: number }[]; restaurants: { id: string; slug: string; nom: string }[] };
    const b = data.restaurants.find((r) => r.id === ids.b)!;
    expect(b.slug).toMatch(/^[a-z0-9-]{2,40}$/);
    expect(b.nom.length).toBeGreaterThan(0);
    expect(data.settings.find((s) => s.user_id === ids.max)!.nb_restos).toBeGreaterThanOrEqual(1);
  });
  it("les missions portent leur resto (le planificateur les donne à ses seuls membres)", async () => {
    const list = (await one("select public.push_missions('s') as m")).m as { id: string; restaurant_id: string }[];
    expect(list.find((x) => x.id === m.b)!.restaurant_id).toBe(ids.b);
    expect(list.find((x) => x.id === m.hb)!.restaurant_id).toBe(ids.hb);
  });
  it("le bilan de fin de service d'un resto ne compte que SES tâches, et se fait resto par resto", async () => {
    expect((await one("select total from public.service_closures where user_id = $1", [ids.max])).total).toBe(1);
    expect((await one("select total from public.service_closures where user_id = $1", [ids.lea])).total).toBe(1);
    await q("delete from public.service_closures");
    expect((await one("select public.push_close_services_resto('s', $1::date, 'soir', $2) as n", [D, ids.b])).n).toBe(2); // Zed et Max
    expect((await q("select user_id from public.service_closures where restaurant_id = $1", [ids.hb])).rows).toHaveLength(0);
  });
  it("résumé de fin d'équipe : le responsable du B ne voit que les prénoms du B", async () => {
    const sum = (await one("select public.missed_summary_resto($1::date, 'soir', $2) as s", ["2026-11-24", ids.b])).s as { lines: { prenom: string }[] };
    expect(sum.lines.every((l) => l.prenom === "Max" || l.prenom === "Zed")).toBe(true);
    // fin de l'équipe Jour du B il y a 5 min : seul le B reçoit un résumé
    const now = (await one("select to_char((now() at time zone 'Europe/Paris') - interval '5 minutes', 'YYYY-MM-DD') as d, (extract(hour from (now() at time zone 'Europe/Paris') - interval '5 minutes') * 60 + extract(minute from (now() at time zone 'Europe/Paris') - interval '5 minutes'))::int as m"));
    await q("update public.restaurants set releve_min = $1 where id = $2", [now.m, ids.b]);
    await q("update public.settings set schedule = 'JJJJJJJ' where user_id = $1", [ids.max]);
    await q("insert into public.tasks (user_id, title, category, at_time, days, team, restaurant_id) values ($1, 'Jour B', 'Autre', '10:30', '{0,1,2,3,4,5,6}', 'jour', $2)", [ids.zed, ids.b]);
    const out = (await one("select public.push_manager_summaries('s', $1::date, 'jour') as o", [now.d])).o as { restaurant_id: string; managers: { user_id: string }[]; lines: { prenom: string }[] }[];
    expect(out.every((s) => s.restaurant_id === ids.b)).toBe(true);
    for (const s of out) {
      expect(s.managers.map((x) => x.user_id)).toEqual([ids.zed]);
      expect(s.lines.every((l) => l.prenom === "Max")).toBe(true);
    }
  });
  it("un changement de planning prévient le responsable de SON resto seulement", async () => {
    await q("delete from public.push_outbox where kind = 'planning'");
    const today = (await one("select public.current_service_date()::text as d")).d as string;
    await as(ids.max, () => q("insert into public.planning_days (user_id, service_date, team, updated_by) values ($1, $2::date, 'R', $1)", [ids.max, today]));
    expect((await q("select user_id from public.push_outbox where kind = 'planning'")).rows).toEqual([{ user_id: ids.zed }]);
  });
});

describe("membres : changer de resto, quitter un resto", () => {
  it("on ne peut passer que dans un resto dont on est membre", async () => {
    expect(await fails(() => q("update public.profiles set restaurant_id = $1 where id = $2", [ids.hb, ids.max]))).not.toBeNull();
  });
  it("membre de deux restos : un resto actif à la fois, avec le bon rôle", async () => {
    await q("insert into public.membres (restaurant_id, user_id, role) values ($1, $2, 'responsable')", [ids.hb, ids.max]);
    await q("update public.profiles set restaurant_id = $1 where id = $2", [ids.hb, ids.max]);
    expect(await one("select role, restaurant_id from public.profiles where id = $1", [ids.max])).toEqual({ role: "responsable", restaurant_id: ids.hb });
    expect((await as(ids.max, () => q("select count(*)::int as n from public.tasks where restaurant_id = $1", [ids.b]))).rows[0]!.n).toBe(0);
    await q("update public.profiles set restaurant_id = $1 where id = $2", [ids.b, ids.max]);
    expect(await one("select role, restaurant_id from public.profiles where id = $1", [ids.max])).toEqual({ role: "caissier", restaurant_id: ids.b });
  });
  it("retiré de son resto actif : il bascule sur son autre resto, sinon il ne voit plus rien", async () => {
    await q("delete from public.membres where restaurant_id = $1 and user_id = $2", [ids.b, ids.max]);
    expect((await one("select restaurant_id from public.profiles where id = $1", [ids.max])).restaurant_id).toBe(ids.hb);
    await q("update public.membres set actif = false where restaurant_id = $1 and user_id = $2", [ids.hb, ids.max]);
    expect((await one("select restaurant_id from public.profiles where id = $1", [ids.max])).restaurant_id).toBeNull();
    expect((await as(ids.max, () => q("select count(*)::int as n from public.tasks"))).rows[0]!.n).toBe(0);
    expect((await as(ids.max, () => q("select count(*)::int as n from public.restaurants"))).rows[0]!.n).toBe(0);
  });
});

describe("migration", () => {
  it("se rejoue sans erreur et ne supprime aucune donnée", async () => {
    const sql = readFileSync(join(__dirname, "../supabase/migrations/2026-12-08_plusieurs-restos.sql"), "utf8");
    const count = async () => one("select (select count(*) from public.tasks)::int as t, (select count(*) from public.missions)::int as m, (select count(*) from public.profiles)::int as p, (select count(*) from public.restaurants)::int as r");
    const before = await count();
    await db.exec(sql);
    await db.exec(sql);
    expect(await count()).toEqual(before);
  });
  it("la migration sauvegarde les données avant de toucher à quoi que ce soit", () => {
    const sql = readFileSync(join(__dirname, "../supabase/migrations/2026-12-08_plusieurs-restos.sql"), "utf8");
    const save = sql.indexOf("sauvegarde_2026_12_08");
    expect(save).toBeGreaterThan(-1);
    expect(save).toBeLessThan(sql.indexOf("create table if not exists public.restaurants"));
  });
});
