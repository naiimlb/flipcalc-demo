// Super admin (étape 11), sur le vrai schéma SQL : entrée par code (haché, vérifié par la base seule), blocages, sessions
// enregistrées, journal immuable, et personne d'autre ne peut devenir super admin.
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";

const STUB = `
  create schema extensions; create extension pgcrypto schema extensions;
  create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}'::jsonb,
    instance_id uuid, aud text, role text, encrypted_password text, email_confirmed_at timestamptz, raw_app_meta_data jsonb,
    created_at timestamptz, updated_at timestamptz, confirmation_token text, email_change text, email_change_token_new text, recovery_token text);
  create table auth.identities (id uuid primary key, user_id uuid, provider_id text, identity_data jsonb, provider text,
    last_sign_in_at timestamptz, created_at timestamptz, updated_at timestamptz);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create schema vault; create table vault.decrypted_secrets (name text, decrypted_secret text);
  insert into vault.decrypted_secrets values ('hb_cron_secret', 's'), ('super_gate_secret', 'porte');
  create role anon nologin; create role authenticated nologin;
  grant usage on schema public, auth, extensions to anon, authenticated; grant execute on function auth.uid() to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
`;
// Codes de test fabriqués à l'exécution (aucun vrai code n'est écrit dans le dépôt).
const CODE = [7, 3, 1, 9].join("");
const NEW_CODE = ["k", "4", "z", "8", "w", "2"].join("");
const SECRET = "porte";
const DEV_A = "a".repeat(32);
const DEV_B = "b".repeat(32);

let db: PGlite;
const ids = { hb: "", sam: "", lea: "", sup: "" };
const q = (sql: string, p?: unknown[]) => db.query<Record<string, unknown>>(sql, p);
const one = async (sql: string, p?: unknown[]) => (await q(sql, p)).rows[0]!;
const fails = (fn: () => Promise<unknown>) => fn().then(() => null, (e: { code?: string; message: string }) => e);
async function as<T>(uid: string | null, sid: string | null, fn: () => Promise<T>): Promise<T> {
  const claims = uid ? JSON.stringify({ sub: uid, role: "authenticated", ...(sid ? { session_id: sid } : {}) }) : "";
  await db.query("select set_config('request.jwt.claim.sub', $1, false), set_config('request.jwt.claims', $2, false)", [uid ?? "", claims]);
  await db.exec(`set role ${uid ? "authenticated" : "anon"}`);
  try {
    return await fn();
  } finally {
    await db.exec("reset role; select set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claims', '', false);");
  }
}
const call = (uid: string | null, sid: string | null, sql: string, p?: unknown[]) => as(uid, sid, () => q(sql, p));
type Entree = { ok: boolean; raison?: string; restants?: number; jusqu_a?: string; email?: string; password?: string; ticket?: string };
const entree = async (code: string | null, dev = DEV_A, secret: string | null = SECRET) =>
  (await call(null, null, "select public.super_entree($1, $2, $3) as r", [secret, code, dev])).rows[0]!.r as Entree;
const isSuper = async (uid: string, sid: string | null) => (await call(uid, sid, "select public.is_super_admin() as s")).rows[0]!.s as boolean;
const journal = async () => (await q("select action, details from public.super_journal order by id")).rows as { action: string; details: Record<string, unknown> }[];
const uuid = async () => (await one("select gen_random_uuid() as u")).u as string;
/** Entrée réussie + session enregistrée : renvoie l'identifiant de session. */
async function ouvrir(dev = DEV_A): Promise<string> {
  const r = await entree(CODE, dev);
  expect(r.ok).toBe(true);
  const sid = await uuid();
  await call(ids.sup, sid, "select public.super_session_ouvrir($1)", [r.ticket]);
  return sid;
}

