// Marque d'un resto : lue depuis la fiche en base, validée, complétée, lisible ; fonction publique sans fuite.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { accentOf, brandCssVars, contrast, deriveAccent, SURFACES, DEFAULT_COLORS, deriveColors, FALLBACK_BRAND, parseBrand, readBrand, safeLogoUrl, serializeBrand, splashSigleSize, BRAND_GATE_SCRIPT } from "@/lib/brand";

const HB_COLORS = { primary: "#ff1f6e", primaryDeep: "#c80a4e", primarySoft: "#ffe3ee", ink: "#141414", mute: "#62626b", line: "#f0dde5", canvas: "#fff8fb" };
const HB_ROW = { slug: "hb", nom: "Hashtag Bangers", sigle: "#HB", logo_url: null, couleurs: { primary: "#ff1f6e", primaryDeep: "#c80a4e", primarySoft: "#ffe3ee", ink: "#141414", mute: "#62626b", line: "#f0dde5", canvas: "#fff8fb" } };

describe("marque de #hb : exactement les couleurs et le nom d'avant", () => {
  it("la fiche #hb redonne la palette rose et blanc, sans aucune retouche", () => {
    const b = parseBrand(HB_ROW);
    expect(b).toEqual({ slug: "hb", nom: "Hashtag Bangers", sigle: "#HB", logoUrl: null, colors: HB_COLORS });
    expect(brandCssVars(b)).toEqual({ "--color-accent": "#e21b61", "--color-on-accent": "#ffffff", "--color-accent-ink-dark": "#ff317a", "--color-accent-ink-light": "#c71956", "--color-pink": "#ff1f6e", "--color-pink-deep": "#c80a4e", "--color-pink-soft": "#ffe3ee", "--color-ink": "#141414", "--color-mute": "#62626b", "--color-line": "#f0dde5", "--color-canvas": "#fff8fb" });
  });
});

