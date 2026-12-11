// Super admin : comptes, rôles et statistiques, sur le vrai schéma SQL : liste des comptes, changer un rôle, retirer / réintégrer d'un resto,
// suspendre / réactiver un compte, chiffres de la plateforme ; réservé au super admin ; tout est au journal ; le compte technique est intouchable.
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

const STUB = `
  create schema extensions; create extension pgcrypto schema extensions;
  create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}'::jsonb,
    instance_id uuid, aud text, role text, encrypted_password text, email_confirmed_at timestamptz, raw_app_meta_data jsonb,
    created_at timestamptz, updated_at timestamptz, last_sign_in_at timestamptz, banned_until timestamptz, confirmation_token text, email_change text, email_change_token_new text, recovery_token text);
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
const SECRET = "porte";
const DEV_A = "a".repeat(32);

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



let sid = "";
const R = { b: "" };
const U = { zed: "", max: "" };
const sup = (sql: string, p?: unknown[]) => call(ids.sup, sid, sql, p);
const comptes = async () => (await sup("select public.super_comptes_list() as l")).rows[0]!.l as { id: string; prenom: string; email: string; suspendu: boolean; derniere_connexion: string | null; restos: { id: string; nom: string; role: string; actif: boolean }[] }[];
const compte = async (id: string) => (await comptes()).find((c) => c.id === id)!;
const actions = async () => (await journal()).map((l) => l.action);

beforeAll(async () => {
  db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(STUB);
  await db.exec(readFileSync(join(__dirname, "../supabase/schema.sql"), "utf8"));
  ids.hb = (await one("select id from public.restaurants where slug = 'hb'")).id as string;
  ids.sam = (await one("insert into auth.users (email, raw_user_meta_data) values ('sam@hb.fr', '{\"prenom\":\"Sam\"}') returning id")).id as string;
  ids.lea = (await one("insert into auth.users (email, raw_user_meta_data) values ('lea@hb.fr', '{\"prenom\":\"Léa\"}') returning id")).id as string;
  await q("update public.profiles set role = 'responsable' where id = $1", [ids.sam]);
  ids.sup = (await one("select public.super_compte_initialiser() as id")).id as string;
  await q("select public.super_code_initialiser($1)", [CODE]);
  sid = await ouvrir();
  const c = (await sup("select public.super_resto_creer('Le B', 'le-b', 'B', '#2255ff') as r")).rows[0]!.r as { id: string; code: string };
  R.b = c.id;
  U.zed = (await one("insert into auth.users (email, raw_user_meta_data) values ('zed@b.fr', $1) returning id", [JSON.stringify({ prenom: "Zed", code: c.code })])).id as string;
  const inv = (await call(U.zed, null, "select public.invitation_create('caissier', 7, 5) as r")).rows[0]!.r as { code: string };
  U.max = (await one("insert into auth.users (email, raw_user_meta_data) values ('max@b.fr', $1) returning id", [JSON.stringify({ prenom: "Max", code: inv.code })])).id as string;
  await call(U.max, null, "select public.push_register('https://push.example/max', 'k', 'a')");
});

describe("réservé au super admin", () => {
  const appels = (u: string) => [
    "select public.super_comptes_list()",
    `select public.super_compte_role('${u}', public.default_resto(), 'caissier')`,
    `select public.super_compte_membre('${u}', public.default_resto(), false)`,
    `select public.super_compte_suspendre('${u}', true)`,
    `select public.super_compte_trace('${u}', 'compte_lien_envoye')`,
    "select public.super_stats()",
    "select public.super_restos_stats()",
  ];
  it("visiteur, employé, responsable, ancien administrateur : refusé partout", async () => {
    await q("insert into public.admins_plateforme (user_id) values ($1)", [ids.sam]);
    for (const s of appels(ids.lea)) {
      for (const u of [null, U.max, U.zed, ids.sam]) expect((await fails(() => call(u, null, s)))?.code).toBe("42501");
    }
    await q("delete from public.admins_plateforme");
  });
  it("le compte super admin sans session valable n'a aucun pouvoir", async () => {
    const autre = await uuid();
    for (const s of appels(ids.lea)) {
      expect((await fails(() => call(ids.sup, null, s)))?.code).toBe("42501");
      expect((await fails(() => call(ids.sup, autre, s)))?.code).toBe("42501");
    }
  });
  it("rien n'a bougé après ces refus", async () => {
    expect(await actions()).not.toContain("compte_role");
    expect((await one("select count(*)::int as n from auth.users where banned_until is not null")).n).toBe(0);
  });
});

describe("liste des comptes", () => {
  it("tous les comptes avec leurs restos et rôles, sans le compte technique ni aucun secret", async () => {
    const l = await comptes();
    expect(l.map((c) => c.prenom).sort()).toEqual(["Léa", "Max", "Sam", "Zed"]);
    expect(l.find((c) => c.id === ids.sup)).toBeUndefined();
    const zed = l.find((c) => c.id === U.zed)!;
    expect(zed.restos).toEqual([expect.objectContaining({ nom: "Le B", role: "responsable", actif: true })]);
    expect((await compte(U.max)).restos[0]).toMatchObject({ nom: "Le B", role: "caissier" });
    expect(Object.keys(zed).sort()).toEqual(["created_at", "derniere_connexion", "email", "id", "prenom", "restos", "suspendu"]);
    expect(JSON.stringify(l)).not.toMatch(/password|token|secret/i);
  });
});

describe("rôle et appartenance", () => {
  it("changer le rôle dans un resto, au journal, sans doublon « ecriture »", async () => {
    await sup("select public.super_compte_role($1, $2, 'responsable')", [U.max, R.b]);
    expect((await compte(U.max)).restos[0]!.role).toBe("responsable");
    await sup("select public.super_compte_role($1, $2, 'caissier')", [U.max, R.b]);
    expect((await compte(U.max)).restos[0]!.role).toBe("caissier");
    expect((await journal()).filter((l) => l.action === "compte_role")[0]!.details).toEqual({ prenom: "Max", resto: "Le B", role: "responsable" });
    expect((await journal()).filter((l) => l.action === "ecriture")).toHaveLength(0);
  });
  it("refus : rôle invalide, pas membre, resto inconnu", async () => {
    expect((await fails(() => sup("select public.super_compte_role($1, $2, 'chef')", [U.max, R.b])))?.message).toMatch(/rôle invalide/);
    expect((await fails(() => sup("select public.super_compte_role($1, $2, 'caissier')", [U.max, ids.hb])))?.message).toMatch(/pas membre/);
    const inconnu = await uuid();
    expect((await fails(() => sup("select public.super_compte_role($1, $2, 'caissier')", [U.max, inconnu])))?.message).toMatch(/resto introuvable/);
    expect((await fails(() => sup("select public.super_compte_role($1, $2, 'caissier')", [inconnu, R.b])))?.message).toMatch(/introuvable/);
  });
  it("retirer quelqu'un : plus d'accès à ce resto, mais rien n'est effacé ; le réintégrer rend tout", async () => {
    expect((await one("select public.resto_of($1) as r", [U.max])).r).toBe(R.b);
    await sup("select public.super_compte_membre($1, $2, false)", [U.max, R.b]);
    expect((await compte(U.max)).restos[0]!.actif).toBe(false);
    expect((await one("select public.resto_of($1) as r", [U.max])).r).toBeNull();
    expect((await one("select restaurant_id as r from public.profiles where id = $1", [U.max])).r).toBeNull();
    await sup("select public.super_compte_membre($1, $2, true)", [U.max, R.b]);
    expect((await one("select public.resto_of($1) as r", [U.max])).r).toBe(R.b);
    expect(await actions()).toEqual(expect.arrayContaining(["compte_retire", "compte_reintegre"]));
  });
  it("retiré d'un resto, il retombe sur son autre resto actif", async () => {
    await q("insert into public.membres (restaurant_id, user_id, role) values ($1, $2, 'caissier')", [ids.hb, U.max]);
    await sup("select public.super_compte_membre($1, $2, false)", [U.max, R.b]);
    expect((await one("select restaurant_id as r from public.profiles where id = $1", [U.max])).r).toBe(ids.hb);
    await sup("select public.super_compte_membre($1, $2, true)", [U.max, R.b]);
    await q("delete from public.membres where restaurant_id = $1 and user_id = $2", [ids.hb, U.max]);
    await q("update public.profiles set restaurant_id = $1 where id = $2", [R.b, U.max]);
  });
});

describe("suspension d'un compte", () => {
  it("suspendu : connexion bloquée, appareils déconnectés des rappels ; réactivé : tout revient", async () => {
    expect((await one("select count(*)::int as n from public.push_subscriptions where user_id = $1", [U.max])).n).toBe(1);
    await sup("select public.super_compte_suspendre($1, true)", [U.max]);
    expect((await compte(U.max)).suspendu).toBe(true);
    expect((await one("select banned_until > now() as b from auth.users where id = $1", [U.max])).b).toBe(true);
    expect((await one("select count(*)::int as n from public.push_subscriptions where user_id = $1", [U.max])).n).toBe(0);
    await sup("select public.super_compte_suspendre($1, false)", [U.max]);
    expect((await compte(U.max)).suspendu).toBe(false);
    expect((await one("select banned_until as b from auth.users where id = $1", [U.max])).b).toBeNull();
    expect(await actions()).toEqual(expect.arrayContaining(["compte_suspendu", "compte_reactive"]));
  });
});

describe("le compte technique du super admin est intouchable", () => {
  it("aucune action possible sur lui", async () => {
    for (const s of [
      "select public.super_compte_role($1, public.default_resto(), 'caissier')",
      "select public.super_compte_membre($1, public.default_resto(), false)",
      "select public.super_compte_suspendre($1, true)",
      "select public.super_compte_trace($1, 'compte_lien_envoye')",
    ]) expect((await fails(() => sup(s, [ids.sup])))?.code).toBe("42501");
  });
});

describe("trace et chiffres", () => {
  it("l'envoi d'un lien de réinitialisation se note ; toute autre action est refusée", async () => {
    await sup("select public.super_compte_trace($1, 'compte_lien_envoye')", [U.max]);
    expect(await actions()).toContain("compte_lien_envoye");
    expect((await fails(() => sup("select public.super_compte_trace($1, 'entree_reussie')", [U.max])))?.message).toMatch(/action inconnue/);
  });
  it("chiffres de la plateforme : des nombres seulement", async () => {
    await q("update auth.users set last_sign_in_at = now() where id = any ($1)", [[U.zed, ids.lea]]);
    await q("update public.profiles set restaurant_id = null where id = $1", [ids.lea]);
    await q("delete from public.membres where user_id = $1", [ids.lea]);
    const s = (await sup("select public.super_stats() as s")).rows[0]!.s as Record<string, number>;
    expect(Object.keys(s).sort()).toEqual(["actifs_7j", "coches_30j", "coches_7j", "comptes", "sans_resto", "suspendus"]);
    expect(s).toMatchObject({ comptes: 4, sans_resto: 1, suspendus: 0, actifs_7j: 2, coches_7j: 0 });
    await sup("select public.super_compte_suspendre($1, true)", [U.max]);
    expect(((await sup("select public.super_stats() as s")).rows[0]!.s as Record<string, number>).suspendus).toBe(1);
    await sup("select public.super_compte_suspendre($1, false)", [U.max]);
  });
  it("chiffres par resto : cases cochées et dernière activité", async () => {
    const t = (await call(U.zed, null, "insert into public.tasks (user_id, title, category, at_time, days, team) values ($1, 'T', 'Autre', '20:00', '{0,1,2,3,4,5,6}', 'both') returning id", [U.zed])).rows[0]!.id as string;
    await call(U.zed, null, "insert into public.task_done (task_id, service_date, user_id) values ($1, current_date, $2)", [t, U.zed]);
    const l = (await sup("select public.super_restos_stats() as s")).rows[0]!.s as { id: string; actifs_7j: number; coches_7j: number; coches_30j: number; derniere_activite: string | null }[];
    const b = l.find((r) => r.id === R.b)!;
    expect(b).toMatchObject({ actifs_7j: 1, coches_7j: 1, coches_30j: 1 });
    expect(b.derniere_activite).not.toBeNull();
    expect(Object.keys(b).sort()).toEqual(["actifs_7j", "coches_30j", "coches_7j", "derniere_activite", "id"]);
    expect(l.find((r) => r.id === ids.hb)).toMatchObject({ coches_7j: 0, derniere_activite: null });
  });
});