beforeAll(async () => {
  db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(STUB);
  await db.exec(readFileSync(join(__dirname, "../supabase/schema.sql"), "utf8"));
  ids.hb = (await one("select id from public.restaurants where slug = 'hb'")).id as string;
  ids.sam = (await one("insert into auth.users (email, raw_user_meta_data) values ('sam@hb.fr', '{\"prenom\":\"Sam\"}') returning id")).id as string;
  ids.lea = (await one("insert into auth.users (email, raw_user_meta_data) values ('lea@hb.fr', '{\"prenom\":\"Léa\"}') returning id")).id as string;
  await q("update public.profiles set role = 'responsable' where id = $1", [ids.sam]);
  await q("insert into public.tasks (user_id, title, category, at_time, days, team) values ($1, 'Tâche hb', 'Caisse', '20:00', '{0}', 'both')", [ids.sam]);
  ids.sup = (await one("select public.super_compte_initialiser() as id")).id as string;
  await q("select public.super_code_initialiser($1)", [CODE]);
});
beforeEach(async () => {
  await q("delete from public.super_essais");
});

describe("compte technique et code initial", () => {
  it("le compte super admin n'est membre d'aucun resto et n'a pas de vraie adresse", async () => {
    expect((await one("select count(*)::int as n from public.membres where user_id = $1", [ids.sup])).n).toBe(0);
    expect(await one("select restaurant_id from public.profiles where id = $1", [ids.sup])).toEqual({ restaurant_id: null });
    expect((await one("select email from auth.users where id = $1", [ids.sup])).email).toMatch(/^super-[0-9a-f]{12}@admin\.invalid$/);
    expect((await one("select count(*)::int as n from auth.identities where user_id = $1 and provider = 'email'", [ids.sup])).n).toBe(1);
    expect((await one("select public.super_compte_initialiser() as id")).id).toBe(ids.sup); // une seule fois
  });
  it("le code est haché, et ne peut être posé qu'une fois", async () => {
    const c = await one("select code_hash, code_longueur from public.super_config");
    expect(c.code_hash).toMatch(/^\$2[aby]\$/);
    expect(c.code_hash).not.toContain(CODE);
    expect((await fails(() => q("select public.super_code_initialiser('9999')")))?.code).toBe("42501");
  });
  it("les fonctions de mise en service sont fermées à l'app", async () => {
    for (const uid of [null, ids.sam]) {
      expect((await fails(() => call(uid, null, "select public.super_compte_initialiser()")))?.code).toBe("42501");
      expect((await fails(() => call(uid, null, "select public.super_code_initialiser('12345678')")))?.code).toBe("42501");
    }
  });
});

