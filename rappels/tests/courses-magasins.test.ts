// Module Courses (étape 2) : les magasins, sur le vrai schéma SQL.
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
const ids = { hb: "", b: "", root: "", sam: "", lea: "", zed: "", max: "", eva: "" };
const q = (sql: string, p?: unknown[]) => db.query<Record<string, unknown>>(sql, p);
async function as<T>(uid: string | null, fn: () => Promise<T>): Promise<T> {
  await db.exec(`select set_config('request.jwt.claim.sub', '${uid ?? ""}', false); set role ${uid ? "authenticated" : "anon"};`);
  try { return await fn(); } finally { await db.exec("reset role; select set_config('request.jwt.claim.sub', '', false);"); }
}
const fails = (fn: () => Promise<unknown>) => fn().then(() => null, (e: { code?: string; message: string }) => e);
const user = async (email: string, prenom: string) => (await q("insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id", [email, JSON.stringify({ prenom })])).rows[0]!.id as string;
const one = async (sql: string, p?: unknown[]) => (await q(sql, p)).rows[0]!;
const call = (uid: string | null, sql: string, p?: unknown[]) => as(uid, () => q(sql, p));
const noms = async (uid: string, extra = "") => (await call(uid, `select nom from public.courses_magasins ${extra} order by ordre, nom`)).rows.map((r) => r.nom as string);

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
  ids.eva = await user("eva@b.fr", "Eva");
  await q("update public.profiles set role = 'responsable' where id = $1", [ids.sam]);
  for (const [u, role] of [[ids.zed, "responsable"], [ids.max, "caissier"], [ids.eva, "caissier"]] as const) {
    await q("insert into public.membres (restaurant_id, user_id, role) values ($1, $2, $3)", [ids.b, u, role]);
    await q("delete from public.membres where restaurant_id = $1 and user_id = $2", [ids.hb, u]);
  }
  await q("insert into public.admins_plateforme (user_id) values ($1)", [ids.root]);
});

describe("les 4 magasins de départ", () => {
  it("n'existent pas tant que le module est éteint", async () => {
    expect((await one("select count(*)::int n from public.courses_magasins")).n).toBe(0);
    expect((await fails(() => call(ids.zed, "select public.courses_magasin_creer('Metro', null)")))?.code).toBe("42501");
  });
  it("sont créés à l'allumage, dans l'ordre", async () => {
    await call(ids.zed, "select public.resto_set_courses($1, true)", [ids.b]);
    expect(await noms(ids.zed)).toEqual(["Salamarket", "Inter resto", "Metro", "Candy Market"]);
  });
  it("éteindre puis rallumer ne duplique rien, même après un renommage ou un archivage", async () => {
    const m = (await call(ids.zed, "select id from public.courses_magasins where nom = 'Metro'")).rows[0]!.id as string;
    await call(ids.zed, "select public.courses_magasin_modifier($1, 'Metro Pro', null, true)", [m]);
    await call(ids.zed, "select public.resto_set_courses($1, false)", [ids.b]);
    await call(ids.zed, "select public.resto_set_courses($1, true)", [ids.b]);
    expect((await one("select count(*)::int n from public.courses_magasins where restaurant_id = $1", [ids.b])).n).toBe(4);
    await call(ids.zed, "select public.courses_magasin_modifier($1, 'Metro', null, false)", [m]);
  });
});

describe("qui voit, qui modifie", () => {
  it("un employé sans accès ne voit rien", async () => {
    expect(await noms(ids.max)).toEqual([]);
  });
  it("avec l'accès, il lit sans pouvoir modifier", async () => {
    await call(ids.zed, "select public.courses_acces_definir($1, true)", [ids.max]);
    expect(await noms(ids.max)).toHaveLength(4);
    const id = (await call(ids.max, "select id from public.courses_magasins limit 1")).rows[0]!.id as string;
    expect((await fails(() => call(ids.max, "select public.courses_magasin_creer('Intrus', null)")))?.code).toBe("42501");
    expect((await fails(() => call(ids.max, "select public.courses_magasin_modifier($1, 'Intrus', null, false)", [id])))?.code).toBe("42501");
    expect((await fails(() => call(ids.max, "select public.courses_magasin_ordonner($1)", [[id]])))?.code).toBe("42501");
    expect(await fails(() => call(ids.max, "update public.courses_magasins set nom = 'x'"))).not.toBeNull();
    expect(await fails(() => call(ids.max, "insert into public.courses_magasins (restaurant_id, nom) values ($1, 'x')", [ids.b]))).not.toBeNull();
    expect(await fails(() => call(ids.max, "delete from public.courses_magasins"))).not.toBeNull();
  });
  it("retirer l'accès coupe la lecture ; un autre employé reste sans accès", async () => {
    await call(ids.zed, "select public.courses_acces_definir($1, false)", [ids.max]);
    expect(await noms(ids.max)).toEqual([]);
    expect(await noms(ids.eva)).toEqual([]);
  });
  it("les autres restos ne voient rien et ne peuvent rien faire sur ces magasins", async () => {
    expect(await noms(ids.lea)).toEqual([]);
    expect(await noms(ids.sam)).toEqual([]);
    await call(ids.root, "select public.resto_set_courses($1, true)", [ids.hb]);
    expect(await noms(ids.sam)).toHaveLength(4);
    expect(await noms(ids.zed)).toHaveLength(4);
    const idB = (await one("select id from public.courses_magasins where restaurant_id = $1 limit 1", [ids.b])).id as string;
    expect((await fails(() => call(ids.sam, "select public.courses_magasin_modifier($1, 'Piraté', null, false)", [idB])))?.code).toBe("42501");
    expect((await fails(() => call(ids.sam, "select public.courses_magasin_ordonner($1)", [[idB]])))?.code).toBe("42501");
    expect((await one("select count(*)::int n from public.courses_magasins where nom = 'Piraté'")).n).toBe(0);
    await call(ids.root, "select public.resto_set_courses($1, false)", [ids.hb]);
  });
});