describe("un autre resto : palette complétée, texte toujours lisible", () => {
  it("une seule couleur suffit : le reste est calculé", () => {
    const c = deriveColors({ primary: "#1f6eff" });
    expect(c.primary).toBe("#1f6eff");
    expect(contrast(c.primaryDeep, "#ffffff")).toBeGreaterThanOrEqual(4.5);
    for (const k of ["primaryDeep", "primarySoft", "line", "canvas"] as const) expect(c[k]).toMatch(/^#[0-9a-f]{6}$/);
    expect(c.canvas).not.toBe(DEFAULT_COLORS.canvas); // clair, teinté de bleu : pas le gris neutre
    expect(c.ink).toBe(DEFAULT_COLORS.ink);
  });
  it("une couleur trop claire pour du texte blanc est assombrie automatiquement", () => {
    const light = deriveColors({ primary: "#ffee00" });
    expect(contrast(light.primary, "#ffffff")).toBeGreaterThanOrEqual(3);
    expect(contrast(deriveColors({ primary: "#ffffff" }).primary, "#ffffff")).toBeGreaterThanOrEqual(3);
  });
  it("couleurs invalides ou dangereuses : ignorées (jamais de CSS injecté)", () => {
    const c = deriveColors({ primary: "red", primaryDeep: "url(javascript:alert(1))", ink: "#12345", mute: 42, canvas: "#FFF" });
    expect(c).toEqual(DEFAULT_COLORS);
    for (const v of Object.values(brandCssVars(parseBrand({ nom: "X", couleurs: { primary: "#abc;background:red" } })))) expect(v).toMatch(/^#[0-9a-f]{6}$/);
  });
  it("nom et sigle : nettoyés, bornés, sigle déduit du nom s'il manque", () => {
    expect(parseBrand({ nom: "  Le B  ", sigle: "  B " })).toMatchObject({ nom: "Le B", sigle: "B" });
    expect(parseBrand({ nom: "Chez Zed" }).sigle).toBe("C");
    expect(parseBrand({ nom: "x".repeat(200), sigle: "ABCDEFGHIJ" })).toMatchObject({ nom: "x".repeat(60), sigle: "ABCDEF" });
    expect(parseBrand({ nom: "" })).toMatchObject({ nom: FALLBACK_BRAND.nom });
  });
  it("adresse du logo : https ou chemin du site seulement", () => {
    expect(safeLogoUrl("https://cdn.exemple.fr/logo.png")).toBe("https://cdn.exemple.fr/logo.png");
    expect(safeLogoUrl("/logos/b.png")).toBe("/logos/b.png");
    for (const bad of ["javascript:alert(1)", "data:image/svg+xml;base64,AAAA", "//evil.example/x.png", "http://insecure.example/x.png", "https://a.fr/x y.png", `https://a.fr/"onerror=`, "", null, 12]) expect(safeLogoUrl(bad), String(bad)).toBeNull();
  });
  it("fiche absente ou illisible : marque neutre, jamais d'erreur", () => {
    for (const bad of [null, undefined, "n'importe quoi" as never, 5 as never]) expect(parseBrand(bad)).toEqual(FALLBACK_BRAND);
  });
  it("sigle : plus il est long, plus la taille baisse (l'écran de démarrage ne déborde pas)", () => {
    expect([splashSigleSize("B"), splashSigleSize("#HB"), splashSigleSize("BANGER")]).toEqual([44, 38, 26]);
  });
});

describe("mémoire du téléphone", () => {
  it("la dernière marque est relue à l'identique", () => {
    const b = parseBrand({ slug: "le-b", nom: "Le B", sigle: "B", logo_url: "https://cdn.exemple.fr/b.png", couleurs: { primary: "#1f6eff" } });
    expect(readBrand(serializeBrand(b))).toEqual(b);
  });
  it("données abîmées ou modifiées : ignorées ou nettoyées", () => {
    expect(readBrand(null)).toBeNull();
    expect(readBrand("pas du json")).toBeNull();
    expect(readBrand(JSON.stringify({ v: 2, brand: {} }))).toBeNull();
    const evil = readBrand(JSON.stringify({ v: 1, brand: { nom: "X", sigle: "X", logoUrl: "javascript:alert(1)", colors: { primary: "red" } } }))!;
    expect(evil.logoUrl).toBeNull();
    expect(evil.colors.primary).toBe(DEFAULT_COLORS.primary);
  });
  it("le script de démarrage n'accepte que des couleurs hexadécimales", () => {
    const vars: Record<string, string> = {};
    const store = { getItem: () => JSON.stringify({ v: 1, brand: { nom: "X" }, vars: { "--color-pink": "#112233", "--color-evil": "red;background:url(x)", "--other": "#112233", "--color-line": "expression(1)" } }) };
    const style = { setProperty: (k: string, v: string) => void (vars[k] = v) };
    new Function("localStorage", "document", "window", BRAND_GATE_SCRIPT)(store, { documentElement: { style } }, {});
    expect(vars).toEqual({ "--color-pink": "#112233" });
  });
});

// ---------------------------------------------------------------- fonction SQL publique ---
const STUB = `
  create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}'::jsonb);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create schema vault; create table vault.decrypted_secrets (name text, decrypted_secret text); insert into vault.decrypted_secrets values ('hb_cron_secret', 's');
  create role anon nologin; create role authenticated nologin;
  grant usage on schema public, auth to anon, authenticated; grant execute on function auth.uid() to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
`;
describe("brand_public (sans compte)", () => {
  let db: PGlite;
  const q = (sql: string, p?: unknown[]) => db.query<Record<string, unknown>>(sql, p);
  const asAnon = async <T>(fn: () => Promise<T>) => {
    await db.exec("set role anon;");
    try { return await fn(); } finally { await db.exec("reset role;"); }
  };
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(STUB);
    await db.exec(readFileSync(join(__dirname, "../supabase/schema.sql"), "utf8"));
    await q("insert into public.restaurants (slug, nom, sigle, adresse, couleurs) values ('le-b', 'Le B', 'B', '1 rue Secrète', '{\"primary\": \"#1f6eff\"}')");
    await q("insert into public.restaurants (slug, nom, actif) values ('ferme', 'Fermé', false)");
  });
  it("sans nom de resto : le resto par défaut (#hb), avec ses couleurs", async () => {
    const b = (await asAnon(() => q("select public.brand_public() as b"))).rows[0]!.b;
    expect(parseBrand(b as never)).toEqual(parseBrand(HB_ROW));
  });
  it("par son identifiant court, un autre resto ; casse et espaces ignorés", async () => {
    const b = (await asAnon(() => q("select public.brand_public('  LE-B ') as b"))).rows[0]!.b as Record<string, unknown>;
    expect(b).toMatchObject({ slug: "le-b", nom: "Le B", sigle: "B" });
  });
  it("ne renvoie QUE nom, sigle, logo et couleurs : ni adresse, ni horaires, ni réglages", async () => {
    const b = (await asAnon(() => q("select public.brand_public('le-b') as b"))).rows[0]!.b as Record<string, unknown>;
    expect(Object.keys(b).sort()).toEqual(["couleurs", "logo_url", "nom", "sigle", "slug"]);
    expect(JSON.stringify(b)).not.toContain("Secrète");
  });
  it("resto inconnu ou fermé : rien (jamais la liste des restos)", async () => {
    expect((await asAnon(() => q("select public.brand_public('inconnu') as b"))).rows[0]!.b).toBeNull();
    expect((await asAnon(() => q("select public.brand_public('ferme') as b"))).rows[0]!.b).toBeNull();
  });
  it("la table des restos reste illisible sans compte", async () => {
    await expect(asAnon(() => q("select * from public.restaurants"))).rejects.toBeTruthy();
  });
  it("la migration se rejoue sans erreur", async () => {
    const sql = readFileSync(join(__dirname, "../supabase/migrations/2026-12-10_marque.sql"), "utf8");
    await db.exec(sql);
    await db.exec(sql);
    expect(sql).not.toMatch(/\b(delete|drop|truncate|update|insert)\b/i);
  });
});


