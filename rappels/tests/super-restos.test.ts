// Super admin (étape 13), sur le vrai schéma SQL : créer, suspendre, supprimer (corbeille), restaurer et purger un resto ; #hb comme n'importe quel resto ;
// un resto éteint ne donne plus aucun accès ni rappel ; chaque action est au journal.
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


const D = "2026-11-23";
let sid = "";
const R = { b: "", c: "" };
const U = { zed: "", max: "" };
const sup = (sql: string, p?: unknown[]) => call(ids.sup, sid, sql, p);
const statut = async (id: string) => ((await sup("select public.super_restos_list() as l")).rows[0]!.l as { id: string; statut: string; jours_corbeille: number | null }[]).find((r) => r.id === id)!;
const actions = async () => (await journal()).map((l) => l.action);

beforeAll(async () => {
  db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(STUB);
  await db.exec(readFileSync(join(__dirname, "../supabase/schema.sql"), "utf8"));
  ids.hb = (await one("select id from public.restaurants where slug = 'hb'")).id as string;
  ids.sam = (await one("insert into auth.users (email, raw_user_meta_data) values ('sam@hb.fr', '{\"prenom\":\"Sam\"}') returning id")).id as string;
  ids.lea = (await one("insert into auth.users (email, raw_user_meta_data) values ('lea@hb.fr', '{\"prenom\":\"Léa\"}') returning id")).id as string;
  await q("update public.profiles set role = 'responsable' where id = $1", [ids.sam]);
  await q("insert into public.tasks (user_id, title, category, at_time, days, team) values ($1, 'Tâche hb', 'Caisse', '20:00', '{0,1,2,3,4,5,6}', 'both')", [ids.sam]);
  ids.sup = (await one("select public.super_compte_initialiser() as id")).id as string;
  await q("select public.super_code_initialiser($1)", [CODE]);
  sid = await ouvrir();
  // un second resto rempli : responsable, employé, tâche, mission, rappel
  const c = (await sup("select public.super_resto_creer('Le B', 'le-b', 'B', '#2255ff') as r")).rows[0]!.r as { id: string; code: string };
  R.b = c.id;
  U.zed = (await one("insert into auth.users (email, raw_user_meta_data) values ('zed@b.fr', $1) returning id", [JSON.stringify({ prenom: "Zed", code: c.code })])).id as string;
  const inv = (await call(U.zed, null, "select public.invitation_create('caissier', 7, 5) as r")).rows[0]!.r as { code: string };
  U.max = (await one("insert into auth.users (email, raw_user_meta_data) values ('max@b.fr', $1) returning id", [JSON.stringify({ prenom: "Max", code: inv.code })])).id as string;
  await call(U.zed, null, "insert into public.tasks (user_id, title, category, at_time, days, team) values ($1, 'Tâche B', 'Autre', '20:00', '{0,1,2,3,4,5,6}', 'both')", [U.zed]);
  await call(U.zed, null, "insert into public.missions (user_id, title, days, mode, times) values ($1, 'Mission B', '{0,1,2,3,4,5,6}', 'times', '{20:00}')", [U.zed]);
  await call(U.max, null, "select public.push_register('https://push.example/max', 'k', 'a')");
  await q("update public.settings set schedule = 'SSSSSSS' where user_id = any ($1)", [[U.zed, U.max, ids.sam]]);
});

describe("réservé au super admin", () => {
  const appels = [
    "select public.super_restos_list()",
    "select public.super_resto_creer('X', 'xx', 'X', null)",
    "select public.super_resto_suspendre(public.default_resto(), true)",
    "select public.super_resto_supprimer(public.default_resto())",
    "select public.super_resto_restaurer(public.default_resto())",
    "select public.super_resto_purger(public.default_resto(), 'Hashtag Bangers')",
  ];
  it("visiteur, employé, responsable : refusé partout", async () => {
    for (const s of appels) {
      expect((await fails(() => call(null, null, s)))?.code).toBe("42501");
      expect((await fails(() => call(U.max, null, s)))?.code).toBe("42501");
      expect((await fails(() => call(U.zed, null, s)))?.code).toBe("42501");
      expect((await fails(() => call(ids.sam, null, s)))?.code).toBe("42501");
    }
  });
  it("l'ancien administrateur de la plateforme (avant le super admin) n'a aucun accès à ces fonctions", async () => {
    await q("insert into public.admins_plateforme (user_id) values ($1)", [ids.sam]);
    for (const s of appels) expect((await fails(() => call(ids.sam, null, s)))?.code).toBe("42501");
    await q("delete from public.admins_plateforme");
  });
  it("le compte super admin sans session valable (fermée, absente) n'a aucun pouvoir", async () => {
    for (const s of appels) expect((await fails(() => call(ids.sup, null, s)))?.code).toBe("42501");
    const autre = await uuid();
    for (const s of appels) expect((await fails(() => call(ids.sup, autre, s)))?.code).toBe("42501");
  });
});

