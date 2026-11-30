// Fin de service : le bilan s'enregistre tout seul (une seule fois), pour les caissiers ET le responsable.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

const STUB = `
  create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}'::jsonb);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create schema vault; create table vault.decrypted_secrets (name text, decrypted_secret text); insert into vault.decrypted_secrets values ('hb_cron_secret', 'secret-de-test');
  create role anon nologin; create role authenticated nologin;
  grant usage on schema public, auth to anon, authenticated; grant execute on function auth.uid() to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
`;
const SECRET = "secret-de-test";
let db: PGlite;
const ids = { boss: "", lea: "", tom: "", rest: "" };
let today = "";
const q = (sql: string, p?: unknown[]) => db.query<Record<string, unknown>>(sql, p);
async function as<T>(uid: string, fn: () => Promise<T>): Promise<T> {
  await db.exec(`select set_config('request.jwt.claim.sub', '${uid}', false); set role authenticated;`);
  try { return await fn(); } finally { await db.exec("reset role;"); }
}
const user = async (email: string, prenom: string) => (await q("insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id", [email, JSON.stringify({ prenom })])).rows[0]!.id as string;
const task = async (title: string, team: string, time: string, extra = "each") =>
  (await q("insert into public.tasks (user_id, title, category, at_time, days, team, share_mode) values ($1, $2, 'Autre', $3, '{0,1,2,3,4,5,6}', $4, $5) returning id", [ids.boss, title, time, team, extra])).rows[0]!.id as string;
const close = (team: string, secret = SECRET) => q("select public.push_close_services($1, $2::date, $3) as n", [secret, today, team]);
const mine = async (uid: string) => (await as(uid, () => q("select * from public.my_closures($1::date - 7)", [today]))).rows;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(STUB);
  await db.exec(readFileSync(join(__dirname, "../supabase/schema.sql"), "utf8"));
  ids.boss = await user("sam@hb.fr", "Sam");
  ids.lea = await user("lea@hb.fr", "Léa");
  ids.tom = await user("tom@hb.fr", "Tom");
  ids.rest = await user("repos@hb.fr", "Zoé");
  await q("update public.profiles set role = 'responsable' where id = $1", [ids.boss]);
  for (const u of [ids.boss, ids.lea]) await q("update public.settings set schedule = 'SSSSSSS' where user_id = $1", [u]);
  await q("update public.settings set schedule = 'JJJJJJJ' where user_id = $1", [ids.tom]);
  await q("update public.settings set schedule = 'RRRRRRR' where user_id = $1", [ids.rest]);
  await q("delete from public.planning_days");
  today = (await q("select public.current_service_date()::text as d")).rows[0]!.d as string;
});

describe("le bilan s'enregistre tout seul à la fin de l'équipe", () => {
  let a = "", b = "", c = "", d = "";
  beforeAll(async () => {
    a = await task("A faite", "soir", "20:00");
    b = await task("B non faite", "soir", "21:00");
    c = await task("C refusée", "soir", "22:00");
    d = await task("D abandonnée", "both", "23:00");
    await task("E du jour", "jour", "14:00"); // pas pour l'équipe Soir
    await as(ids.lea, () => q("insert into public.task_done (task_id, service_date, user_id) values ($1, $2, $3)", [a, today, ids.lea]));
    await as(ids.lea, () => q("select public.occ_act($1, $2::date, 'decline', 10, 'en panne')", [c, today]));
    await as(ids.lea, () => q("select public.occ_act($1, $2::date, 'abandon')", [d, today]));
  });

  it("refusé sans le secret, ou pour une équipe inconnue", async () => {
    await expect(close("soir", "mauvais")).rejects.toThrow();
    await expect(close("nuit")).rejects.toThrow();
  });

  it("équipe Soir : une ligne par personne du Soir (caissier et responsable), pas pour le Jour ni le Repos", async () => {
    const n = (await close("soir")).rows[0]!.n;
    expect(n).toBe(2); // Léa et Sam
    const lea = (await mine(ids.lea))[0]!;
    expect(lea).toMatchObject({ team: "soir", total: 4, done: 1, missed: 1, declined: 1, handed: 0, abandoned: 1 });
    expect((lea.missed_tasks as { title: string }[]).map((t) => t.title)).toEqual(["B non faite"]);
    const sam = (await mine(ids.boss))[0]!;
    expect(sam).toMatchObject({ total: 4, done: 0, missed: 4 }); // le responsable travaille aussi : son bilan est enregistré aussi
    expect(await mine(ids.tom)).toHaveLength(0);
    expect(await mine(ids.rest)).toHaveLength(0);
  });

  it("rejouable : une seule ligne par personne, jamais écrasée, même si l'état change ensuite", async () => {
    await as(ids.lea, () => q("insert into public.task_done (task_id, service_date, user_id) values ($1, $2, $3)", [b, today, ids.lea]));
    expect((await close("soir")).rows[0]!.n).toBe(0);
    expect((await mine(ids.lea))[0]).toMatchObject({ done: 1, missed: 1 }); // le bilan enregistré à la fin du service ne bouge plus
    expect((await q("select count(*)::int as n from public.service_closures where team = 'soir'")).rows[0]!.n).toBe(2);
  });

  it("équipe Jour : Tom a son bilan avec la tâche du jour", async () => {
    expect((await close("jour")).rows[0]!.n).toBe(1);
    expect((await mine(ids.tom))[0]).toMatchObject({ team: "jour", total: 1, missed: 1 }); // seule la tâche de 14h tombe pendant l'équipe Jour (« les deux » à 23h : c'est le Soir)
  });

  it("chacun ne lit que SON bilan ; le responsable lit tout ; écriture impossible", async () => {
    expect((await as(ids.lea, () => q("select user_id from public.service_closures"))).rows.every((r) => r.user_id === ids.lea)).toBe(true);
    expect((await as(ids.boss, () => q("select count(*)::int as n from public.service_closures"))).rows[0]!.n).toBe(3);
    await expect(as(ids.lea, () => q("insert into public.service_closures (user_id, service_date, team) values ($1, $2, 'soir')", [ids.lea, today]))).rejects.toThrow();
    await expect(as(ids.lea, () => q("delete from public.service_closures"))).rejects.toThrow();
  });

  it("la migration se rejoue sans erreur", async () => {
    const sql = readFileSync(join(__dirname, "../supabase/migrations/2026-12-05_fin-de-service.sql"), "utf8");
    await db.exec(sql);
    await db.exec(sql);
  });
});
