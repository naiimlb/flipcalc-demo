// Arrivée des employés : codes d'invitation PAR RESTO, rôles et accès gérés depuis l'app (vrai schéma SQL).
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
const ids = { hb: "", b: "", sam: "", lea: "", zed: "" };
const q = (sql: string, p?: unknown[]) => db.query<Record<string, unknown>>(sql, p);
const one = async (sql: string, p?: unknown[]) => (await q(sql, p)).rows[0]!;
async function as<T>(uid: string | null, fn: () => Promise<T>): Promise<T> {
  await db.exec(`select set_config('request.jwt.claim.sub', '${uid ?? ""}', false); set role ${uid ? "authenticated" : "anon"};`);
  try { return await fn(); } finally { await db.exec("reset role; select set_config('request.jwt.claim.sub', '', false);"); }
}
const fails = (fn: () => Promise<unknown>) => fn().then(() => null, (e: { message: string }) => e);
const signup = async (email: string, prenom: string, code?: string) =>
  (await q("insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id", [email, JSON.stringify(code ? { prenom, code } : { prenom })])).rows[0]!.id as string;
const profile = (uid: string) => one("select p.role, r.slug from public.profiles p left join public.restaurants r on r.id = p.restaurant_id where p.id = $1", [uid]);
const invite = async (who: string, role = "caissier", days = 7, uses = 1) => (await as(who, () => q("select public.invitation_create($1, $2, $3) as i", [role, days, uses]))).rows[0]!.i as { id: string; code: string };

beforeAll(async () => {
  db = new PGlite();
  await db.exec(STUB);
  await db.exec(readFileSync(join(__dirname, "../supabase/schema.sql"), "utf8"));
  ids.hb = (await one("select id from public.restaurants where slug = 'hb'")).id as string;
  ids.b = (await one("insert into public.restaurants (slug, nom, sigle) values ('le-b', 'Le B', 'B') returning id")).id as string;
  ids.sam = await signup("sam@hb.fr", "Sam");
  await q("update public.profiles set role = 'responsable' where id = $1", [ids.sam]);
  ids.lea = await signup("lea@hb.fr", "Léa");
  // le responsable du B : arrivé dans #hb (inscription libre), on le passe dans le B
  ids.zed = await signup("zed@b.fr", "Zed");
  await q("insert into public.membres (restaurant_id, user_id, role) values ($1, $2, 'responsable')", [ids.b, ids.zed]);
  await q("delete from public.membres where restaurant_id = $1 and user_id = $2", [ids.hb, ids.zed]);
});

describe("codes d'invitation", () => {
  it("le responsable crée un code de 8 caractères sans ambiguïté ; un caissier ne peut pas", async () => {
    const i = await invite(ids.sam);
    expect(i.code).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
    expect(await fails(() => invite(ids.lea))).not.toBeNull();
    expect(await fails(() => as(null, () => q("select public.invitation_create('caissier', 7, 1)")))).not.toBeNull();
  });
  it("valeurs refusées : rôle, durée, utilisations", async () => {
    expect(await fails(() => invite(ids.sam, "admin"))).not.toBeNull();
    expect(await fails(() => invite(ids.sam, "caissier", 0))).not.toBeNull();
    expect(await fails(() => invite(ids.sam, "caissier", 31))).not.toBeNull();
    expect(await fails(() => invite(ids.sam, "caissier", 7, 51))).not.toBeNull();
  });
  it("vérifier un code sans compte : seulement le nom du resto et le rôle", async () => {
    const i = await invite(ids.zed, "caissier");
    const check = (await as(null, () => q("select public.invitation_check($1) as c", [`${i.code.slice(0, 4).toLowerCase()}-${i.code.slice(4)}`]))).rows[0]!.c;
    expect(check).toEqual({ ok: true, resto: "Le B", sigle: "B", role: "caissier" });
    expect((await as(null, () => q("select public.invitation_check('AAAAAAAA') as c"))).rows[0]!.c).toEqual({ ok: false });
  });
  it("la table des codes est illisible directement (même pour un responsable)", async () => {
    expect(await fails(() => as(ids.sam, () => q("select * from public.invitations")))).not.toBeNull();
    expect(await fails(() => as(null, () => q("select * from public.invitations")))).not.toBeNull();
  });
});

