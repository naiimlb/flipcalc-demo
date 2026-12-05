// Écran admin (étape 8), sur le vrai schéma SQL : chacun règle SON resto, l'administrateur de la plateforme crée et règle tous les restos,
// et personne ne sort de son périmètre.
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
const ids = { hb: "", b: "", root: "", sam: "", lea: "", zed: "", max: "", nina: "" };
const q = (sql: string, p?: unknown[]) => db.query<Record<string, unknown>>(sql, p);
async function as<T>(uid: string | null, fn: () => Promise<T>): Promise<T> {
  await db.exec(`select set_config('request.jwt.claim.sub', '${uid ?? ""}', false); set role ${uid ? "authenticated" : "anon"};`);
  try { return await fn(); } finally { await db.exec("reset role; select set_config('request.jwt.claim.sub', '', false);"); }
}
const fails = (fn: () => Promise<unknown>) => fn().then(() => null, (e: { code?: string; message: string }) => e);
const user = async (email: string, prenom: string) => (await q("insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id", [email, JSON.stringify({ prenom })])).rows[0]!.id as string;
const one = async (sql: string, p?: unknown[]) => (await q(sql, p)).rows[0]!;
const call = (uid: string | null, sql: string, p?: unknown[]) => as(uid, () => q(sql, p));
const fiche = async (uid: string, resto: string) => (await call(uid, "select public.resto_fiche($1) as f", [resto])).rows[0]!.f as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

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
  await q("update public.profiles set role = 'responsable' where id = $1", [ids.sam]);
  for (const [u, role] of [[ids.zed, "responsable"], [ids.max, "caissier"]] as const) {
    await q("insert into public.membres (restaurant_id, user_id, role) values ($1, $2, $3)", [ids.b, u, role]);
    await q("delete from public.membres where restaurant_id = $1 and user_id = $2", [ids.hb, u]);
  }
  await q("insert into public.admins_plateforme (user_id) values ($1)", [ids.root]);
});

describe("qui peut régler un resto", () => {
  it("le responsable règle le sien ; le caissier et l'autre resto n'ont aucun droit", async () => {
    expect((await call(ids.zed, "select public.can_manage_resto($1) as c", [ids.b])).rows[0]!.c).toBe(true);
    expect((await call(ids.zed, "select public.can_manage_resto($1) as c", [ids.hb])).rows[0]!.c).toBe(false);
    expect((await call(ids.max, "select public.can_manage_resto($1) as c", [ids.b])).rows[0]!.c).toBe(false);
    expect((await call(ids.root, "select public.can_manage_resto($1) as c", [ids.hb])).rows[0]!.c).toBe(true);
    expect((await call(ids.root, "select public.can_manage_resto($1) as c", [ids.b])).rows[0]!.c).toBe(true);
  });
  it("lire la fiche : refusé hors de son resto, sans compte et pour un caissier", async () => {
    expect((await fails(() => call(ids.zed, "select public.resto_fiche($1)", [ids.hb])))?.code).toBe("42501");
    expect((await fails(() => call(ids.max, "select public.resto_fiche($1)", [ids.b])))?.code).toBe("42501");
    expect(await fails(() => call(null, "select public.resto_fiche($1)", [ids.b]))).not.toBeNull();
    const f = await fiche(ids.zed, ids.b);
    expect(f).toMatchObject({ slug: "le-b", nom: "Le B", fuseau: "Europe/Paris", ouverture_min: 660, nb_membres: 2, nb_responsables: 1 });
    expect(f.rules).toEqual({ relance_delay_min: 5, relance_max: 6, transfer_timeout_min: 60, bilan_reminder_min: 10 });
  });
  it("toutes les fonctions de modification refusent un responsable venu d'un autre resto", async () => {
    const attempts: [string, unknown[]][] = [
      ["select public.resto_update_identity($1, 'X', 'X', null, null)", [ids.hb]],
      ["select public.resto_update_hours($1, 'Europe/Paris', 660, 120, 630, 1110)", [ids.hb]],
      ["select public.resto_set_rules($1, '{\"relance_max\": 3}'::jsonb)", [ids.hb]],
      ["select public.resto_set_categories($1, array['Caisse'])", [ids.hb]],
    ];
    for (const [sql, p] of attempts) expect((await fails(() => call(ids.zed, sql, p)))?.code).toBe("42501");
    expect(await one("select nom from public.restaurants where id = $1", [ids.hb])).toEqual({ nom: "Hashtag Bangers" });
  });
});

