// Module Courses (étape 3) : les listes de courses, sur le vrai schéma SQL.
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
const ids = { hb: "", b: "", sam: "", zed: "", max: "", eva: "", salam: "", metro: "", samMag: "", four: "" };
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
const lignes = async (uid: string, mag: string) =>
  (await call(uid, "select nom, qte::float, unite, rayon, source from public.courses_lignes where magasin_id = $1 and cloture_le is null order by created_at, nom", [mag])).rows;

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

describe("ajouter, modifier, déplacer, supprimer", () => {
  it("le responsable et l'employé autorisé ajoutent ; un employé sans accès est refusé", async () => {
    await add(ids.zed, ids.salam, "Tomates", 5, "kg", "Fruits et légumes");
    await add(ids.max, ids.salam, "Citrons", 2, "kg", "Fruits et légumes");
    expect((await fails(() => add(ids.eva, ids.salam, "Sel")))?.code).toBe("42501");
    expect((await lignes(ids.zed, ids.salam)).map((r) => r.nom)).toEqual(["Tomates", "Citrons"]);
    expect((await lignes(ids.eva, ids.salam))).toEqual([]);
  });
  it("le même produit (même unité) s'additionne, sans tenir compte de la casse", async () => {
    await add(ids.max, ids.salam, "  tomates ", 3, "kg");
    const l = await lignes(ids.zed, ids.salam);
    expect(l.filter((r) => String(r.nom).toLowerCase() === "tomates")).toHaveLength(1);
    expect(l.find((r) => r.nom === "Tomates")?.qte).toBe(8);
    await add(ids.zed, ids.salam, "Tomates", 1, "pièce"); // autre unité : ligne distincte
    expect((await lignes(ids.zed, ids.salam)).filter((r) => r.nom === "Tomates")).toHaveLength(2);
  });
  it("un envoi rejoué avec le même identifiant ne crée pas de doublon", async () => {
    const id = "11111111-1111-4111-8111-111111111111";
    for (let i = 0; i < 2; i++) await call(ids.max, "select public.courses_ligne_ajouter($1, 'Cumin', 1, 'sachet', 'Épicerie', null, 'oubli', $2)", [ids.salam, id]);
    expect((await lignes(ids.zed, ids.salam)).filter((r) => r.nom === "Cumin")).toHaveLength(1);
  });
  it("valide les valeurs", async () => {
    for (const [nom, qte] of [["", 1], ["Sel", 0], ["Sel", -2], ["Sel", 100001], ["x".repeat(81), 1]] as const) {
      expect((await fails(() => add(ids.zed, ids.salam, nom, qte)))?.code).toBe("22023");
    }
    expect((await fails(() => add(ids.zed, "00000000-0000-4000-8000-000000000000", "Sel")))?.code).toBe("42501");
  });
  it("modifie, déplace (en additionnant si le produit y est déjà) et supprime", async () => {
    const id = await add(ids.zed, ids.salam, "Persil", 1, "botte", "Fruits et légumes");
    await call(ids.max, "select public.courses_ligne_modifier($1, 'Persil plat', 2, 'botte', 'Fruits et légumes', 'bien vert')", [id]);
    expect((await one("select nom, qte::float q, note from public.courses_lignes where id = $1", [id]))).toMatchObject({ nom: "Persil plat", q: 2, note: "bien vert" });
    await add(ids.zed, ids.metro, "Persil plat", 3, "botte");
    await call(ids.max, "select public.courses_ligne_deplacer($1, $2)", [id, ids.metro]);
    const metro = await lignes(ids.zed, ids.metro);
    expect(metro.filter((r) => r.nom === "Persil plat")).toEqual([expect.objectContaining({ qte: 5 })]);
    expect((await q("select 1 from public.courses_lignes where id = $1", [id])).rows).toHaveLength(0);
    const other = await add(ids.zed, ids.salam, "Basilic", 1);
    await call(ids.zed, "select public.courses_ligne_deplacer($1, $2)", [other, ids.metro]);
    expect((await one("select magasin_id from public.courses_lignes where id = $1", [other])).magasin_id).toBe(ids.metro);
    await call(ids.max, "select public.courses_ligne_supprimer($1)", [other]);
    expect((await fails(() => call(ids.max, "select public.courses_ligne_supprimer($1)", [other])))?.code).toBe("42501");
  });
  it("aucune écriture directe sur les tables", async () => {
    expect((await fails(() => call(ids.zed, "insert into public.courses_lignes (restaurant_id, magasin_id, nom) values ($1, $2, 'X')", [ids.b, ids.salam])))).not.toBeNull();
    expect((await fails(() => call(ids.zed, "update public.courses_lignes set nom = 'Z'")))).not.toBeNull();
    expect((await fails(() => call(ids.zed, "delete from public.courses_lignes")))).not.toBeNull();
    expect((await fails(() => call(ids.zed, "update public.courses_articles set favori = true")))).not.toBeNull();
  });
});

