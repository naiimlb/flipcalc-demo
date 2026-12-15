// Module Courses (étape 4) : le mode magasin (courses_appliquer), sur le vrai schéma SQL.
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
type R = { appliquees: number; doublons: number; ignorees: number; ids: string[] };
const send = (u: string, actions: object[]) => call(u, "select public.courses_appliquer($1::jsonb) r", [JSON.stringify(actions)]).then((r) => r.rows[0]!.r as R);
const get = async (id: string) => one("select statut, qte_achetee::float qa, prix_constate::float prix, remplace_par, motif from public.courses_lignes where id = $1", [id]);
const mk = (nom: string, qte = 4) => add(ids.zed, ids.salam, nom, qte, "kg");

describe("courses_appliquer", () => {
  it("applique chaque sorte d'action", async () => {
    const [a, p, i, r, t, m] = [await mk("A"), await mk("P"), await mk("I"), await mk("R"), await mk("T"), await mk("M")];
    const res = await send(ids.max, [
      { id: uid(), t: "achete", ligne: a },
      { id: uid(), t: "partiel", ligne: p, qte: 1.5 },
      { id: uid(), t: "introuvable", ligne: i },
      { id: uid(), t: "rupture", ligne: r },
      { id: uid(), t: "trop_cher", ligne: t, prix: 7.9 },
      { id: uid(), t: "remplace", ligne: m, par: "Autre marque" },
    ]);
    expect(res).toMatchObject({ appliquees: 6, doublons: 0, ignorees: 0 });
    expect(await get(a)).toMatchObject({ statut: "achete", qa: 4 });
    expect(await get(p)).toMatchObject({ statut: "partiel", qa: 1.5, motif: "partiel" });
    expect(await get(i)).toMatchObject({ statut: "introuvable", qa: 0 });
    expect(await get(r)).toMatchObject({ statut: "rupture" });
    expect(await get(t)).toMatchObject({ statut: "trop_cher", prix: 7.9 });
    expect(await get(m)).toMatchObject({ statut: "achete", remplace_par: "Autre marque" });
  });
  it("un partiel au moins égal à la quantité compte comme acheté ; annuler remet à acheter", async () => {
    const a = await mk("Q", 2);
    await send(ids.max, [{ id: uid(), t: "partiel", ligne: a, qte: 2 }]);
    expect((await get(a)).statut).toBe("achete");
    await send(ids.max, [{ id: uid(), t: "annule", ligne: a }]);
    expect(await get(a)).toMatchObject({ statut: "a_acheter", qa: null });
  });
  it("rejoué deux fois (réseau coupé en plein envoi) : même résultat, rien n'est refait", async () => {
    const a = await mk("Rejeu");
    const acts = [{ id: uid(), t: "achete", ligne: a }];
    expect(await send(ids.max, acts)).toMatchObject({ appliquees: 1, doublons: 0 });
    // entre-temps quelqu'un annule ; le renvoi de l'ancienne action ne doit PAS la réappliquer
    await send(ids.zed, [{ id: uid(), t: "annule", ligne: a }]);
    const again = await send(ids.max, acts);
    expect(again).toMatchObject({ appliquees: 0, doublons: 1, ids: [acts[0]!.id] });
    expect((await get(a)).statut).toBe("a_acheter");
  });
  it("l'ordre est respecté : le dernier geste gagne", async () => {
    const a = await mk("Ordre");
    await send(ids.max, [{ id: uid(), t: "achete", ligne: a }, { id: uid(), t: "annule", ligne: a }, { id: uid(), t: "rupture", ligne: a }]);
    expect((await get(a)).statut).toBe("rupture");
  });
  it("un oubli ajouté hors ligne n'est créé qu'une fois, même rejoué", async () => {
    const id = uid();
    const act = { id: uid(), t: "ajout", ligne: id, magasin: ids.salam, nom: "Cumin", qte: 1, unite: "sachet", rayon: "Épicerie" };
    await send(ids.max, [act]);
    await send(ids.max, [act]);
    const rows = (await q("select source from public.courses_lignes where id = $1", [id])).rows;
    expect(rows).toEqual([{ source: "oubli" }]);
  });
  it("une action sur un produit absent, supprimé ou d'un autre resto est ignorée sans casser le lot", async () => {
    const ok = await mk("Valide");
    const gone = await mk("Supprimé");
    await call(ids.zed, "select public.courses_ligne_supprimer($1)", [gone]);
    const autre = await add(ids.sam, ids.samMag, "Chez Sam");
    const bad = [
      { id: uid(), t: "achete", ligne: uid() },
      { id: uid(), t: "achete", ligne: gone },
      { id: uid(), t: "achete", ligne: autre },
      { id: uid(), t: "partiel", ligne: ok, qte: -1 },
      { id: uid(), t: "inconnue", ligne: ok },
      { id: "pas-un-uuid", t: "achete", ligne: ok },
      { id: uid(), t: "ajout", ligne: uid(), magasin: ids.samMag, nom: "Intrus", qte: 1, unite: "pièce", rayon: "Autre" },
    ];
    const res = await send(ids.max, [...bad, { id: uid(), t: "achete", ligne: ok }]);
    expect(res).toMatchObject({ appliquees: 1, ignorees: 7 });
    expect((await get(ok)).statut).toBe("achete");
    expect((await get(autre)).statut).toBe("a_acheter");
    expect((await q("select 1 from public.courses_lignes where nom = 'Intrus'")).rows).toHaveLength(0);
    expect(res.ids).toHaveLength(7); // tout sauf l'identifiant illisible : le téléphone peut les retirer de sa file
  });
  it("refuse un employé sans accès, un autre resto, un lot trop gros ou invalide", async () => {
    expect((await fails(() => send(ids.eva, [{ id: uid(), t: "achete", ligne: uid() }])))?.code).toBe("42501");
    expect((await fails(() => send(ids.zed, Array.from({ length: 201 }, () => ({ id: uid(), t: "annule", ligne: uid() })))))?.code).toBe("22023");
    expect((await fails(() => call(ids.zed, "select public.courses_appliquer('{}'::jsonb)")))?.code).toBe("22023");
    const a = await mk("Étanche");
    await send(ids.sam, [{ id: uid(), t: "rupture", ligne: a }]);
    expect((await get(a)).statut).toBe("a_acheter");
  });
  it("une ligne clôturée n'est plus modifiable par le mode magasin", async () => {
    const a = await mk("Clos");
    await q("update public.courses_lignes set cloture_le = now() where id = $1", [a]);
    expect(await send(ids.max, [{ id: uid(), t: "rupture", ligne: a }])).toMatchObject({ appliquees: 0, ignorees: 1 });
  });
  it("tout est au journal ; la table des actions est fermée aux rôles de l'app", async () => {
    const acts = (await call(ids.zed, "select distinct action from public.courses_journal where action like 'action\\_%'")).rows.map((r) => r.action);
    expect(acts).toEqual(expect.arrayContaining(["action_achete", "action_partiel", "action_rupture", "action_ajout"]));
    expect((await fails(() => call(ids.zed, "select * from public.courses_actions")))).not.toBeNull();
    expect((await fails(() => call(ids.zed, "insert into public.courses_actions (id, restaurant_id) values (gen_random_uuid(), $1)", [ids.b])))).not.toBeNull();
  });
});