describe("identité : nom, sigle, logo, couleur", () => {
  it("le responsable change le nom, le sigle et la couleur : les autres teintes se recalculent", async () => {
    await call(ids.zed, "select public.resto_update_identity($1, '  Le B  Roubaix ', 'LB', null, '#1D9BF0')", [ids.b]);
    expect(await one("select nom, sigle, couleurs from public.restaurants where id = $1", [ids.b])).toEqual({ nom: "Le B  Roubaix", sigle: "LB", couleurs: { primary: "#1d9bf0" } });
  });
  it("une couleur inchangée garde la fiche telle quelle (couleurs personnalisées de #hb conservées)", async () => {
    const before = (await one("select couleurs from public.restaurants where id = $1", [ids.hb])).couleurs as Record<string, string>;
    await call(ids.sam, "select public.resto_update_identity($1, 'Hashtag Bangers', '#HB', null, $2)", [ids.hb, before.primary!.toUpperCase()]);
    expect((await one("select couleurs from public.restaurants where id = $1", [ids.hb])).couleurs).toEqual(before);
  });
  it("valeurs invalides refusées", async () => {
    for (const args of [["''", "'X'", "null", "null"], ["'N'", "''", "null", "null"], ["'N'", "'1234567'", "null", "null"], ["'N'", "'X'", "null", "'rouge'"], ["'N'", "'X'", "null", "'#12345'"], [`'${"x".repeat(61)}'`, "'X'", "null", "null"]]) {
      expect((await fails(() => call(ids.zed, `select public.resto_update_identity($1, ${args.join(", ")})`, [ids.b])))?.code).toBe("22023");
    }
  });
  it("le logo doit venir du dossier de CE resto (jamais une adresse libre)", async () => {
    const good = `https://abc.supabase.co/storage/v1/object/public/logos/${ids.b}/logo-1.png`;
    await call(ids.zed, "select public.resto_update_identity($1, 'Le B', 'B', $2, null)", [ids.b, good]);
    expect((await one("select logo_url from public.restaurants where id = $1", [ids.b])).logo_url).toBe(good);
    for (const bad of [`https://abc.supabase.co/storage/v1/object/public/logos/${ids.hb}/logo-1.png`, "https://evil.example/x.png", "javascript:alert(1)", `https://abc.supabase.co/storage/v1/object/public/logos/${ids.b}/../x.png`, `https://abc.supabase.co/storage/v1/object/public/autre/${ids.b}/a.png`]) {
      expect((await fails(() => call(ids.zed, "select public.resto_update_identity($1, 'Le B', 'B', $2, null)", [ids.b, bad])))?.code).toBe("22023");
    }
    await call(ids.zed, "select public.resto_update_identity($1, 'Le B', 'B', null, null)", [ids.b]); // retirer le logo
    expect((await one("select logo_url from public.restaurants where id = $1", [ids.b])).logo_url).toBeNull();
  });
});

