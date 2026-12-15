// Module Courses (étape 5) : fin des courses et compte rendu, sur le vrai schéma SQL.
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
const sortie = async (id: string) => one("select * from public.courses_sorties where id = $1", [id]);

describe("terminer les courses", () => {
  let sid = "";
  let sid2 = "";
  const L: Record<string, string> = {};
  it("fige le rapport : acheté, partiel, manquants, remplacé, oubli", async () => {
    for (const [k, qte] of [["tomates", 5], ["lait", 6], ["sel", 2], ["huile", 3], ["riz", 4], ["thym", 1], ["sucre", 8]] as const) L[k] = await add(ids.zed, ids.salam, k, qte, "kg");
    await send(ids.max, [
      { id: uid(), t: "achete", ligne: L.tomates },
      { id: uid(), t: "partiel", ligne: L.lait, qte: 2 },
      { id: uid(), t: "introuvable", ligne: L.sel },
      { id: uid(), t: "rupture", ligne: L.huile },
      { id: uid(), t: "trop_cher", ligne: L.riz, prix: 9.5 },
      { id: uid(), t: "remplace", ligne: L.thym, par: "Herbes de Provence" },
      { id: uid(), t: "ajout", ligne: uid(), magasin: ids.salam, nom: "Oubli", qte: 1, unite: "pièce", rayon: "Autre" },
    ]);
    sid = await terminer(ids.max, ids.salam);
    const s = await sortie(sid);
    expect(s).toMatchObject({ magasin_nom: "Salamarket", par_prenom: "Max", a_traiter: 6 });
    const r = s.rapport as { achetes: { nom: string; achetee: number; remplace_par: string | null }[]; manquants: { nom: string; motif: string; reste: number; achetee: number | null; prix: number | null }[] };
    expect(r.achetes.map((a) => [a.nom, a.achetee, a.remplace_par])).toEqual(expect.arrayContaining([["tomates", 5, null], ["lait", 2, null], ["thym", 1, "Herbes de Provence"]]));
    const m = Object.fromEntries(r.manquants.map((x) => [x.nom, x]));
    expect(Object.keys(m).sort()).toEqual(["Oubli", "huile", "lait", "riz", "sel", "sucre"]);
    expect(m.lait).toMatchObject({ motif: "partiel", reste: 4, achetee: 2 });
    expect(m.sel!.motif).toBe("introuvable");
    expect(m.huile!.motif).toBe("rupture");
    expect(m.riz).toMatchObject({ motif: "trop_cher", prix: 9.5 });
    expect(m.sucre!.motif).toBe("non_fait");
  });
  it("les achetés quittent la liste ; les autres restent, marqués reportés", async () => {
    const rest = (await call(ids.zed, "select nom, qte::float q, statut, reporte, motif from public.courses_lignes where magasin_id = $1 and cloture_le is null order by nom", [ids.salam])).rows;
    const by = Object.fromEntries(rest.map((r) => [r.nom as string, r]));
    expect(rest.map((r) => r.nom)).not.toEqual(expect.arrayContaining(["tomates", "thym"]));
    expect(by.lait).toMatchObject({ q: 4, statut: "a_acheter", reporte: true, motif: "partiel" });
    expect(by.sel).toMatchObject({ statut: "a_acheter", reporte: true, motif: "introuvable" });
    expect(by.sucre).toMatchObject({ reporte: true, motif: "non_fait" });
    const closed = await one("select count(*)::int n from public.courses_lignes where sortie_id = $1 and cloture_le is not null", [sid]);
    expect(closed.n).toBe(2);
  });
  it("renvoyer la même clé ne crée pas une seconde sortie", async () => {
    const cle = uid();
    await send(ids.zed, [{ id: uid(), t: "achete", ligne: (await one("select id from public.courses_lignes where nom = 'sucre'")).id }]);
    const a = await terminer(ids.zed, ids.salam, cle);
    sid2 = a;
    const b = await terminer(ids.zed, ids.salam, cle);
    expect(b).toBe(a);
    expect((await one("select count(*)::int n from public.courses_sorties where cle = $1", [cle])).n).toBe(1);
  });
  it("refuse sans accès, sans produit, ou sur le magasin d'un autre resto", async () => {
    expect((await fails(() => terminer(ids.eva, ids.salam)))?.code).toBe("42501");
    expect((await fails(() => terminer(ids.zed, ids.metro)))?.code).toBe("22023");
    expect((await fails(() => terminer(ids.sam, ids.salam)))?.code).toBe("42501");
  });
  it("lecture : le resto voit ses sorties, pas les autres", async () => {
    expect((await call(ids.max, "select id from public.courses_sorties")).rows.length).toBeGreaterThan(0);
    expect((await call(ids.eva, "select id from public.courses_sorties")).rows).toEqual([]);
    expect((await call(ids.sam, "select id from public.courses_sorties")).rows).toEqual([]);
    expect((await fails(() => call(ids.zed, "update public.courses_sorties set a_traiter = 0")))).not.toBeNull();
  });
  it("le responsable est prévenu (une fois), pas celui qui termine", async () => {
    const rows = (await q("select user_id, kind, who, detail, service_date from public.push_outbox where kind = 'courses' order by id")).rows;
    const first = rows[0]!;
    expect(first).toMatchObject({ user_id: ids.zed, who: "Max" });
    expect(String(first.detail)).toMatch(/^Salamarket : 3 achetés, 6 manquants, 1 remplacé$/);
    expect(rows.filter((r) => r.user_id === ids.max)).toEqual([]);
    expect(rows.filter((r) => r.user_id === ids.zed)).toHaveLength(1); // la seconde sortie a été faite par le responsable lui-même
  });

  it("décisions : racheter ailleurs, reporter, supprimer (responsable seulement)", async () => {
    const id = (n: string) => one("select id from public.courses_lignes where nom = $1 and cloture_le is null and magasin_id = $2", [n, ids.salam]).then((r) => r.id as string);
    const sel = await id("sel"), huile = await id("huile"), riz = await id("riz");
    expect((await fails(() => call(ids.max, "select public.courses_decider($1, 'supprimer')", [sel])))?.code).toBe("42501");
    await call(ids.zed, "select public.courses_decider($1, 'racheter', $2)", [sel, ids.metro]);
    expect(await one("select magasin_id, reporte, motif from public.courses_lignes where id = $1", [sel])).toMatchObject({ magasin_id: ids.metro, reporte: false, motif: null });
    await call(ids.zed, "select public.courses_decider($1, 'reporter')", [huile]);
    expect((await one("select reporte from public.courses_lignes where id = $1", [huile])).reporte).toBe(true);
    await call(ids.zed, "select public.courses_decider($1, 'supprimer')", [riz]);
    expect((await q("select 1 from public.courses_lignes where id = $1", [riz])).rows).toHaveLength(0);
    expect((await sortie(sid)).a_traiter).toBe(0); // reprise par la sortie suivante : jamais comptée deux fois
    const s = await sortie(sid2);
    expect(s.a_traiter).toBe(2); // 5 manquants repris − 3 décisions
    expect(Object.values(s.decisions as Record<string, { d: string }>).map((d) => d.d).sort()).toEqual(["racheter", "reporter", "supprimer"]);
    await call(ids.zed, "select public.courses_decider($1, 'reporter')", [huile]); // décider deux fois ne compte qu'une fois
    expect((await sortie(sid2)).a_traiter).toBe(2);
  });
  it("décisions refusées : même magasin, magasin d'un autre resto, décision inconnue, produit d'un autre resto", async () => {
    const lait = (await one("select id from public.courses_lignes where nom = 'lait' and cloture_le is null")).id as string;
    expect((await fails(() => call(ids.zed, "select public.courses_decider($1, 'racheter', $2)", [lait, ids.salam])))?.code).toBe("42501");
    expect((await fails(() => call(ids.zed, "select public.courses_decider($1, 'racheter', $2)", [lait, ids.samMag])))?.code).toBe("42501");
    expect((await fails(() => call(ids.zed, "select public.courses_decider($1, 'jeter')", [lait])))?.code).toBe("22023");
    expect((await fails(() => call(ids.sam, "select public.courses_decider($1, 'reporter')", [lait])))?.code).toBe("42501");
  });
  it("tout est au journal", async () => {
    const acts = (await call(ids.zed, "select distinct action from public.courses_journal")).rows.map((r) => r.action);
    expect(acts).toEqual(expect.arrayContaining(["courses_terminees", "decision_racheter", "decision_reporter", "decision_supprimer"]));
  });
});
