// Module Courses (étape 1), sur le vrai schéma SQL : option du resto, délégation d'accès, étanchéité entre restos, journal en ajout seul.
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
const ids = { hb: "", b: "", root: "", sam: "", lea: "", zed: "", max: "" };
const q = (sql: string, p?: unknown[]) => db.query<Record<string, unknown>>(sql, p);
async function as<T>(uid: string | null, fn: () => Promise<T>): Promise<T> {
  await db.exec(`select set_config('request.jwt.claim.sub', '${uid ?? ""}', false); set role ${uid ? "authenticated" : "anon"};`);
  try { return await fn(); } finally { await db.exec("reset role; select set_config('request.jwt.claim.sub', '', false);"); }
}
const fails = (fn: () => Promise<unknown>) => fn().then(() => null, (e: { code?: string; message: string }) => e);
const user = async (email: string, prenom: string) => (await q("insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id", [email, JSON.stringify({ prenom })])).rows[0]!.id as string;
const one = async (sql: string, p?: unknown[]) => (await q(sql, p)).rows[0]!;
const call = (uid: string | null, sql: string, p?: unknown[]) => as(uid, () => q(sql, p));
const info = async (uid: string) => (await call(uid, "select public.courses_info() as i")).rows[0]!.i as { actif: boolean; responsable: boolean };

beforeAll(async () => {
  db = new PGlite();
  await db.exec(STUB);
  await db.exec(readFileSync(join(__dirname, "../supabase/schema.sql"), "utf8"));
  ids.hb = (await one("select id from public.restaurants where slug = 'hb'")).id as string;
  ids.b = (await one("insert into public.restaurants (slug, nom, sigle) values ('le-b', 'Le B', 'B') returning id")).id as string;
  ids.root = await user("root@x.fr", "Root");
  ids.sam = await user("sam@hb.fr", "Sam");
  ids.lea = await user("lea@hb.fr", "Léa");
  ids.zed = await user("zed@b.fr", "Zed");
  ids.max = await user("max@b.fr", "Max");
  await q("update public.profiles set role = 'responsable' where id = $1", [ids.sam]);
  for (const [u, role] of [[ids.zed, "responsable"], [ids.max, "caissier"]] as const) {
    await q("insert into public.membres (restaurant_id, user_id, role) values ($1, $2, $3)", [ids.b, u, role]);
    await q("delete from public.membres where restaurant_id = $1 and user_id = $2", [ids.hb, u]);
  }
  await q("insert into public.admins_plateforme (user_id) values ($1)", [ids.root]);
});

describe("le module est une option du resto", () => {
  it("éteint par défaut : personne n'y a accès, pas même le responsable", async () => {
    expect(await info(ids.zed)).toMatchObject({ actif: false, responsable: false });
    expect(await info(ids.sam)).toMatchObject({ actif: false });
    expect((await one("select courses_actif from public.restaurants where id = $1", [ids.b])).courses_actif).toBe(false);
  });
  it("aucune écriture directe sur la table des restos ni sur les membres", async () => {
    expect(await fails(() => call(ids.zed, "update public.restaurants set courses_actif = true where id = $1", [ids.b]))).not.toBeNull();
    expect(await fails(() => call(ids.max, "update public.membres set courses_acces = true where user_id = $1", [ids.max]))).not.toBeNull();
    expect((await one("select courses_acces from public.membres where user_id = $1 and restaurant_id = $2", [ids.max, ids.b])).courses_acces).toBe(false);
  });
  it("seul le responsable de CE resto (ou l'admin plateforme) l'allume", async () => {
    expect((await fails(() => call(ids.max, "select public.resto_set_courses($1, true)", [ids.b])))?.code).toBe("42501");
    expect((await fails(() => call(ids.zed, "select public.resto_set_courses($1, true)", [ids.hb])))?.code).toBe("42501");
    expect((await fails(() => call(null, "select public.resto_set_courses($1, true)", [ids.b]))) ).not.toBeNull();
    await call(ids.zed, "select public.resto_set_courses($1, true)", [ids.b]);
    expect(await info(ids.zed)).toMatchObject({ actif: true, responsable: true });
    expect((await one("select courses_actif from public.restaurants where id = $1", [ids.hb])).courses_actif).toBe(false);
    await call(ids.root, "select public.resto_set_courses($1, true)", [ids.hb]);
    expect(await info(ids.sam)).toMatchObject({ actif: true, responsable: true });
    await call(ids.root, "select public.resto_set_courses($1, false)", [ids.hb]);
    expect(await info(ids.sam)).toMatchObject({ actif: false });
  });
  it("la fiche du resto indique l'option", async () => {
    const f = (await call(ids.zed, "select public.resto_fiche($1) as f", [ids.b])).rows[0]!.f as Record<string, unknown>;
    expect(f.courses_actif).toBe(true);
    expect(f.stock_actif).toBe(false);
  });
});