describe("liste des restos", () => {
  it("tous les restos, avec des chiffres seulement (aucune donnée interne)", async () => {
    const l = (await sup("select public.super_restos_list() as l")).rows[0]!.l as Record<string, unknown>[];
    expect(l.map((r) => r.slug)).toEqual(["hb", "le-b"]);
    const b = l.find((r) => r.slug === "le-b")!;
    expect(b).toMatchObject({ statut: "actif", nb_membres: 2, nb_responsables: 1 });
    expect(Object.keys(b).sort()).toEqual(["actif", "couleurs", "created_at", "id", "jours_corbeille", "logo_url", "nb_membres", "nb_responsables", "nom", "sigle", "slug", "statut", "supprime_le", "suspendu_le"]);
  });
  it("création : code d'invitation, adresse réservée refusée, une seule trace au journal", async () => {
    expect((await fails(() => sup("select public.super_resto_creer('S', 'super', 'S', null)")))?.message).toMatch(/réservée/);
    expect((await fails(() => sup("select public.super_resto_creer('Dup', 'le-b', 'D', null)")))?.message).toMatch(/déjà prise/);
    const j = (await journal()).filter((l) => l.action === "resto_cree");
    expect(j).toHaveLength(1);
    expect(j[0]!.details).toEqual({ slug: "le-b", nom: "Le B" });
    expect((await journal()).filter((l) => l.action === "ecriture")).toHaveLength(0); // pas de doublon
  });
});

describe("suspendre un resto", () => {
  it("ses membres ne voient plus rien, ne reçoivent plus de rappel, n'entrent plus", async () => {
    await sup("select public.super_resto_suspendre($1, true)", [R.b]);
    expect((await statut(R.b)).statut).toBe("suspendu");
    expect((await call(U.max, null, "select public.current_resto() as r")).rows[0]!.r).toBeNull();
    expect((await call(U.zed, null, "select public.is_manager() as m")).rows[0]!.m).toBe(false);
    expect((await call(U.zed, null, "select count(*)::int as n from public.tasks")).rows[0]!.n).toBe(0);
    expect((await call(U.zed, null, "select count(*)::int as n from public.missions")).rows[0]!.n).toBe(0);
    expect((await fails(() => call(U.zed, null, "insert into public.tasks (user_id, title, category, at_time, days, team) values ($1, 'x', 'Autre', '20:00', '{0}', 'both')", [U.zed]))) !== null).toBe(true);
    expect((await call(U.zed, null, "select public.can_manage_resto($1) as c", [R.b])).rows[0]!.c).toBe(false);
    expect((await fails(() => call(U.zed, null, "select public.resto_fiche($1)", [R.b])))?.code).toBe("42501");
    expect((await call(U.zed, null, "select public.invitation_create('caissier', 7, 1) as r").then(() => "ok", () => "refus"))).toBe("refus");
    // planificateur : plus de tâche, plus de mission, plus de resto dans la liste
    const data = await one("select public.push_tick_data('s', array[$1::date]) as d", [D]);
    const d = data.d as { tasks: { for_user: string }[]; restaurants: { id: string }[] };
    expect(d.tasks.filter((t) => t.for_user === U.max || t.for_user === U.zed)).toHaveLength(0);
    expect(d.restaurants.map((r) => r.id)).toEqual([ids.hb]);
    const missions = (await one("select public.push_missions('s') as m")).m as { restaurant_id: string }[];
    expect(missions.some((m) => m.restaurant_id === R.b)).toBe(false);
    // #hb continue normalement
    expect((await call(ids.sam, null, "select count(*)::int as n from public.tasks")).rows[0]!.n).toBeGreaterThan(0);
  });
  it("le nom du resto est encore lisible par ses membres (écran « resto suspendu »), la marque publique disparaît", async () => {
    expect((await call(U.max, null, "select public.resto_statut() as s")).rows[0]!.s).toEqual({ statut: "suspendu", nom: "Le B" });
    expect((await call(null, null, "select public.brand_public('le-b') as b")).rows[0]!.b).toBeNull();
    expect((await call(ids.lea, null, "select public.resto_statut() as s")).rows[0]!.s).toEqual({ statut: "ok", nom: "Hashtag Bangers" });
  });
  it("un code d'invitation d'un resto suspendu n'ouvre plus rien", async () => {
    const code = (await one("select code from public.invitations where restaurant_id = $1 order by created_at desc limit 1", [R.b])).code as string;
    const z = (await one("insert into auth.users (email, raw_user_meta_data) values ('neo@x.fr', '{\"prenom\":\"Neo\"}') returning id")).id as string;
    const r = (await one("select public.consume_invitation($1, $2) as r", [z, code])).r as { ok: boolean };
    expect(r.ok).toBe(false);
  });
  it("réactiver rend tout, rien n'a été perdu", async () => {
    await sup("select public.super_resto_suspendre($1, false)", [R.b]);
    expect((await statut(R.b)).statut).toBe("actif");
    expect((await call(U.zed, null, "select count(*)::int as n from public.tasks")).rows[0]!.n).toBe(1);
    expect((await call(U.max, null, "select public.resto_statut() as s")).rows[0]!.s).toEqual({ statut: "ok", nom: "Le B" });
    const a = await actions();
    expect(a).toContain("resto_suspendu");
    expect(a).toContain("resto_reactive");
  });
  it("#hb peut être suspendu (avec confirmation dans l'écran) et se rétablit", async () => {
    await sup("select public.super_resto_suspendre($1, true)", [ids.hb]);
    expect((await call(ids.lea, null, "select public.current_resto() as r")).rows[0]!.r).toBeNull();
    await sup("select public.super_resto_suspendre($1, false)", [ids.hb]);
    expect((await call(ids.lea, null, "select public.current_resto() as r")).rows[0]!.r).toBe(ids.hb);
  });
});

