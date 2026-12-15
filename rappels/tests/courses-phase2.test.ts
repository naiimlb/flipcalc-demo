// Module Courses (phase 2) : photos, prix, ticket, stock, sur le vrai schéma SQL.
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

let n = 0;
const uid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
const send = (u: string, actions: object[]) => call(u, "select public.courses_appliquer($1::jsonb) r", [JSON.stringify(actions)]);
const terminer = (u: string, mag: string, cle = uid()) => call(u, "select public.courses_terminer($1, $2, now()) id", [mag, cle]).then((r) => r.rows[0]!.id as string);

describe("photos", () => {
  it("un membre autorisé ajoute et retire la photo d'un produit de son resto", async () => {
    const l = await add(ids.max, ids.salam, "citrons");
    await call(ids.max, "select public.courses_ligne_photo($1, $2)", [l, `${ids.b}/photos/${l}.jpg`]);
    expect((await one("select photo_path from public.courses_lignes where id = $1", [l])).photo_path).toBe(`${ids.b}/photos/${l}.jpg`);
    await call(ids.max, "select public.courses_ligne_photo($1, null)", [l]);
    expect((await one("select photo_path from public.courses_lignes where id = $1", [l])).photo_path).toBeNull();
  });
  it("refuse un chemin hors du dossier du resto, un faux dossier, un chemin qui remonte, un autre resto, sans accès", async () => {
    const l = await add(ids.max, ids.salam, "limes");
    for (const p of [`${ids.hb}/photos/x.jpg`, `${ids.b}/tickets/x.jpg`, `${ids.b}/photos/../x.jpg`, `${ids.b}/photos/a/b.jpg`, "x.jpg"]) {
      expect((await fails(() => call(ids.max, "select public.courses_ligne_photo($1, $2)", [l, p])))?.code).toBe("22023");
    }
    expect((await fails(() => call(ids.eva, "select public.courses_ligne_photo($1, $2)", [l, `${ids.b}/photos/x.jpg`])))?.code).toBe("42501");
    expect((await fails(() => call(ids.sam, "select public.courses_ligne_photo($1, $2)", [l, `${ids.hb}/photos/x.jpg`])))?.code).toBe("42501");
  });
});