describe("étanchéité entre restos", () => {
  it("un autre resto ne voit rien et ne peut rien toucher", async () => {
    const l = await add(ids.zed, ids.salam, "Secret", 1);
    expect(await lignes(ids.sam, ids.salam)).toEqual([]);
    expect((await call(ids.sam, "select * from public.courses_articles")).rows.some((r) => r.nom === "Secret")).toBe(false);
    expect((await fails(() => add(ids.sam, ids.salam, "Intrus")))?.code).toBe("42501");
    expect((await fails(() => call(ids.sam, "select public.courses_ligne_supprimer($1)", [l])))?.code).toBe("42501");
    expect((await fails(() => call(ids.sam, "select public.courses_ligne_deplacer($1, $2)", [l, ids.samMag])))?.code).toBe("42501");
    expect((await fails(() => call(ids.zed, "select public.courses_ligne_deplacer($1, $2)", [l, ids.samMag])))?.code).toBe("42501");
  });
});

describe("catalogue et favoris", () => {
  it("un produit ajouté entre au catalogue, avec son magasin et son rayon habituels", async () => {
    const a = await one("select unite, rayon, favori, magasin_id from public.courses_articles where lower(nom) = 'citrons' and restaurant_id = $1", [ids.b]);
    expect(a).toMatchObject({ unite: "kg", rayon: "Fruits et légumes", favori: false, magasin_id: ids.salam });
  });
  it("épingler et retirer un favori (même pour un produit encore inconnu)", async () => {
    await call(ids.max, "select public.courses_favori('Citrons', true)");
    await call(ids.max, "select public.courses_favori('Huile', true, $1, 'bidon', 'Épicerie')", [ids.metro]);
    const fav = (await call(ids.zed, "select nom from public.courses_articles where favori order by nom")).rows.map((r) => r.nom);
    expect(fav).toEqual(["Citrons", "Huile"]);
    await call(ids.zed, "select public.courses_favori('citrons', false)");
    expect((await call(ids.zed, "select nom from public.courses_articles where favori")).rows.map((r) => r.nom)).toEqual(["Huile"]);
    expect((await fails(() => call(ids.eva, "select public.courses_favori('X', true)")))?.code).toBe("42501");
  });
});

describe("propositions depuis le stock", () => {
  it("rien tant que le stock est éteint ou le magasin sans fournisseur", async () => {
    expect((await call(ids.zed, "select public.courses_propositions($1) p", [ids.salam])).rows[0]!.p).toEqual([]);
  });
  it("les produits sous la cible du fournisseur lié, jamais ajoutés sans appui", async () => {
    await q("update public.restaurants set stock_actif = true where id = $1", [ids.b]);
    ids.four = (await one("insert into public.stock_fournisseurs (restaurant_id, nom) values ($1, 'Grossiste') returning id", [ids.b])).id as string;
    const other = (await one("insert into public.stock_fournisseurs (restaurant_id, nom) values ($1, 'Autre') returning id", [ids.b])).id as string;
    await q("update public.courses_magasins set fournisseur_id = $1 where id = $2", [ids.four, ids.salam]);
    const mk = async (nom: string, four: string, cible: number, stock: number) =>
      (await one("insert into public.stock_produits (restaurant_id, nom, zone, unite, fournisseur_id, cible, stock) values ($1, $2, 'Sec', 'kg', $3, $4, $5) returning id", [ids.b, nom, four, cible, stock])).id as string;
    const farine = await mk("Farine", ids.four, 10, 2);
    await mk("Riz", ids.four, 5, 5); // pas en alerte
    await mk("Sucre", other, 5, 0); // autre fournisseur
    await mk("Tomates", ids.four, 10, 0); // déjà dans la liste du magasin
    const p = (await call(ids.max, "select public.courses_propositions($1) p", [ids.salam])).rows[0]!.p as { nom: string; qte: number }[];
    expect(p.map((x) => [x.nom, x.qte])).toEqual([["Farine", 8]]);
    expect((await lignes(ids.max, ids.salam)).some((l) => l.nom === "Farine")).toBe(false);
    expect((await call(ids.max, "select public.courses_propositions_ajouter($1, $2) n", [ids.salam, [farine]])).rows[0]!.n).toBe(1);
    expect((await lignes(ids.max, ids.salam)).find((l) => l.nom === "Farine")).toMatchObject({ qte: 8, unite: "kg", source: "stock" });
    expect((await call(ids.max, "select public.courses_propositions_ajouter($1, $2) n", [ids.salam, [farine]])).rows[0]!.n).toBe(0);
    expect((await fails(() => call(ids.eva, "select public.courses_propositions($1)", [ids.salam])))?.code).toBe("42501");
  });
});

describe("journal et fonctions internes", () => {
  it("chaque action est au journal, lisible par le responsable seulement", async () => {
    const actions = (await call(ids.zed, "select distinct action from public.courses_journal")).rows.map((r) => r.action);
    expect(actions).toEqual(expect.arrayContaining(["ligne_ajoutee", "ligne_fusionnee", "ligne_modifiee", "ligne_deplacee", "ligne_supprimee", "favori_defini", "propositions_ajoutees"]));
    expect((await call(ids.max, "select * from public.courses_journal")).rows).toEqual([]);
  });
  it("courses_acteur reste interne", async () => {
    expect((await fails(() => call(ids.zed, "select public.courses_acteur()")))).not.toBeNull();
  });
});
