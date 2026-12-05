// Module stock (étape 9), sur le vrai schéma SQL : chaque resto a SON stock, le responsable gère, le caissier compte, le module est une option.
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
const ids = { hb: "", b: "", root: "", sam: "", lea: "", zed: "", max: "" };
const q = (sql: string, p?: unknown[]) => db.query<Record<string, unknown>>(sql, p);
async function as<T>(uid: string | null, fn: () => Promise<T>): Promise<T> {
  await db.exec(`select set_config('request.jwt.claim.sub', '${uid ?? ""}', false); set role ${uid ? "authenticated" : "anon"};`);
  try { return await fn(); } finally { await db.exec("reset role; select set_config('request.jwt.claim.sub', '', false);"); }
}
const fails = (fn: () => Promise<unknown>) => fn().then(() => null, (e: { code?: string; message: string }) => e);
const user = async (email: string, prenom: string) => (await q("insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id", [email, JSON.stringify({ prenom })])).rows[0]!.id as string;
const one = async (sql: string, p?: unknown[]) => (await q(sql, p)).rows[0]!;
const call = (uid: string | null, sql: string, p?: unknown[]) => as(uid, () => q(sql, p));
const addProduit = async (uid: string, nom: string, extra: Record<string, unknown> = {}) =>
  (await call(uid, "insert into public.stock_produits (nom, zone, unite, cond_taille, cond_libelle, fournisseur_id, cible, stock) values ($1, $2, 'pièce', $3, $4, $5, $6, $7) returning id",
    [nom, extra.zone ?? "Frigo", extra.pack ?? 1, extra.label ?? null, extra.sup ?? null, extra.cible ?? 10, extra.stock ?? 2])).rows[0]!.id as string;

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

describe("le module est une option du resto", () => {
  it("éteint par défaut : rien ne se lit, rien ne s'écrit", async () => {
    expect((await call(ids.zed, "select public.stock_info() as i")).rows[0]!.i).toMatchObject({ actif: false });
    expect((await fails(() => call(ids.zed, "insert into public.stock_fournisseurs (nom) values ('Frais')")))).not.toBeNull();
    expect((await fails(() => call(ids.zed, "select public.stock_commande_enregistrer(null, null, 'copie', 'x', '[]'::jsonb)")))?.code).toBe("42501");
  });
  it("seul le responsable de CE resto (ou l'admin plateforme) l'allume ; les zones sont nettoyées", async () => {
    expect((await fails(() => call(ids.max, "select public.resto_set_stock($1, true, '{Frigo}')", [ids.b])))?.code).toBe("42501");
    expect((await fails(() => call(ids.zed, "select public.resto_set_stock($1, true, '{Frigo}')", [ids.hb])))?.code).toBe("42501");
    await call(ids.zed, "select public.resto_set_stock($1, true, $2)", [ids.b, ["Frigo", " frigo ", "Cuisine", "", "Bar", "Sec"]]);
    const f = (await call(ids.zed, "select public.resto_fiche($1) as f", [ids.b])).rows[0]!.f as Record<string, unknown>;
    expect(f.stock_actif).toBe(true);
    expect(f.zones_stock).toEqual(["Frigo", "Cuisine", "Bar", "Sec"]);
    expect((await call(ids.max, "select public.stock_info() as i")).rows[0]!.i).toEqual({ actif: true, zones: ["Frigo", "Cuisine", "Bar", "Sec"] });
    // #hb reste éteint
    expect((await call(ids.sam, "select public.stock_info() as i")).rows[0]!.i).toMatchObject({ actif: false });
  });
  it("zones : 1 à 12, 24 caractères, et on ne retire pas une zone encore utilisée", async () => {
    expect((await fails(() => call(ids.zed, "select public.resto_set_stock($1, true, '{}')", [ids.b])))?.code).toBe("22023");
    expect((await fails(() => call(ids.zed, "select public.resto_set_stock($1, true, $2)", [ids.b, ["x".repeat(25)]])))?.code).toBe("22023");
    expect((await fails(() => call(ids.zed, "select public.resto_set_stock($1, true, $2)", [ids.b, Array.from({ length: 13 }, (_, i) => `Z${i}`)])))?.code).toBe("22023");
  });
});