describe("corbeille, restauration, purge", () => {
  it("#hb est un resto comme les autres : corbeille, restauration, plus aucun accès entre-temps, rien d'effacé", async () => {
    const hbTasks = (await one("select count(*)::int as n from public.tasks where restaurant_id = $1", [ids.hb])).n;
    await sup("select public.super_resto_supprimer($1)", [ids.hb]);
    expect((await statut(ids.hb)).statut).toBe("corbeille");
    expect((await call(ids.lea, null, "select public.current_resto() as r")).rows[0]!.r).toBeNull();
    // Sans resto par défaut actif : aucune marque publique, et une inscription libre ne rattache personne.
    expect((await one("select public.brand_public(null) as b")).b).toBeNull();
    const nouveau = (await one("insert into auth.users (email, raw_user_meta_data) values ('nouveau@x.fr', '{\"prenom\":\"Nou\"}') returning id")).id as string;
    expect((await one("select count(*)::int as n from public.membres where user_id = $1", [nouveau])).n).toBe(0);
    await q("delete from auth.users where id = $1", [nouveau]);
    await sup("select public.super_resto_restaurer($1)", [ids.hb]);
    expect((await statut(ids.hb)).statut).toBe("actif");
    expect((await call(ids.lea, null, "select public.current_resto() as r")).rows[0]!.r).toBe(ids.hb);
    expect((await one("select count(*)::int as n from public.tasks where restaurant_id = $1", [ids.hb])).n).toBe(hbTasks);
    expect((await one("select (public.brand_public(null)) ->> 'slug' as s")).s).toBe("hb");
  });
  it("supprimer = corbeille : plus aucun accès, rien de détruit, on compte les jours", async () => {
    await sup("select public.super_resto_supprimer($1)", [R.b]);
    const s = await statut(R.b);
    expect(s).toMatchObject({ statut: "corbeille", jours_corbeille: 0 });
    expect((await call(U.max, null, "select public.resto_statut() as s")).rows[0]!.s).toEqual({ statut: "supprime", nom: "Le B" });
    expect((await call(U.zed, null, "select public.current_resto() as r")).rows[0]!.r).toBeNull();
    expect((await one("select count(*)::int as n from public.tasks where restaurant_id = $1", [R.b])).n).toBe(1); // toujours là
    expect((await fails(() => sup("select public.super_resto_suspendre($1, false)", [R.b])))?.message).toMatch(/corbeille/);
    expect((await fails(() => sup("select public.super_resto_supprimer($1)", [R.b])))?.message).toMatch(/déjà/);
    await q("update public.restaurants set supprime_le = now() - interval '12 days 1 hour' where id = $1", [R.b]);
    expect((await statut(R.b)).jours_corbeille).toBe(12);
  });
  it("un resto à la corbeille ne peut pas être remis actif à la main (sauf en le restaurant)", async () => {
    await q("update public.restaurants set actif = true where id = $1", [R.b]);
    expect((await one("select actif from public.restaurants where id = $1", [R.b])).actif).toBe(false);
  });
  it("purge refusée : hors corbeille, mauvais nom, nom approximatif", async () => {
    expect((await fails(() => sup("select public.super_resto_purger($1, 'Hashtag Bangers')", [ids.hb])))).not.toBeNull();
    expect((await fails(() => sup("select public.super_resto_purger($1, 'le b')", [R.b])))?.message).toMatch(/nom/);
    expect((await fails(() => sup("select public.super_resto_purger($1, null)", [R.b])))?.message).toMatch(/nom/);
    expect((await fails(() => sup("select public.super_resto_purger($1, 'Le B ')", [R.b])))?.message).toMatch(/nom/);
    expect((await one("select count(*)::int as n from public.restaurants where id = $1", [R.b])).n).toBe(1);
  });
  it("restaurer : le resto revient actif avec toutes ses données", async () => {
    await sup("select public.super_resto_restaurer($1)", [R.b]);
    expect((await statut(R.b)).statut).toBe("actif");
    expect((await call(U.zed, null, "select count(*)::int as n from public.tasks")).rows[0]!.n).toBe(1);
    expect((await fails(() => sup("select public.super_resto_restaurer($1)", [R.b])))?.message).toMatch(/pas à la corbeille/);
  });
  it("purge hors corbeille refusée", async () => {
    expect((await fails(() => sup("select public.super_resto_purger($1, 'Le B')", [R.b])))?.message).toMatch(/corbeille/);
  });
  it("purge définitive : seul ce resto disparaît ; #hb et tous les comptes restent ; la trace reste", async () => {
    const hbTasks = (await one("select count(*)::int as n from public.tasks where restaurant_id = $1", [ids.hb])).n;
    await sup("select public.super_resto_supprimer($1)", [R.b]);
    await sup("select public.super_resto_purger($1, 'Le B')", [R.b]);
    expect((await one("select count(*)::int as n from public.restaurants where id = $1", [R.b])).n).toBe(0);
    for (const t of ["tasks", "missions", "membres", "invitations", "restaurant_config"]) {
      expect((await one(`select count(*)::int as n from public.${t} where restaurant_id = $1`, [R.b])).n).toBe(0);
    }
    expect((await one("select count(*)::int as n from public.push_subscriptions where user_id = $1", [U.max])).n).toBe(1); // le compte et son appareil restent
    expect((await one("select count(*)::int as n from auth.users where id = any ($1)", [[U.zed, U.max, ids.sam, ids.lea]])).n).toBe(4);
    expect((await one("select restaurant_id from public.profiles where id = $1", [U.max])).restaurant_id).toBeNull();
    expect((await one("select count(*)::int as n from public.tasks where restaurant_id = $1", [ids.hb])).n).toBe(hbTasks);
    expect((await one("select count(*)::int as n from public.membres where restaurant_id = $1", [ids.hb])).n).toBeGreaterThan(0);
    expect((await call(U.max, null, "select public.resto_statut() as s")).rows[0]!.s).toEqual({ statut: "aucun" });
    const p = (await journal()).find((l) => l.action === "resto_purge")!;
    expect(p.details).toMatchObject({ nom: "Le B", slug: "le-b", membres: 2, taches: 1 });
  });
});