describe("horaires", () => {
  it("le responsable règle ses horaires ; la marque publique et le planificateur les voient", async () => {
    await call(ids.zed, "select public.resto_update_hours($1, 'America/New_York', 600, 60, 570, 960)", [ids.b]);
    expect(await one("select fuseau, ouverture_min, fin_service_min, prep_min, releve_min from public.restaurants where id = $1", [ids.b])).toEqual({ fuseau: "America/New_York", ouverture_min: 600, fin_service_min: 60, prep_min: 570, releve_min: 960 });
    const data = (await one("select public.push_tick_data('s', array['2026-11-23'::date]) as d")).d as { restaurants: { id: string; fuseau: string }[] };
    expect(data.restaurants.find((r) => r.id === ids.b)!.fuseau).toBe("America/New_York");
  });
  it("horaires incohérents refusés (fuseau inconnu, service trop court, relève hors service, heures hors de la journée)", async () => {
    for (const sql of [
      "select public.resto_update_hours($1, 'Mars/Olympus', 660, 120, 630, 1110)",
      "select public.resto_update_hours($1, 'Europe/Paris', 660, 700, 630, 1110)",
      "select public.resto_update_hours($1, 'Europe/Paris', 660, 120, 630, 600)",
      "select public.resto_update_hours($1, 'Europe/Paris', 660, 120, 700, 1110)",
      "select public.resto_update_hours($1, 'Europe/Paris', 1500, 120, 630, 1110)",
      "select public.resto_update_hours($1, 'Europe/Paris', null, 120, 630, 1110)",
    ]) expect((await fails(() => call(ids.zed, sql, [ids.b])))?.code).toBe("22023");
    expect((await one("select fuseau from public.restaurants where id = $1", [ids.b])).fuseau).toBe("America/New_York"); // rien n'a bougé
  });
});

describe("règles (seuils d'alerte)", () => {
  it("chaque resto a ses seuils ; l'autre garde les valeurs communes", async () => {
    await call(ids.zed, "select public.resto_set_rules($1, '{\"relance_delay_min\": 10, \"relance_max\": 2, \"transfer_timeout_min\": 30, \"bilan_reminder_min\": 20}'::jsonb)", [ids.b]);
    expect((await fiche(ids.zed, ids.b)).rules).toEqual({ relance_delay_min: 10, relance_max: 2, transfer_timeout_min: 30, bilan_reminder_min: 20 });
    expect((await fiche(ids.sam, ids.hb)).rules).toEqual({ relance_delay_min: 5, relance_max: 6, transfer_timeout_min: 60, bilan_reminder_min: 10 });
    // et c'est bien ce que le moteur lit
    expect((await one("select public.cfg($1, 'relance_max', 6) as v", [ids.b])).v).toBe(2);
    expect((await one("select public.cfg($1, 'relance_max', 6) as v", [ids.hb])).v).toBe(6);
  });
  it("une règle isolée garde les autres", async () => {
    await call(ids.zed, "select public.resto_set_rules($1, '{\"relance_max\": 4}'::jsonb)", [ids.b]);
    expect((await fiche(ids.zed, ids.b)).rules).toMatchObject({ relance_max: 4, relance_delay_min: 10 });
  });
  it("règles inconnues ou hors limites refusées", async () => {
    for (const r of ['{"inconnue": 3}', '{"relance_max": 99}', '{"relance_max": -1}', '{"relance_delay_min": 0}', '{"relance_max": "abc"}', '{"relance_max": 2.5}', "[1]", "null", '{"relance_max": null}']) {
      expect((await fails(() => call(ids.zed, "select public.resto_set_rules($1, $2::jsonb)", [ids.b, r])))?.code).toBe("22023");
    }
    expect((await fiche(ids.zed, ids.b)).rules.relance_max).toBe(4);
  });
});

