// Courses, écran rapide : actions modifie / supprime / source d'un ajout dans courses_appliquer (vrai schéma SQL).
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

describe("courses_appliquer : modifie, supprime, ajout avec source", () => {
  it("un ajout garde sa source (« manuelle ») ; sans source, c'est « oubli » comme avant", async () => {
    const a = uid(), b = uid();
    await send(ids.max, [
      { id: uid(), t: "ajout", ligne: a, magasin: ids.salam, nom: "Citrons", qte: 2, unite: "kg", rayon: "Fruits et légumes", source: "manuelle" },
      { id: uid(), t: "ajout", ligne: b, magasin: ids.salam, nom: "Cumin", qte: 1, unite: "sachet", rayon: "Épicerie" },
    ]);
    expect((await one("select source from public.courses_lignes where id = $1", [a])).source).toBe("manuelle");
    expect((await one("select source from public.courses_lignes where id = $1", [b])).source).toBe("oubli");
  });
  it("modifie change nom, quantité, unité, rayon et note ; rejoué deux fois = appliqué une fois", async () => {
    const l = await mk("Tomates");
    const act = { id: uid(), t: "modifie", ligne: l, nom: "Tomates cerises", qte: 3, unite: "kg", rayon: "Fruits et légumes", note: "bio" };
    const r1 = await send(ids.max, [act]);
    expect(r1).toMatchObject({ appliquees: 1, ids: [act.id] });
    expect(await one("select nom, qte::float qte, rayon, note from public.courses_lignes where id = $1", [l])).toMatchObject({ nom: "Tomates cerises", qte: 3, rayon: "Fruits et légumes", note: "bio" });
    expect(await send(ids.max, [act])).toMatchObject({ doublons: 1, appliquees: 0 });
  });
  it("modifie avec une quantité absurde ou un nom vide est ignoré sans casser le reste du lot", async () => {
    const l = await mk("Oignons"), l2 = await mk("Ail");
    const r = await send(ids.max, [
      { id: uid(), t: "modifie", ligne: l, nom: "", qte: 1, unite: "kg", rayon: "Autre" },
      { id: uid(), t: "modifie", ligne: l, nom: "Oignons", qte: -4, unite: "kg", rayon: "Autre" },
      { id: uid(), t: "achete", ligne: l2 },
    ]);
    expect(r).toMatchObject({ appliquees: 1, ignorees: 2 });
    expect((await get(l2)).statut).toBe("achete");
    expect((await one("select nom from public.courses_lignes where id = $1", [l])).nom).toBe("Oignons");
  });
  it("supprime retire le produit ; déjà supprimé ou produit d'un autre resto : ignoré", async () => {
    const l = await mk("Persil");
    const otherResto = await add(ids.sam, ids.samMag, "Secret");
    const r = await send(ids.max, [{ id: uid(), t: "supprime", ligne: l }, { id: uid(), t: "supprime", ligne: l }, { id: uid(), t: "supprime", ligne: otherResto }]);
    expect(r.appliquees).toBe(1);
    expect(r.ignorees).toBe(2);
    expect((await q("select 1 from public.courses_lignes where id = $1", [l])).rows).toHaveLength(0);
    expect((await q("select 1 from public.courses_lignes where id = $1", [otherResto])).rows).toHaveLength(1); // l'autre resto n'est pas touché
  });
  it("modifie / supprime d'un autre resto : aucun effet ; un employé sans accès est refusé", async () => {
    const l = await mk("Basilic");
    expect(await fails(() => send(ids.eva, [{ id: uid(), t: "supprime", ligne: l }]))).not.toBeNull();
    const r = await send(ids.sam, [{ id: uid(), t: "modifie", ligne: l, nom: "Piraté", qte: 1, unite: "kg", rayon: "Autre" }, { id: uid(), t: "supprime", ligne: l }]);
    expect(r.appliquees).toBe(0);
    expect((await one("select nom from public.courses_lignes where id = $1", [l])).nom).toBe("Basilic");
  });
  it("l'ordre est respecté : modifier puis supprimer, ou cocher puis annuler", async () => {
    const l = await mk("Menthe");
    await send(ids.max, [{ id: uid(), t: "achete", ligne: l }, { id: uid(), t: "annule", ligne: l }, { id: uid(), t: "modifie", ligne: l, nom: "Menthe fraîche", qte: 2, unite: "botte", rayon: "Fruits et légumes" }]);
    expect(await get(l)).toMatchObject({ statut: "a_acheter" });
    expect((await one("select nom from public.courses_lignes where id = $1", [l])).nom).toBe("Menthe fraîche");
  });
  it("deux personnes cochent le même produit : un seul achat, aucune erreur", async () => {
    const l = await mk("Poivrons");
    const [r1, r2] = await Promise.all([send(ids.max, [{ id: uid(), t: "achete", ligne: l }]), send(ids.zed, [{ id: uid(), t: "achete", ligne: l }])]);
    expect(r1.ids).toHaveLength(1);
    expect(r2.ids).toHaveLength(1);
    expect((await get(l)).statut).toBe("achete");
  });
});