describe("gestion par le responsable", () => {
  it("ajoute un magasin, nettoyé, à la fin de la liste", async () => {
    const id = (await call(ids.zed, "select public.courses_magasin_creer('  Grand   Frais ', null) as id")).rows[0]!.id as string;
    expect((await one("select nom, ordre from public.courses_magasins where id = $1", [id]))).toMatchObject({ nom: "Grand Frais", ordre: 4 });
  });
  it("refuse un nom vide, trop long ou déjà pris (sans tenir compte de la casse)", async () => {
    expect((await fails(() => call(ids.zed, "select public.courses_magasin_creer('   ', null)")))?.code).toBe("22023");
    expect((await fails(() => call(ids.zed, "select public.courses_magasin_creer($1, null)", ["x".repeat(41)])))?.code).toBe("22023");
    expect((await fails(() => call(ids.zed, "select public.courses_magasin_creer('METRO', null)")))?.code).toBe("23505");
  });
  it("renomme, archive et restaure ; un nom archivé peut être réutilisé", async () => {
    const id = (await call(ids.zed, "select id from public.courses_magasins where nom = 'Grand Frais'")).rows[0]!.id as string;
    await call(ids.zed, "select public.courses_magasin_modifier($1, 'Grand Frais Sud', null, false)", [id]);
    await call(ids.zed, "select public.courses_magasin_modifier($1, 'Grand Frais Sud', null, true)", [id]);
    await call(ids.zed, "select public.courses_magasin_creer('Grand Frais Sud', null)");
    expect((await fails(() => call(ids.zed, "select public.courses_magasin_modifier($1, 'Grand Frais Sud', null, false)", [id])))?.code).toBe("23505");
  });
  it("un fournisseur d'un autre resto est refusé, le sien est accepté puis peut être retiré", async () => {
    const mine = (await one("insert into public.stock_fournisseurs (restaurant_id, nom) values ($1, 'Frais B') returning id", [ids.b])).id as string;
    const other = (await one("insert into public.stock_fournisseurs (restaurant_id, nom) values ($1, 'Frais HB') returning id", [ids.hb])).id as string;
    const id = (await call(ids.zed, "select id from public.courses_magasins where nom = 'Metro'")).rows[0]!.id as string;
    expect((await fails(() => call(ids.zed, "select public.courses_magasin_modifier($1, 'Metro', $2, false)", [id, other])))?.code).toBe("42501");
    expect((await fails(() => call(ids.zed, "select public.courses_magasin_creer('Autre', $1)", [other])))?.code).toBe("42501");
    await call(ids.zed, "select public.courses_magasin_modifier($1, 'Metro', $2, false)", [id, mine]);
    expect((await one("select fournisseur_id from public.courses_magasins where id = $1", [id])).fournisseur_id).toBe(mine);
    await call(ids.zed, "select public.courses_magasin_modifier($1, 'Metro', null, false)", [id]);
    expect((await one("select fournisseur_id from public.courses_magasins where id = $1", [id])).fournisseur_id).toBeNull();
  });
  it("change l'ordre ; une liste avec un magasin étranger ou en double est refusée", async () => {
    const rows = (await call(ids.zed, "select id, nom from public.courses_magasins where not archive order by ordre")).rows;
    const renv = rows.map((r) => r.id as string).reverse();
    await call(ids.zed, "select public.courses_magasin_ordonner($1)", [renv]);
    expect((await noms(ids.zed, "where not archive"))[0]).toBe(rows[rows.length - 1]!.nom);
    const idHb = (await one("select id from public.courses_magasins where restaurant_id = $1 limit 1", [ids.hb])).id as string;
    expect((await fails(() => call(ids.zed, "select public.courses_magasin_ordonner($1)", [[renv[0], idHb]])))?.code).toBe("42501");
    expect((await fails(() => call(ids.zed, "select public.courses_magasin_ordonner($1)", [[renv[0], renv[0]]])))?.code).toBe("42501");
  });
  it("20 magasins actifs au plus", async () => {
    const actifs = (await one("select count(*)::int n from public.courses_magasins where restaurant_id = $1 and not archive", [ids.b])).n as number;
    for (let i = actifs; i < 20; i++) await call(ids.zed, "select public.courses_magasin_creer($1, null)", [`Magasin ${i}`]);
    expect((await fails(() => call(ids.zed, "select public.courses_magasin_creer('Un de trop', null)")))?.code).toBe("22023");
  });
  it("tout est au journal, lisible par le responsable de CE resto seulement", async () => {
    const actions = (await call(ids.zed, "select distinct action from public.courses_journal")).rows.map((r) => r.action);
    for (const a of ["magasins_crees", "magasin_cree", "magasin_archive", "magasin_restaure", "magasin_modifie", "magasins_ordonnes"]) expect(actions).toContain(a);
    expect((await call(ids.sam, "select * from public.courses_journal where restaurant_id = $1", [ids.b])).rows).toHaveLength(0);
  });
  it("les fonctions internes sont fermées aux rôles de l'app", async () => {
    expect(await fails(() => call(ids.zed, "select public.courses_gerant()"))).not.toBeNull();
    expect(await fails(() => call(ids.zed, "select public.courses_magasins_semer($1)", [ids.b]))).not.toBeNull();
    expect(await fails(() => call(null, "select public.courses_magasin_creer('x', null)"))).not.toBeNull();
  });
});