describe("entrée par code", () => {
  it("sans le secret du serveur, ou avec une empreinte invalide : refusé", async () => {
    expect((await fails(() => entree(CODE, DEV_A, null)))?.code).toBe("42501");
    expect((await fails(() => entree(CODE, DEV_A, "faux")))?.code).toBe("42501");
    expect((await fails(() => entree(CODE, "1.2.3.4")))?.code).toBe("22023");
  });
  it("mauvais code : refus, essais restants, trace au journal", async () => {
    expect(await entree("0000")).toEqual({ ok: false, raison: "code", restants: 4 });
    expect(await entree(null)).toEqual({ ok: false, raison: "code", restants: 3 });
    const j = (await journal()).filter((l) => l.action === "entree_ratee").slice(-2);
    expect(j.map((l) => l.details)).toEqual([{ appareil: DEV_A.slice(0, 12), essai: 1 }, { appareil: DEV_A.slice(0, 12), essai: 2 }]);
  });
  it("5 essais ratés : cet appareil est bloqué, même avec le bon code ; un autre appareil ne l'est pas", async () => {
    for (let i = 0; i < 4; i++) expect((await entree("0000")).raison).toBe("code");
    const fifth = await entree("0000");
    expect(fifth).toMatchObject({ ok: false, raison: "bloque" });
    expect(new Date(fifth.jusqu_a!).getTime()).toBeGreaterThan(Date.now() + 14 * 60_000);
    expect(await entree(CODE)).toMatchObject({ ok: false, raison: "bloque" });
    expect((await journal()).some((l) => l.action === "entree_bloquee")).toBe(true);
    expect((await entree(CODE, DEV_B)).ok).toBe(true);
  });
  it("le blocage se lève après la durée prévue", async () => {
    for (let i = 0; i < 5; i++) await entree("0000");
    expect((await entree(CODE)).raison).toBe("bloque");
    await q("update public.super_essais set at = at - interval '16 minutes'");
    expect((await entree(CODE)).ok).toBe(true);
  });
  it("trop d'essais ratés au total (appareils différents) : porte fermée pour tous", async () => {
    for (let i = 0; i < 10; i++) await entree("0000", i.toString(16).repeat(16));
    expect(await entree(CODE, DEV_B)).toMatchObject({ ok: false, raison: "bloque" });
    expect((await journal()).some((l) => l.action === "entree_fermee_pour_tous")).toBe(true);
    await q("update public.super_essais set at = at - interval '61 minutes'");
    expect((await entree(CODE, DEV_B)).ok).toBe(true);
  });
  it("bon code : mot de passe à usage unique (jamais gardé en clair), ticket, trace au journal", async () => {
    const r = await entree(CODE);
    expect(r).toMatchObject({ ok: true });
    expect(r.password).toMatch(/^[0-9a-f]{64}$/);
    expect(r.ticket).toMatch(/^[0-9a-f]{64}$/);
    const u = await one("select email, encrypted_password = extensions.crypt($2, encrypted_password) as bon from auth.users where id = $1", [ids.sup, r.password]);
    expect(u).toEqual({ email: r.email, bon: true });
    const dump = JSON.stringify((await q("select * from public.super_tickets")).rows) + JSON.stringify(await journal()) + JSON.stringify((await q("select * from public.super_config")).rows);
    expect(dump).not.toContain(r.password!);
    expect(dump).not.toContain(r.ticket!);
    expect(dump).not.toContain(CODE);
    expect((await journal()).at(-1)!.action).toBe("entree_reussie");
    // l'essai suivant change le mot de passe : l'ancien ne vaut plus rien
    const r2 = await entree(CODE);
    expect((await one("select encrypted_password = extensions.crypt($2, encrypted_password) as bon from auth.users where id = $1", [ids.sup, r.password])).bon).toBe(false);
    expect(r2.password).not.toBe(r.password);
  });
});