describe("accent du nouveau thème : lisible quelle que soit la couleur choisie, en sombre comme en clair", () => {
  const CHOIX = ["#ff1f6e", "#ffee00", "#ffffff", "#000000", "#1f6eff", "#00e676", "#ff9100", "#7c4dff", "#808080", "#0a0a2a", "#c0ffee"];
  it.each(CHOIX)("couleur %s : texte du bouton ≥ 4,5:1 ; petit texte ≥ 4,5:1 sur toutes les surfaces des deux thèmes", (hex) => {
    const a = deriveAccent(hex);
    expect(contrast(a.on, a.fill), "texte sur le bouton").toBeGreaterThanOrEqual(4.5);
    for (const s of Object.values(SURFACES.dark)) expect(contrast(a.inkDark, s), `texte accent sur ${s} (sombre)`).toBeGreaterThanOrEqual(4.5);
    for (const s of Object.values(SURFACES.light)) expect(contrast(a.inkLight, s), `texte accent sur ${s} (clair)`).toBeGreaterThanOrEqual(4.5);
  });
  it("le rose de #hb reste du rose (juste assez foncé pour le texte blanc) ; une couleur claire garde sa teinte avec un texte foncé", () => {
    expect(deriveAccent("#ff1f6e").fill).toBe("#e21b61");
    expect(deriveAccent("#ffee00")).toMatchObject({ fill: "#ffee00", on: "#101113" });
  });
  it("la couleur choisie par le resto (même assombrie pour l'ancien thème) sert de base à l'accent", () => {
    const b = parseBrand({ nom: "Jaune", couleurs: { primary: "#ffee00" } });
    expect(b.colors.base).toBe("#ffee00");
    expect(accentOf(b).fill).toBe("#ffee00");
    expect(readBrand(serializeBrand(b))?.colors.base).toBe("#ffee00"); // la mémoire du téléphone la garde
    expect(parseBrand(HB_ROW).colors.base).toBeUndefined();
  });
  it("accent invalide : retombe sur la couleur neutre par défaut, jamais de CSS injecté", () => {
    expect(deriveAccent("red")).toEqual(deriveAccent(DEFAULT_COLORS.primary));
    for (const v of Object.values(brandCssVars(parseBrand({ nom: "X", couleurs: { primary: "#abc;background:red" } })))) expect(v).toMatch(/^#[0-9a-f]{6}$/);
  });
});