describe("arrivée d'un nouveau compte", () => {
  it("avec un code du B : il rejoint le B, avec le rôle du code", async () => {
    const i = await invite(ids.zed, "caissier");
    const max = await signup("max@b.fr", "Max", i.code);
    expect(await profile(max)).toEqual({ role: "caissier", slug: "le-b" });
    expect((await as(max, () => q("select count(*)::int as n from public.tasks where restaurant_id = $1", [ids.hb]))).rows[0]!.n).toBe(0);
  });
  it("un code « responsable » donne le rôle responsable", async () => {
    const i = await invite(ids.zed, "responsable");
    const ana = await signup("ana@b.fr", "Ana", i.code);
    expect(await profile(ana)).toEqual({ role: "responsable", slug: "le-b" });
  });
  it("un code à usage unique ne sert qu'une fois", async () => {
    const i = await invite(ids.zed, "caissier", 7, 1);
    await signup("u1@b.fr", "Un", i.code);
    const u2 = await signup("u2@b.fr", "Deux", i.code);
    expect((await profile(u2)).slug).toBe("hb"); // code épuisé : inscription libre de #hb
  });
  it("code expiré ou révoqué : pas de B", async () => {
    const i = await invite(ids.zed);
    await q("update public.invitations set expires_at = now() - interval '1 minute' where id = $1", [i.id]);
    expect((await profile(await signup("old@b.fr", "Vieux", i.code))).slug).toBe("hb");
    const j = await invite(ids.zed);
    await as(ids.zed, () => q("select public.invitation_revoke($1)", [j.id]));
    expect((await profile(await signup("rev@b.fr", "Révoqué", j.code))).slug).toBe("hb");
  });
  it("sans code et inscription libre coupée : aucun resto (l'app demande un code)", async () => {
    await as(ids.sam, () => q("select public.resto_set_inscription_libre(false)"));
    const nobody = await signup("seul@x.fr", "Seul");
    expect((await profile(nobody)).slug).toBeNull();
    expect((await as(nobody, () => q("select count(*)::int as n from public.tasks"))).rows[0]!.n).toBe(0);
    expect((await as(nobody, () => q("select count(*)::int as n from public.restaurants"))).rows[0]!.n).toBe(0);
    // il entre un code plus tard
    const i = await invite(ids.sam);
    const r = (await as(nobody, () => q("select public.join_with_code($1) as r", [i.code]))).rows[0]!.r;
    expect(r).toMatchObject({ ok: true, resto: "Hashtag Bangers" });
    expect(await profile(nobody)).toEqual({ role: "caissier", slug: "hb" });
    await as(ids.sam, () => q("select public.resto_set_inscription_libre(true)"));
  });
  it("le responsable du B ne peut pas couper l'inscription libre de #hb", async () => {
    await as(ids.zed, () => q("select public.resto_set_inscription_libre(false)"));
    expect((await one("select inscription_libre from public.restaurants where id = $1", [ids.hb])).inscription_libre).toBe(true);
  });
});

describe("compte existant : rejoindre un 2e resto, changer de resto", () => {
  it("Léa (#hb) rejoint le B avec un code : B devient son resto actif, elle garde #hb", async () => {
    const i = await invite(ids.zed);
    await as(ids.lea, () => q("select public.join_with_code($1)", [i.code]));
    expect(await profile(ids.lea)).toEqual({ role: "caissier", slug: "le-b" });
    const mine = (await as(ids.lea, () => q("select nom, courant from public.my_restaurants() order by nom"))).rows;
    expect(mine).toEqual([{ nom: "Hashtag Bangers", courant: false }, { nom: "Le B", courant: true }]);
  });
  it("elle repasse sur #hb ; impossible de passer dans un resto dont elle n'est pas membre", async () => {
    await as(ids.lea, () => q("select public.switch_resto($1)", [ids.hb]));
    expect((await profile(ids.lea)).slug).toBe("hb");
    const c = (await one("insert into public.restaurants (slug, nom) values ('le-c', 'Le C') returning id")).id;
    expect(await fails(() => as(ids.lea, () => q("select public.switch_resto($1)", [c])))).not.toBeNull();
  });
  it("un code d'un resto dont on est déjà membre ne se consomme pas", async () => {
    const i = await invite(ids.sam);
    const r = (await as(ids.lea, () => q("select public.join_with_code($1) as r", [i.code]))).rows[0]!.r;
    expect(r).toMatchObject({ ok: true, deja_membre: true });
    expect((await one("select uses from public.invitations where id = $1", [i.id])).uses).toBe(0);
  });
});