describe("journal", () => {
  it("chaque action de gestion est au journal, avec le resto concerné", async () => {
    const a = await actions();
    for (const x of ["resto_cree", "resto_suspendu", "resto_reactive", "resto_supprime", "resto_restaure", "resto_purge"]) expect(a).toContain(x);
    expect(a.filter((x) => x === "ecriture")).toHaveLength(0);
  });
  it("une écriture du super admin dans un resto est tracée (colonnes, jamais les valeurs) ; celle d'un responsable ne l'est pas", async () => {
    const c = (await sup("select public.super_resto_creer('Chez C', 'chez-c', 'C', null) as r")).rows[0]!.r as { id: string; code: string };
    R.c = c.id;
    const avant = (await journal()).length;
    await sup("select public.resto_update_identity($1, 'Chez C bis', 'CC', null, '#00aa55')", [R.c]);
    const l = (await journal()).slice(avant);
    expect(l).toHaveLength(1);
    expect(l[0]).toMatchObject({ action: "ecriture", details: { table: "restaurants", operation: "update", colonnes: ["couleurs", "nom", "sigle"] } });
    expect(JSON.stringify(l[0])).not.toContain("Chez C bis");
    expect((await q("select restaurant_id from public.super_journal where action = 'ecriture'")).rows[0]!.restaurant_id).toBe(R.c);
    // un responsable ordinaire qui règle son resto : rien dans le journal du super admin
    const n = (await journal()).length;
    await call(ids.sam, null, "select public.resto_update_identity($1, 'Hashtag Bangers', '#HB', null, null)", [ids.hb]);
    expect((await journal()).length).toBe(n);
    // le super admin règle un code d'invitation et une équipe : tracé aussi
    await sup("select public.admin_invite_responsable($1)", [R.c]);
    expect((await journal()).slice(n).map((x) => x.details.table)).toEqual(["invitations"]);
  });
  it("le journal reste en ajout seul", async () => {
    expect((await fails(() => q("update public.super_journal set action = 'x'")))?.code).toBe("42501");
    expect((await fails(() => q("delete from public.super_journal")))?.code).toBe("42501");
  });
});