describe("prix payés : saisis par l'employé, lus par le responsable seulement", () => {
  let sid = "";
  const L: Record<string, string> = {};
  it("l'employé saisit un prix, ne peut pas le relire ; la table n'est pas lisible", async () => {
    for (const k of ["pommes", "poires", "kiwis"]) L[k] = await add(ids.zed, ids.metro, k, 2, "kg");
    await send(ids.max, [
      { id: uid(), t: "achete", ligne: L.pommes }, { id: uid(), t: "prix", ligne: L.pommes, prix: 7.5 },
      { id: uid(), t: "partiel", ligne: L.poires, qte: 1 }, { id: uid(), t: "prix", ligne: L.poires, prix: 2.25 },
      { id: uid(), t: "rupture", ligne: L.kiwis }, { id: uid(), t: "prix", ligne: L.kiwis, prix: 99 },
    ]);
    expect((await fails(() => call(ids.max, "select * from public.courses_prix")))).not.toBeNull();
    expect((await fails(() => call(ids.zed, "select * from public.courses_prix")))).not.toBeNull();
    expect((await one("select count(*)::int n from public.courses_prix")).n).toBe(3);
    expect((await fails(() => call(ids.max, "insert into public.courses_prix (ligne_id, restaurant_id, prix) values ($1, $2, 1)", [L.pommes, ids.b])))).not.toBeNull();
  });
  it("prix absurde ou ligne d'un autre resto : ignoré sans casser le lot ; annuler efface le prix", async () => {
    const r = await send(ids.max, [{ id: uid(), t: "prix", ligne: L.pommes, prix: -3 }, { id: uid(), t: "prix", ligne: L.pommes, prix: 500000 }, { id: uid(), t: "prix", ligne: "00000000-0000-4000-8000-00000000ffff", prix: 3 }]);
    expect((r.rows[0]!.r as { ignorees: number }).ignorees).toBe(3);
    expect(Number((await one("select prix from public.courses_prix where ligne_id = $1", [L.pommes])).prix)).toBe(7.5);
    await send(ids.max, [{ id: uid(), t: "annule", ligne: L.kiwis }]);
    expect((await one("select count(*)::int n from public.courses_prix where ligne_id = $1", [L.kiwis])).n).toBe(0);
    await send(ids.max, [{ id: uid(), t: "rupture", ligne: L.kiwis }]);
  });
  it("à la fin, le total ne compte que ce qui a été acheté ; le responsable le lit, pas l'employé", async () => {
    sid = await terminer(ids.max, ids.metro);
    const p = await one("select total::float t, detail from public.courses_sorties_prive where sortie_id = $1", [sid]);
    expect(p.t).toBeCloseTo(9.75);
    expect((p.detail as { nom: string }[]).map((d) => d.nom).sort()).toEqual(["poires", "pommes"]);
    expect((await one("select count(*)::int n from public.courses_prix")).n).toBe(0);
    expect((await call(ids.zed, "select total::float t from public.courses_sorties_prive where sortie_id = $1", [sid])).rows[0]!.t).toBeCloseTo(9.75);
    expect((await call(ids.max, "select * from public.courses_sorties_prive")).rows).toEqual([]);
    expect((await call(ids.sam, "select * from public.courses_sorties_prive")).rows).toEqual([]);
    expect((await fails(() => call(ids.zed, "update public.courses_sorties_prive set total = 0")))).not.toBeNull();
  });
  it("sans prix saisi : total vide", async () => {
    const l = await add(ids.zed, ids.metro, "sans prix");
    await send(ids.zed, [{ id: uid(), t: "achete", ligne: l }]);
    const s = await terminer(ids.zed, ids.metro);
    expect((await one("select total from public.courses_sorties_prive where sortie_id = $1", [s])).total).toBeNull();
  });
});

describe("ticket de caisse", () => {
  it("celui qui a fait les courses et le responsable l'ajoutent ; lecture au responsable seulement ; chemin contrôlé", async () => {
    const l = await add(ids.max, ids.metro, "ail");
    await send(ids.max, [{ id: uid(), t: "achete", ligne: l }]);
    const s = await terminer(ids.max, ids.metro);
    await call(ids.max, "select public.courses_sortie_ticket($1, $2)", [s, `${ids.b}/tickets/${s}.jpg`]);
    expect((await call(ids.zed, "select ticket_path from public.courses_sorties_prive where sortie_id = $1", [s])).rows[0]!.ticket_path).toBe(`${ids.b}/tickets/${s}.jpg`);
    expect((await fails(() => call(ids.max, "select public.courses_sortie_ticket($1, $2)", [s, `${ids.b}/photos/x.jpg`])))?.code).toBe("22023");
    expect((await fails(() => call(ids.eva, "select public.courses_sortie_ticket($1, $2)", [s, `${ids.b}/tickets/y.jpg`])))?.code).toBe("42501");
    // un autre employé autorisé, qui n'a pas fait ces courses, ne peut pas y toucher
    await call(ids.zed, "select public.courses_acces_definir($1, true)", [ids.eva]);
    expect((await fails(() => call(ids.eva, "select public.courses_sortie_ticket($1, $2)", [s, `${ids.b}/tickets/y.jpg`])))?.code).toBe("42501");
    await call(ids.zed, "select public.courses_sortie_ticket($1, null)", [s]);
    expect((await one("select ticket_path from public.courses_sorties_prive where sortie_id = $1", [s])).ticket_path).toBeNull();
    await call(ids.zed, "select public.courses_acces_definir($1, false)", [ids.eva]);
  });
});