describe("catégories", () => {
  it("la liste est nettoyée (vides, doublons, « Autre » toujours en dernier)", async () => {
    await call(ids.zed, "select public.resto_set_categories($1, array['Caisse', ' Cuisine ', 'Cuisine', '', 'Autre', 'Salle'])", [ids.b]);
    expect((await fiche(ids.zed, ids.b)).categories).toEqual(["Caisse", "Cuisine", "Salle", "Autre"]);
  });
  it("une catégorie encore utilisée ne peut pas être retirée ; libre, elle part", async () => {
    await call(ids.zed, "insert into public.tasks (user_id, title, category, at_time, days, team) values ($1, 'Plonge', 'Cuisine', '20:00', '{0}', 'both')", [ids.zed]);
    const e = await fails(() => call(ids.zed, "select public.resto_set_categories($1, array['Caisse', 'Salle'])", [ids.b]));
    expect(e?.code).toBe("22023");
    expect(e?.message).toMatch(/1 tâche.*Cuisine/);
    expect((await fiche(ids.zed, ids.b)).categories).toEqual(["Caisse", "Cuisine", "Salle", "Autre"]); // tout annulé
    await call(ids.zed, "select public.resto_set_categories($1, array['Caisse', 'Cuisine', 'Bar'])", [ids.b]);
    expect((await fiche(ids.zed, ids.b)).categories).toEqual(["Caisse", "Cuisine", "Bar", "Autre"]);
  });
  it("renommer une catégorie fait suivre ses tâches", async () => {
    await call(ids.zed, "select public.resto_set_categories($1, array['Caisse', 'Cuisine & plonge', 'Bar'], '{\"Cuisine\": \"Cuisine & plonge\"}'::jsonb)", [ids.b]);
    expect((await one("select category from public.tasks where title = 'Plonge'")).category).toBe("Cuisine & plonge");
    expect((await fiche(ids.zed, ids.b)).taches_par_categorie).toEqual({ "Cuisine & plonge": 1 });
  });
  it("les catégories d'un resto ne s'appliquent pas à l'autre", async () => {
    expect(await fails(() => call(ids.sam, "insert into public.tasks (user_id, title, category, at_time, days, team) values ($1, 'x', 'Bar', '20:00', '{0}', 'both')", [ids.sam]))).not.toBeNull();
    expect((await fiche(ids.sam, ids.hb)).categories).toEqual(["Caisse", "Salle", "Stock", "Hygiène", "Autre"]);
  });
});