describe("session enregistrée : le seul vrai pouvoir", () => {
  it("connecté mais session non enregistrée : aucun pouvoir", async () => {
    expect(await isSuper(ids.sup, await uuid())).toBe(false);
    expect(await isSuper(ids.sup, null)).toBe(false);
  });
  it("« compte super admin » se voit même sans session valide ; un employé ou un visiteur : non", async () => {
    const acc = async (uid: string | null, sid: string | null) => (await call(uid, sid, "select public.is_super_account() as a")).rows[0]!.a;
    expect(await acc(ids.sup, null)).toBe(true);
    expect(await acc(ids.sup, await uuid())).toBe(true);
    expect(await acc(ids.sam, null)).toBe(false);
    expect((await fails(() => acc(null, null)))?.code).toBe("42501"); // un visiteur sans compte n'a même pas le droit de poser la question
  });
  it("le ticket est à usage unique, lié au compte, et expire", async () => {
    const r = await entree(CODE);
    const sid = await uuid();
    expect((await fails(() => call(ids.sup, sid, "select public.super_session_ouvrir('faux')")))?.code).toBe("42501");
    expect((await fails(() => call(ids.sam, sid, "select public.super_session_ouvrir($1)", [r.ticket])))?.code).toBe("42501");
    await call(ids.sup, sid, "select public.super_session_ouvrir($1)", [r.ticket]);
    expect(await isSuper(ids.sup, sid)).toBe(true);
    const autre = await uuid();
    expect((await fails(() => call(ids.sup, autre, "select public.super_session_ouvrir($1)", [r.ticket])))?.code).toBe("42501");
    const late = await entree(CODE);
    await q("update public.super_tickets set expire_le = now() - interval '1 second'");
    const tard = await uuid();
    expect((await fails(() => call(ids.sup, tard, "select public.super_session_ouvrir($1)", [late.ticket])))?.code).toBe("42501");
  });
  it("une seule session à la fois ; expiration et sortie retirent tout pouvoir", async () => {
    const s1 = await ouvrir();
    const s2 = await ouvrir();
    expect(await isSuper(ids.sup, s1)).toBe(false); // l'ancienne session est fermée
    expect(await isSuper(ids.sup, s2)).toBe(true);
    await q("update public.super_sessions set expire_le = now() - interval '1 second' where session_id = $1", [s2]);
    expect(await isSuper(ids.sup, s2)).toBe(false);
    const s3 = await ouvrir();
    await call(ids.sup, s3, "select public.super_sortie()");
    expect(await isSuper(ids.sup, s3)).toBe(false);
    expect((await journal()).map((l) => l.action)).toEqual(expect.arrayContaining(["session_ouverte", "session_fermee"]));
  });
  it("la session dure 8 h par défaut", async () => {
    const sid = await ouvrir();
    const h = (await one("select extract(epoch from expire_le - ouverte_le) / 3600 as h from public.super_sessions where session_id = $1", [sid])).h;
    expect(Number(h)).toBeCloseTo(8, 1);
  });
  it("avec une session : gère la plateforme, sans voir les données des restos", async () => {
    const sid = await ouvrir();
    const list = (await call(ids.sup, sid, "select public.admin_restos_list() as l")).rows[0]!.l as { slug: string }[];
    expect(list.map((r) => r.slug)).toContain("hb");
    expect((await call(ids.sup, sid, "select count(*)::int as n from public.tasks")).rows[0]!.n).toBe(0);
    expect((await call(ids.sup, sid, "select count(*)::int as n from public.profiles where id <> $1", [ids.sup])).rows[0]!.n).toBe(0);
    expect((await call(ids.sup, sid, "select public.can_manage_resto($1) as c", [ids.hb])).rows[0]!.c).toBe(true);
    // sans session : rien
    expect((await fails(() => call(ids.sup, null, "select public.admin_restos_list()")))?.code).toBe("42501");
  });
  it("le tableau de bord voit les essais ratés depuis la dernière visite et l'alerte « code court »", async () => {
    await ouvrir();
    await entree("0000", DEV_B);
    await entree("1111", DEV_B);
    const sid = await ouvrir();
    expect((await call(ids.sup, sid, "select public.super_moi() as m")).rows[0]!.m).toMatchObject({ essais_rates: 2, code_court: true, session_heures: 8 });
    expect((await fails(() => call(ids.sam, null, "select public.super_moi()")))?.code).toBe("42501");
  });
});

describe("changer le code", () => {
  it("exige l'ancien code, un nouveau valide, et ne laisse aucun code au journal", async () => {
    const sid = await ouvrir();
    expect((await fails(() => call(ids.sup, sid, "select public.super_code_changer('0000', $1)", [NEW_CODE])))?.code).toBe("22023");
    expect((await fails(() => call(ids.sup, sid, "select public.super_code_changer($1, '12')", [CODE])))?.code).toBe("22023");
    expect((await fails(() => call(ids.sup, sid, "select public.super_code_changer($1, $1)", [CODE])))?.code).toBe("22023");
    expect((await fails(() => call(ids.sam, null, "select public.super_code_changer($1, $2)", [CODE, NEW_CODE])))?.code).toBe("42501");
    await call(ids.sup, sid, "select public.super_code_changer($1, $2)", [CODE, NEW_CODE]);
    expect((await entree(CODE, DEV_B)).raison).toBe("code");
    expect((await entree(NEW_CODE, DEV_B)).ok).toBe(true);
    const sid2 = await ouvrir_avec(NEW_CODE);
    expect((await call(ids.sup, sid2, "select public.super_moi() as m")).rows[0]!.m).toMatchObject({ code_court: false });
    expect(JSON.stringify(await journal())).not.toContain(NEW_CODE);
    await call(ids.sup, sid2, "select public.super_code_changer($1, $2)", [NEW_CODE, CODE]); // on remet le code des autres tests
  });
});
async function ouvrir_avec(code: string): Promise<string> {
  const r = await entree(code, DEV_B);
  const sid = await uuid();
  await call(ids.sup, sid, "select public.super_session_ouvrir($1)", [r.ticket]);
  return sid;
}