describe("délégation de l'accès à un employé", () => {
  it("par défaut un employé n'a rien ; le responsable le lui donne, puis le retire", async () => {
    expect(await info(ids.max)).toMatchObject({ actif: false, responsable: false });
    await call(ids.zed, "select public.courses_acces_definir($1, true)", [ids.max]);
    expect(await info(ids.max)).toMatchObject({ actif: true, responsable: false });
    await call(ids.zed, "select public.courses_acces_definir($1, false)", [ids.max]);
    expect(await info(ids.max)).toMatchObject({ actif: false });
  });
  it("un employé ne peut ni s'accorder l'accès ni l'accorder à un autre", async () => {
    expect((await fails(() => call(ids.max, "select public.courses_acces_definir($1, true)", [ids.max])))?.code).toBe("42501");
    expect((await fails(() => call(ids.max, "select public.courses_acces_definir($1, true)", [ids.zed])))?.code).toBe("42501");
    expect(await info(ids.max)).toMatchObject({ actif: false });
  });
  it("le responsable ne peut agir ni sur lui-même, ni sur quelqu'un d'un autre resto", async () => {
    expect((await fails(() => call(ids.zed, "select public.courses_acces_definir($1, true)", [ids.zed])))?.code).toBe("22023");
    expect((await fails(() => call(ids.zed, "select public.courses_acces_definir($1, true)", [ids.lea])))?.code).toBe("42501");
    expect((await fails(() => call(ids.sam, "select public.courses_acces_definir($1, true)", [ids.max])))?.code).toBe("42501");
    expect((await one("select courses_acces from public.membres where user_id = $1 and restaurant_id = $2", [ids.max, ids.b])).courses_acces).toBe(false);
  });
  it("l'accès ne vaut que dans son resto, tant que le module est allumé et que la personne est active", async () => {
    await call(ids.zed, "select public.courses_acces_definir($1, true)", [ids.max]);
    await call(ids.zed, "select public.member_set_active($1, false)", [ids.max]);
    expect((await info(ids.max)).actif).toBe(false);
    await call(ids.zed, "select public.member_set_active($1, true)", [ids.max]);
    expect((await info(ids.max)).actif).toBe(true);
    await call(ids.zed, "select public.resto_set_courses($1, false)", [ids.b]);
    expect((await info(ids.max)).actif).toBe(false);
    expect((await info(ids.zed)).actif).toBe(false);
    expect((await fails(() => call(ids.zed, "select public.courses_acces_definir($1, false)", [ids.max])))?.code).toBe("42501");
    await call(ids.zed, "select public.resto_set_courses($1, true)", [ids.b]);
    await call(ids.zed, "select public.courses_acces_definir($1, false)", [ids.max]);
  });
  it("la liste des membres indique l'accès, pour le responsable seulement", async () => {
    await call(ids.zed, "select public.courses_acces_definir($1, true)", [ids.max]);
    const rows = (await call(ids.zed, "select user_id, courses_acces from public.courses_acces_liste()")).rows;
    expect(rows.find((r) => r.user_id === ids.max)?.courses_acces).toBe(true);
    expect(rows.find((r) => r.user_id === ids.zed)?.courses_acces).toBe(false);
    expect(rows.find((r) => r.user_id === ids.lea)).toBeUndefined();
    expect((await call(ids.max, "select * from public.courses_acces_liste()")).rows).toHaveLength(0);
    await call(ids.zed, "select public.courses_acces_definir($1, false)", [ids.max]);
  });
});

describe("journal d'actions", () => {
  it("garde qui a fait quoi, visible du responsable de CE resto seulement", async () => {
    const rows = (await call(ids.zed, "select action, acteur, cible from public.courses_journal order by id")).rows;
    const actions = rows.map((r) => r.action);
    expect(actions).toContain("module_allume");
    expect(actions).toContain("acces_donne");
    expect(actions).toContain("acces_retire");
    expect(rows.find((r) => r.action === "acces_donne")).toMatchObject({ acteur: ids.zed, cible: ids.max });
    expect((await call(ids.max, "select * from public.courses_journal")).rows).toHaveLength(0);
    expect((await call(ids.sam, "select * from public.courses_journal")).rows).toHaveLength(0);
    expect((await call(ids.lea, "select * from public.courses_journal")).rows).toHaveLength(0);
  });
  it("ne se modifie pas, ne s'efface pas, ne s'écrit pas directement", async () => {
    expect(await fails(() => q("update public.courses_journal set action = 'x'"))).not.toBeNull();
    expect(await fails(() => q("delete from public.courses_journal"))).not.toBeNull();
    expect(await fails(() => q("truncate public.courses_journal"))).not.toBeNull();
    expect(await fails(() => call(ids.zed, "insert into public.courses_journal (restaurant_id, action) values ($1, 'faux')", [ids.b]))).not.toBeNull();
    expect((await fails(() => call(ids.zed, "select public.courses_log($1, 'faux', null, '{}'::jsonb)", [ids.b])))).not.toBeNull();
  });
});