describe("plateforme : créer un resto", () => {
  let created: { id: string; slug: string; code: string };
  it("réservé à l'administrateur", async () => {
    for (const who of [ids.sam, ids.zed, ids.max, null]) {
      expect(await fails(() => call(who, "select public.admin_resto_create('Chez Léa', 'chez-lea', 'CL', '#1d9bf0')"))).not.toBeNull();
      expect(await fails(() => call(who, "select public.admin_restos_list()"))).not.toBeNull();
      expect(await fails(() => call(who, "select public.admin_invite_responsable($1)", [ids.b]))).not.toBeNull();
    }
  });
  it("crée le resto avec ses valeurs de départ et un code pour son premier responsable", async () => {
    created = (await call(ids.root, "select public.admin_resto_create('  Chez Léa ', 'Chez-Lea', 'CL', '#1D9BF0') as r")).rows[0]!.r as typeof created;
    expect(created.slug).toBe("chez-lea");
    expect(created.code).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
    expect(await one("select nom, sigle, couleurs, fuseau, ouverture_min, fin_service_min, prep_min, releve_min, categories, inscription_libre, par_defaut, actif from public.restaurants where slug = 'chez-lea'")).toEqual({
      nom: "Chez Léa", sigle: "CL", couleurs: { primary: "#1d9bf0" }, fuseau: "Europe/Paris", ouverture_min: 660, fin_service_min: 120, prep_min: 630, releve_min: 1110,
      categories: ["Caisse", "Salle", "Stock", "Hygiène", "Autre"], inscription_libre: false, par_defaut: false, actif: true,
    });
    expect((await one("select count(*)::int as n from public.membres where restaurant_id = $1", [created.id])).n).toBe(0);
  });
  it("la page publique du resto (marque) est lisible tout de suite", async () => {
    const b = (await call(null, "select public.brand_public('chez-lea') as b")).rows[0]!.b as Record<string, unknown>;
    expect(b).toMatchObject({ slug: "chez-lea", nom: "Chez Léa", sigle: "CL" });
  });
  it("le code fait de son porteur le RESPONSABLE de ce resto, sans rien voir des autres", async () => {
    ids.nina = await user("nina@chez-lea.fr", "Nina");
    await call(ids.nina, "select public.join_with_code($1)", [created.code]);
    expect(await one("select role, restaurant_id from public.profiles where id = $1", [ids.nina])).toEqual({ role: "responsable", restaurant_id: created.id });
    expect((await call(ids.nina, "select count(*)::int as n from public.tasks")).rows[0]!.n).toBe(0);
    expect((await fiche(ids.nina, created.id)).nb_responsables).toBe(1);
    expect((await fails(() => call(ids.nina, "select public.resto_fiche($1)", [ids.hb])))?.code).toBe("42501");
    // (comme tout nouveau compte, elle est aussi caissière du resto par défaut) mais ne voit pas les fiches des autres restos
    expect((await call(ids.nina, "select slug from public.restaurants order by slug")).rows.map((r) => r.slug)).toEqual(["chez-lea", "hb"]);
    // code à usage unique : une deuxième personne ne peut plus l'utiliser
    const again = (await call(ids.lea, "select public.join_with_code($1) as r", [created.code])).rows[0]!.r as { ok: boolean };
    expect(again.ok).toBe(false);
    expect((await q("select count(*)::int as n from public.membres where restaurant_id = $1 and user_id = $2", [created.id, ids.lea])).rows[0]!.n).toBe(0);
  });
  it("adresse déjà prise, réservée ou mal formée ; autres champs invalides", async () => {
    for (const args of [["'X'", "'chez-lea'", "'X'", "null"], ["'X'", "'hb'", "'X'", "null"], ["'X'", "'admin'", "'X'", "null"], ["'X'", "'a'", "'X'", "null"], ["'X'", "'Mauvaise Adresse'", "'X'", "null"], ["''", "'ok-ok'", "'X'", "null"], ["'X'", "'ok-ok'", "''", "null"], ["'X'", "'ok-ok'", "'X'", "'bleu'"]]) {
      expect((await fails(() => call(ids.root, `select public.admin_resto_create(${args.join(", ")})`)))?.code).toBe("22023");
    }
  });
  it("la liste montre tous les restos avec leurs effectifs", async () => {
    const list = (await call(ids.root, "select public.admin_restos_list() as l")).rows[0]!.l as { slug: string; nb_membres: number; nb_responsables: number }[];
    expect(list.map((r) => r.slug)).toEqual(["hb", "le-b", "chez-lea"]);
    expect(list.find((r) => r.slug === "chez-lea")).toMatchObject({ nb_membres: 1, nb_responsables: 1 });
  });
  it("l'administrateur règle n'importe quel resto, et peut redonner un code de responsable", async () => {
    await call(ids.root, "select public.resto_update_hours($1, 'Europe/Paris', 540, 1380, 510, 960)", [created.id]);
    expect((await fiche(ids.root, created.id)).fin_service_min).toBe(1380);
    const inv = (await call(ids.root, "select public.admin_invite_responsable($1) as i", [created.id])).rows[0]!.i as { code: string };
    expect(inv.code).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
    expect((await fails(() => call(ids.root, "select public.admin_invite_responsable($1)", ["00000000-0000-0000-0000-000000000000"])))?.code).toBe("22023");
  });
  it("l'administrateur ne lit AUCUNE donnée métier d'un resto (tâches, missions…)", async () => {
    await call(ids.zed, "insert into public.tasks (user_id, title, category, at_time, days, team) values ($1, 'Secret', 'Caisse', '20:00', '{0}', 'both')", [ids.zed]);
    expect((await call(ids.root, "select count(*)::int as n from public.tasks")).rows[0]!.n).toBe(0);
    expect((await call(ids.root, "select count(*)::int as n from public.membres where user_id <> $1", [ids.root])).rows[0]!.n).toBe(0); // seulement sa propre appartenance
    expect((await call(ids.root, "select count(*)::int as n from public.task_done")).rows[0]!.n).toBe(0);
  });
});