describe("rôles et accès gérés depuis l'app", () => {
  it("le responsable voit les membres de SON resto (avec leur email), jamais ceux d'un autre", async () => {
    const hb = (await as(ids.sam, () => q("select prenom from public.members_list()"))).rows.map((r) => r.prenom);
    expect(hb).toContain("Léa");
    expect(hb).not.toContain("Zed");
    const b = (await as(ids.zed, () => q("select prenom from public.members_list()"))).rows.map((r) => r.prenom);
    expect(b).toContain("Max");
    expect(b).not.toContain("Sam");
    expect((await as(ids.lea, () => q("select * from public.members_list()"))).rows).toHaveLength(0); // un caissier : rien
  });
  it("passer Léa responsable puis caissière, la retirer puis la réintégrer", async () => {
    await as(ids.sam, () => q("select public.member_set_role($1, 'responsable')", [ids.lea]));
    expect((await profile(ids.lea)).role).toBe("responsable");
    await as(ids.sam, () => q("select public.member_set_role($1, 'caissier')", [ids.lea]));
    expect((await profile(ids.lea)).role).toBe("caissier");
    await as(ids.sam, () => q("select public.member_set_active($1, false)", [ids.lea]));
    expect((await profile(ids.lea)).slug).toBe("le-b"); // retirée de #hb : elle bascule sur son autre resto
    await as(ids.sam, () => q("select public.member_set_active($1, true)", [ids.lea]));
    expect((await one("select actif from public.membres where restaurant_id = $1 and user_id = $2", [ids.hb, ids.lea])).actif).toBe(true);
  });
  it("jamais sur son propre compte, jamais sur un membre d'un autre resto, jamais par un caissier", async () => {
    expect(await fails(() => as(ids.sam, () => q("select public.member_set_role($1, 'caissier')", [ids.sam])))).not.toBeNull();
    expect(await fails(() => as(ids.sam, () => q("select public.member_set_active($1, false)", [ids.sam])))).not.toBeNull();
    expect(await fails(() => as(ids.sam, () => q("select public.member_set_role($1, 'caissier')", [ids.zed])))).not.toBeNull();
    expect(await fails(() => as(ids.zed, () => q("select public.member_set_active($1, false)", [ids.sam])))).not.toBeNull();
    const max = (await one("select id from public.profiles where prenom = 'Max'")).id as string;
    expect(await fails(() => as(max, () => q("select public.member_set_role($1, 'responsable')", [max])))).not.toBeNull();
  });
  it("les codes : chaque responsable ne liste et ne révoque que ceux de SON resto", async () => {
    const i = await invite(ids.sam);
    expect((await as(ids.zed, () => q("select code from public.invitation_list()"))).rows.map((r) => r.code)).not.toContain(i.code);
    expect(await fails(() => as(ids.zed, () => q("select public.invitation_revoke($1)", [i.id])))).not.toBeNull();
    expect((await as(ids.sam, () => q("select code from public.invitation_list()"))).rows.map((r) => r.code)).toContain(i.code);
  });
});

describe("migration", () => {
  it("se rejoue sans erreur et ne réactive pas l'inscription libre si le responsable l'a coupée", async () => {
    await as(ids.sam, () => q("select public.resto_set_inscription_libre(false)"));
    const sql = readFileSync(join(__dirname, "../supabase/migrations/2026-12-09_invitations.sql"), "utf8");
    await db.exec(sql);
    await db.exec(sql);
    expect((await one("select inscription_libre from public.restaurants where id = $1", [ids.hb])).inscription_libre).toBe(false);
  });
});