describe("personne d'autre ne devient super admin", () => {
  it("l'inscription, même avec des métadonnées « super admin », ne donne rien", async () => {
    const u = (await one(`insert into auth.users (email, raw_user_meta_data) values ('malin@x.fr', '{"prenom":"Malin","role":"super_admin","super_admin":true,"is_super_admin":true}') returning id`)).id as string;
    expect((await one("select count(*)::int as n from public.super_admins where user_id = $1", [u])).n).toBe(0);
    expect(await isSuper(u, await uuid())).toBe(false);
    expect((await one("select role from public.profiles where id = $1", [u])).role).toBe("caissier");
  });
  it("aucun compte de l'app ne peut écrire ni lire les tables du super admin", async () => {
    for (const uid of [null, ids.sam, ids.lea]) {
      for (const sql of [
        "insert into public.super_admins (user_id) values (auth.uid())",
        `insert into public.super_sessions (session_id, user_id, expire_le) values (gen_random_uuid(), auth.uid(), now() + interval '1 hour')`,
        "update public.super_config set essais_max = 20",
        "select * from public.super_journal",
        "select * from public.super_essais",
        "insert into public.super_journal (action) values ('faux')",
      ]) expect((await fails(() => call(uid, null, sql)))?.code).toBe("42501");
    }
  });
  it("un membre de resto ne devient pas super admin ; le super admin ne rejoint aucun resto", async () => {
    expect((await fails(() => q("insert into public.super_admins (user_id) values ($1)", [ids.sam])))?.code).toBe("42501");
    expect((await fails(() => q("insert into public.membres (restaurant_id, user_id, role) values ($1, $2, 'responsable')", [ids.hb, ids.sup])))?.code).toBe("42501");
  });
  it("le responsable de #hb n'a plus de droits plateforme une fois retiré de l'ancienne liste", async () => {
    await q("insert into public.admins_plateforme (user_id) values ($1) on conflict do nothing", [ids.sam]);
    expect((await call(ids.sam, null, "select public.is_platform_admin() as a")).rows[0]!.a).toBe(true); // transition : jusqu'à la mise en service
    await q("delete from public.admins_plateforme");
    expect((await call(ids.sam, null, "select public.is_platform_admin() as a")).rows[0]!.a).toBe(false);
    expect((await fails(() => call(ids.sam, null, "select public.admin_restos_list()")))?.code).toBe("42501");
    expect((await fails(() => call(ids.sam, null, "select public.admin_resto_create('X', 'xx-sa', 'X', null)")))?.code).toBe("42501");
    expect((await call(ids.sam, null, "select public.can_manage_resto($1) as c", [ids.hb])).rows[0]!.c).toBe(true); // reste responsable de #hb
  });
});

describe("journal en ajout seul", () => {
  it("personne ne le modifie ni ne l'efface, même la base", async () => {
    expect((await fails(() => q("update public.super_journal set action = 'x'")))?.code).toBe("42501");
    expect((await fails(() => q("delete from public.super_journal")))?.code).toBe("42501");
    expect((await fails(() => q("truncate public.super_journal")))?.code).toBe("42501");
  });
  it("le super admin le lit, du plus récent au plus ancien", async () => {
    const sid = await ouvrir();
    const l = (await call(ids.sup, sid, "select public.super_journal_lire(5) as l")).rows[0]!.l as { id: number; action: string }[];
    expect(l).toHaveLength(5);
    expect(l[0]!.action).toBe("session_ouverte");
    expect(l[0]!.id).toBeGreaterThan(l[1]!.id);
    expect((await fails(() => call(ids.sam, null, "select public.super_journal_lire(5)")))?.code).toBe("42501");
  });
});