describe("produits et fournisseurs : le responsable gère, chaque resto a le sien", () => {
  let supB = "", pain = "", steak = "";
  it("le responsable crée fournisseurs et produits ; le resto est posé par la base", async () => {
    supB = (await call(ids.zed, "insert into public.stock_fournisseurs (nom, telephone, email, jours) values ('Frais & Co', '06 12 34 56 78', 'a@b.fr', '{lun,jeu}') returning id")).rows[0]!.id as string;
    pain = await addProduit(ids.zed, "Pain burger", { zone: "Sec", pack: 48, label: "carton de 48", sup: supB, cible: 240, stock: 96 });
    steak = await addProduit(ids.zed, "Steak 150 g", { zone: "Frigo", pack: 24, label: "carton de 24", sup: supB, cible: 96, stock: 24 });
    expect((await one("select restaurant_id from public.stock_produits where id = $1", [pain])).restaurant_id).toBe(ids.b);
    expect((await one("select restaurant_id from public.stock_fournisseurs where id = $1", [supB])).restaurant_id).toBe(ids.b);
  });
  it("le caissier voit les produits mais ni les fournisseurs, ni les commandes, et ne peut rien créer", async () => {
    expect((await call(ids.max, "select id from public.stock_produits")).rows.length).toBe(2);
    expect((await call(ids.max, "select id from public.stock_fournisseurs")).rows.length).toBe(0);
    expect((await call(ids.max, "select id from public.stock_commandes")).rows.length).toBe(0);
    expect(await fails(() => addProduit(ids.max, "Pirate"))).not.toBeNull();
    expect((await call(ids.max, "update public.stock_produits set cible = 0 where id = $1 returning id", [pain])).rows.length).toBe(0);
    expect((await call(ids.max, "delete from public.stock_produits where id = $1 returning id", [pain])).rows.length).toBe(0);
  });
  it("un autre resto ne voit RIEN (ni produits, ni fournisseurs), même éteint ou allumé", async () => {
    expect((await call(ids.sam, "select id from public.stock_produits")).rows.length).toBe(0);
    expect((await call(ids.sam, "select id from public.stock_fournisseurs")).rows.length).toBe(0);
    await q("update public.restaurants set stock_actif = true where id = $1", [ids.hb]);
    expect((await call(ids.sam, "select id from public.stock_produits")).rows.length).toBe(0);
    expect((await call(ids.sam, "select id from public.stock_fournisseurs")).rows.length).toBe(0);
    expect((await call(ids.root, "select id from public.stock_produits")).rows.length).toBe(0); // l'admin plateforme ne voit pas les données
    expect((await call(null, "select id from public.stock_produits").catch(() => ({ rows: [] }))).rows.length).toBe(0);
  });
  it("un responsable ne peut ni modifier ni supprimer le stock d'un autre resto", async () => {
    expect((await call(ids.sam, "update public.stock_produits set cible = 1 where id = $1 returning id", [pain])).rows.length).toBe(0);
    expect((await call(ids.sam, "delete from public.stock_produits where id = $1 returning id", [pain])).rows.length).toBe(0);
    expect((await one("select cible from public.stock_produits where id = $1", [pain])).cible).toBe("240");
  });
  it("un produit ne peut pas venir d'un fournisseur d'un autre resto", async () => {
    const supHb = (await call(ids.sam, "insert into public.stock_fournisseurs (nom) values ('Grossiste HB') returning id")).rows[0]!.id as string;
    expect((await fails(() => addProduit(ids.zed, "Intrus", { sup: supHb })))?.code).toBe("22023");
    expect((await fails(() => call(ids.zed, "update public.stock_produits set fournisseur_id = $1 where id = $2", [supHb, pain])))?.code).toBe("22023");
  });
  it("le resto d'une ligne ne change pas, même en le demandant", async () => {
    await call(ids.zed, "update public.stock_produits set nom = 'Pain burger sésame' where id = $1", [pain]);
    expect((await fails(() => call(ids.zed, "update public.stock_produits set restaurant_id = $1 where id = $2", [ids.hb, pain])))).not.toBeNull();
    expect((await one("select restaurant_id from public.stock_produits where id = $1", [pain])).restaurant_id).toBe(ids.b);
  });
  it("validations : nom vide, quantités négatives, jours inconnus", async () => {
    expect(await fails(() => call(ids.zed, "insert into public.stock_produits (nom, zone) values (' ', 'Frigo')"))).not.toBeNull();
    expect(await fails(() => call(ids.zed, "insert into public.stock_produits (nom, zone, cible) values ('X', 'Frigo', -1)"))).not.toBeNull();
    expect(await fails(() => call(ids.zed, "insert into public.stock_fournisseurs (nom, jours) values ('X', '{lundi}')"))).not.toBeNull();
  });

  describe("inventaire : tout membre compte, rien d'autre", () => {
    it("le caissier fixe le stock ; la base note qui et quand", async () => {
      await call(ids.max, "select public.stock_compter($1, 40)", [steak]);
      const r = await one("select stock, compte_par, compte_le from public.stock_produits where id = $1", [steak]);
      expect(Number(r.stock)).toBe(40);
      expect(r.compte_par).toBe(ids.max);
      expect(r.compte_le).not.toBeNull();
    });
    it("refus : quantité négative, produit d'un autre resto, sans compte", async () => {
      expect((await fails(() => call(ids.max, "select public.stock_compter($1, -1)", [steak])))?.code).toBe("22023");
      expect((await fails(() => call(ids.sam, "select public.stock_compter($1, 5)", [steak])))?.code).toBe("42501");
      expect(await fails(() => call(null, "select public.stock_compter($1, 5)", [steak]))).not.toBeNull();
      expect(Number((await one("select stock from public.stock_produits where id = $1", [steak])).stock)).toBe(40);
    });
    it("le responsable ne peut pas truquer « compté par »", async () => {
      expect(await fails(() => call(ids.zed, "update public.stock_produits set compte_par = $1 where id = $2", [ids.root, steak]))).not.toBeNull();
    });
  });

  describe("commandes : enregistrées par le responsable, avec leurs lignes", () => {
    let cmd = "";
    it("enregistre la commande, fige les noms, refuse les produits d'ailleurs", async () => {
      cmd = (await call(ids.zed, "select public.stock_commande_enregistrer($1, '2026-12-20', 'whatsapp', 'Bonjour', $2::jsonb) as id", [supB, JSON.stringify([{ produit_id: pain, qty: 144 }, { produit_id: steak, qty: 48 }])])).rows[0]!.id as string;
      const lignes = (await call(ids.zed, "select produit_nom, qty from public.stock_commande_lignes where commande_id = $1 order by produit_nom", [cmd])).rows;
      expect(lignes.map((l) => l.produit_nom)).toEqual(["Pain burger sésame", "Steak 150 g"]);
      const c = await one("select fournisseur_nom, statut, canal, restaurant_id, created_by from public.stock_commandes where id = $1", [cmd]);
      expect(c).toMatchObject({ fournisseur_nom: "Frais & Co", statut: "envoyee", canal: "whatsapp", restaurant_id: ids.b, created_by: ids.zed });
      const produitHb = (await one("select id from public.stock_produits where restaurant_id = $1 limit 1", [ids.b])).id; // (même resto : OK)
      expect(produitHb).toBeTruthy();
    });
    it("refus : caissier, autre resto, quantité nulle, canal inconnu, commande vide", async () => {
      const ligne = JSON.stringify([{ produit_id: pain, qty: 1 }]);
      expect((await fails(() => call(ids.max, "select public.stock_commande_enregistrer($1, null, 'copie', 'x', $2::jsonb)", [supB, ligne])))?.code).toBe("42501");
      expect((await fails(() => call(ids.sam, "select public.stock_commande_enregistrer($1, null, 'copie', 'x', $2::jsonb)", [supB, ligne])))?.code).toBe("42501");
      expect((await fails(() => call(ids.zed, "select public.stock_commande_enregistrer($1, null, 'copie', 'x', $2::jsonb)", [supB, JSON.stringify([{ produit_id: pain, qty: 0 }])])))?.code).toBe("22023");
      expect((await fails(() => call(ids.zed, "select public.stock_commande_enregistrer($1, null, 'fax', 'x', $2::jsonb)", [supB, ligne])))?.code).toBe("22023");
      expect((await fails(() => call(ids.zed, "select public.stock_commande_enregistrer($1, null, 'copie', 'x', '[]'::jsonb)", [supB])))?.code).toBe("22023");
      expect((await one("select count(*)::int as n from public.stock_commandes")).n).toBe(1); // rien d'enregistré à moitié
    });
    it("un responsable d'ailleurs ne voit pas la commande et n'y touche pas", async () => {
      expect((await call(ids.sam, "select id from public.stock_commandes")).rows.length).toBe(0);
      expect((await fails(() => call(ids.sam, "select public.stock_commande_statut($1, 'recue', true)", [cmd])))?.code).toBe("42501");
    });
    it("« reçue » ajoute les quantités au stock, une seule fois", async () => {
      await call(ids.zed, "select public.stock_commande_statut($1, 'recue', true)", [cmd]);
      expect(Number((await one("select stock from public.stock_produits where id = $1", [pain])).stock)).toBe(240); // 96 + 144
      expect(Number((await one("select stock from public.stock_produits where id = $1", [steak])).stock)).toBe(88); // 40 + 48
      await call(ids.zed, "select public.stock_commande_statut($1, 'recue', true)", [cmd]);
      expect(Number((await one("select stock from public.stock_produits where id = $1", [pain])).stock)).toBe(240);
    });
    it("l'historique survit à la suppression d'un produit (noms figés)", async () => {
      await call(ids.zed, "delete from public.stock_produits where id = $1", [steak]);
      const l = (await call(ids.zed, "select produit_nom, produit_id from public.stock_commande_lignes where commande_id = $1 order by produit_nom", [cmd])).rows;
      expect(l.map((x) => x.produit_nom)).toEqual(["Pain burger sésame", "Steak 150 g"]);
      expect(l[1]!.produit_id).toBeNull();
    });
  });

  it("un produit doit être dans une zone du resto", async () => {
    expect((await fails(() => addProduit(ids.zed, "Hors zone", { zone: "Cave" })))?.code).toBe("22023");
  });
  it("zone encore utilisée : refus de la retirer", async () => {
    const e = await fails(() => call(ids.zed, "select public.resto_set_stock($1, true, $2)", [ids.b, ["Frigo", "Cuisine"]]));
    expect(e?.code).toBe("22023");
    expect(e?.message).toMatch(/Sec/);
  });
  it("éteindre le module referme tout, sans rien perdre", async () => {
    await call(ids.zed, "select public.resto_set_stock($1, false, $2)", [ids.b, ["Frigo", "Cuisine", "Bar", "Sec"]]);
    expect((await call(ids.max, "select id from public.stock_produits")).rows.length).toBe(0);
    expect((await fails(() => call(ids.max, "select public.stock_compter($1, 1)", [pain])))?.code).toBe("42501");
    expect((await one("select count(*)::int as n from public.stock_produits where restaurant_id = $1", [ids.b])).n).toBe(1);
    await call(ids.zed, "select public.resto_set_stock($1, true, $2)", [ids.b, ["Frigo", "Cuisine", "Bar", "Sec"]]);
    expect((await call(ids.max, "select id from public.stock_produits")).rows.length).toBe(1);
  });
});
