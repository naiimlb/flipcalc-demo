// Module Courses (étape 6) : rayons par magasin et journal, sur le vrai schéma SQL.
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
const ids = { hb: "", b: "", sam: "", zed: "", max: "", eva: "", salam: "", metro: "", samMag: "" };
const q = (sql: string, p?: unknown[]) => db.query<Record<string, unknown>>(sql, p);
async function as<T>(uid: string | null, fn: () => Promise<T>): Promise<T> {
  await db.exec(`select set_config('request.jwt.claim.sub', '${uid ?? ""}', false); set role ${uid ? "authenticated" : "anon"};`);
  try { return await fn(); } finally { await db.exec("reset role; select set_config('request.jwt.claim.sub', '', false);"); }
}
const fails = (fn: () => Promise<unknown>) => fn().then(() => null, (e: { code?: string; message: string }) => e);
const user = async (email: string, prenom: string) => (await q("insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id", [email, JSON.stringify({ prenom })])).rows[0]!.id as string;
const one = async (sql: string, p?: unknown[]) => (await q(sql, p)).rows[0]!;
const call = (uid: string | null, sql: string, p?: unknown[]) => as(uid, () => q(sql, p));
const add = (uid: string, mag: string, nom: string, qte = 1, unite = "pièce", rayon = "Autre") =>
  call(uid, "select public.courses_ligne_ajouter($1, $2, $3, $4, $5, null) id", [mag, nom, qte, unite, rayon]).then((r) => r.rows[0]!.id as string);

beforeAll(async () => {
  db = new PGlite();
  await db.exec(STUB);
  await db.exec(readFileSync(join(__dirname, "../supabase/schema.sql"), "utf8"));
  ids.hb = (await one("select id from public.restaurants where slug = 'hb'")).id as string;
  ids.b = (await one("insert into public.restaurants (slug, nom, sigle) values ('le-b', 'Le B', 'B') returning id")).id as string;
  ids.sam = await user("sam@hb.fr", "Sam");
  ids.zed = await user("zed@b.fr", "Zed");
  ids.max = await user("max@b.fr", "Max");
  ids.eva = await user("eva@b.fr", "Eva");
  await q("update public.profiles set role = 'responsable' where id = $1", [ids.sam]);
  for (const [u, role] of [[ids.zed, "responsable"], [ids.max, "caissier"], [ids.eva, "caissier"]] as const) {
    await q("insert into public.membres (restaurant_id, user_id, role) values ($1, $2, $3)", [ids.b, u, role]);
    await q("delete from public.membres where restaurant_id = $1 and user_id = $2", [ids.hb, u]);
  }
  await call(ids.zed, "select public.resto_set_courses($1, true)", [ids.b]);
  await call(ids.sam, "select public.resto_set_courses($1, true)", [ids.hb]);
  ids.salam = (await one("select id from public.courses_magasins where restaurant_id = $1 and nom = 'Salamarket'", [ids.b])).id as string;
  ids.metro = (await one("select id from public.courses_magasins where restaurant_id = $1 and nom = 'Metro'", [ids.b])).id as string;
  ids.samMag = (await one("select id from public.courses_magasins where restaurant_id = $1 and nom = 'Metro'", [ids.hb])).id as string;
  await call(ids.zed, "select public.courses_acces_definir($1, true)", [ids.max]);
});

describe("rayons d'un magasin", () => {
  const rayons = (u: string, m: string) => call(u, "select rayons from public.courses_magasins where id = $1", [m]).then((r) => r.rows[0]!.rayons as string[]);
  it("le responsable change la liste et l'ordre, nettoyée", async () => {
    await call(ids.zed, "select public.courses_magasin_rayons($1, $2)", [ids.salam, ["  Frais ", "Fruits   et légumes", "", "Épicerie"]]);
    expect(await rayons(ids.zed, ids.salam)).toEqual(["Frais", "Fruits et légumes", "Épicerie"]);
  });
  it("refuse : liste vide, trop longue, doublons, rayon trop long, magasin d'un autre resto, employé", async () => {
    const bad = async (u: string, m: string, list: string[]) => (await fails(() => call(u, "select public.courses_magasin_rayons($1, $2)", [m, list])))?.code;
    expect(await bad(ids.zed, ids.salam, [])).toBe("22023");
    expect(await bad(ids.zed, ids.salam, ["  "])).toBe("22023");
    expect(await bad(ids.zed, ids.salam, Array.from({ length: 21 }, (_, i) => `R${i}`))).toBe("22023");
    expect(await bad(ids.zed, ids.salam, ["Frais", "frais"])).toBe("22023");
    expect(await bad(ids.zed, ids.salam, ["x".repeat(31)])).toBe("22023");
    expect(await bad(ids.zed, ids.samMag, ["Frais"])).toBe("42501");
    expect(await bad(ids.max, ids.salam, ["Frais"])).toBe("42501");
    expect(await rayons(ids.zed, ids.salam)).toEqual(["Frais", "Fruits et légumes", "Épicerie"]);
  });
});

describe("journal pour le responsable", () => {
  it("liste les actions avec les prénoms, le plus récent d'abord", async () => {
    await add(ids.max, ids.salam, "Persil");
    const rows = (await call(ids.zed, "select * from public.courses_journal_lire(50)")).rows;
    expect(rows[0]).toMatchObject({ prenom: "Max", action: "ligne_ajoutee" });
    expect(rows.some((r) => r.action === "rayons_modifies" && r.prenom === "Zed")).toBe(true);
    expect(rows.length).toBeLessThanOrEqual(50);
    expect((await call(ids.zed, "select * from public.courses_journal_lire(1)")).rows).toHaveLength(1);
  });
  it("jamais pour un employé, ni pour un autre resto, ni hors module", async () => {
    expect((await fails(() => call(ids.max, "select * from public.courses_journal_lire()")))?.code).toBe("42501");
    expect((await call(ids.sam, "select * from public.courses_journal_lire()")).rows.some((r) => r.prenom === "Max")).toBe(false);
    expect((await fails(() => call(null, "select * from public.courses_journal_lire()")))).not.toBeNull();
  });
});