describe("mise à jour du stock", () => {
  let s1 = ""; let tomates = ""; let sel = "";
  it("module stock éteint : rien à proposer et rien à appliquer", async () => {
    const l = await add(ids.zed, ids.salam, "Tomates", 5, "kg");
    await send(ids.zed, [{ id: uid(), t: "achete", ligne: l }]);
    s1 = await terminer(ids.zed, ids.salam);
    const r = (await call(ids.zed, "select public.courses_stock_propositions($1) r", [s1])).rows[0]!.r as { stock: boolean; items: unknown[] };
    expect(r).toMatchObject({ stock: false, items: [] });
    expect((await fails(() => call(ids.zed, "select public.courses_stock_appliquer($1, true)", [s1])))?.code).toBe("42501");
  });
  it("propose les produits du stock (même nom), applique une seule fois, seulement à l'unité identique", async () => {
    await call(ids.zed, "select public.resto_set_stock($1, true, '{Sec}')", [ids.b]);
    tomates = (await one("insert into public.stock_produits (restaurant_id, nom, zone, unite, stock) values ($1, 'tomates', 'Sec', 'kg', 2) returning id", [ids.b])).id as string;
    sel = (await one("insert into public.stock_produits (restaurant_id, nom, zone, unite, stock) values ($1, 'Sel', 'Sec', 'pièce', 1) returning id", [ids.b])).id as string;
    const l1 = await add(ids.zed, ids.salam, "sel", 3, "kg");
    const l2 = await add(ids.zed, ids.salam, "Riz inconnu", 1, "kg");
    await send(ids.zed, [{ id: uid(), t: "achete", ligne: l1 }, { id: uid(), t: "achete", ligne: l2 }]);
    const s2 = await terminer(ids.zed, ids.salam);
    const p = (await call(ids.zed, "select public.courses_stock_propositions($1) r", [s2])).rows[0]!.r as { items: { produit_nom: string; ajout: number; meme_unite: boolean }[] };
    expect(p.items.map((i) => [i.produit_nom, i.ajout, i.meme_unite])).toEqual([["Sel", 3, false]]);
    const p1 = (await call(ids.zed, "select public.courses_stock_propositions($1) r", [s1])).rows[0]!.r as { items: { produit_nom: string; ajout: number; meme_unite: boolean }[] };
    expect(p1.items.map((i) => [i.produit_nom, i.ajout, i.meme_unite])).toEqual([["tomates", 5, true]]);
    expect(Number((await call(ids.zed, "select public.courses_stock_appliquer($1, true) n", [s1])).rows[0]!.n)).toBe(1);
    expect(Number((await one("select stock from public.stock_produits where id = $1", [tomates])).stock)).toBe(7);
    expect((await fails(() => call(ids.zed, "select public.courses_stock_appliquer($1, true)", [s1])))?.code).toBe("22023");
    expect(Number((await one("select stock from public.stock_produits where id = $1", [tomates])).stock)).toBe(7);
    expect(Number((await call(ids.zed, "select public.courses_stock_appliquer($1, true) n", [s2])).rows[0]!.n)).toBe(0);
    expect(Number((await one("select stock from public.stock_produits where id = $1", [sel])).stock)).toBe(1);
    expect((await one("select stock_decision from public.courses_sorties_prive where sortie_id = $1", [s1])).stock_decision).toBe("applique");
  });
  it("refuser garde le stock tel quel ; l'employé et un autre resto n'y touchent pas", async () => {
    const l = await add(ids.zed, ids.salam, "tomates", 4, "kg");
    await send(ids.zed, [{ id: uid(), t: "achete", ligne: l }]);
    const s3 = await terminer(ids.zed, ids.salam);
    expect((await fails(() => call(ids.max, "select public.courses_stock_appliquer($1, true)", [s3])))?.code).toBe("42501");
    expect((await fails(() => call(ids.sam, "select public.courses_stock_appliquer($1, true)", [s3])))?.code).toBe("42501");
    expect((await fails(() => call(ids.max, "select public.courses_stock_propositions($1)", [s3])))?.code).toBe("42501");
    await call(ids.zed, "select public.courses_stock_appliquer($1, false)", [s3]);
    expect(Number((await one("select stock from public.stock_produits where id = $1", [tomates])).stock)).toBe(7);
    expect((await one("select stock_decision from public.courses_sorties_prive where sortie_id = $1", [s3])).stock_decision).toBe("ignore");
  });
});
