// Étape 7 : installation par resto (adresse, nom, icône, écrans de lancement, notifications).
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import vm from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { parseBrand } from "@/lib/brand";
import { safePath, safeNext } from "@/lib/redirect";
import { ICON_NAMES, RESTO_COOKIE, isIconName, isSlug, restoPaths, slugOr } from "@/lib/resto-slug";
import { restoMetadata } from "@/lib/resto-metadata";
import { solidPng, hexToRgb } from "@/lib/solid-png";
import { STARTUP_MODELS, isLaunchName, launchName, startupImagesFor } from "@/lib/startup-images";
import { installLink, inviteLink } from "@/lib/team-admin";
import { decorate, type Target } from "@/server/push-tick";
import { createTickDb } from "@/server/tick-db";

describe("adresse courte d'un resto", () => {
  it("accepte seulement lettres minuscules, chiffres et tirets (2 à 40)", () => {
    for (const ok of ["hb", "chez-lea", "resto-2"]) expect(isSlug(ok)).toBe(true);
    for (const bad of ["", "a", "Chez Léa", "../etc", "a/b", "x".repeat(41), "A-b", null, undefined, 4]) expect(isSlug(bad)).toBe(false);
    expect(slugOr("chez-lea")).toBe("chez-lea");
    expect(slugOr("<script>")).toBeUndefined();
    expect(RESTO_COOKIE).toBe("hb-resto");
  });
  it("les adresses du resto", () => {
    const p = restoPaths("chez-lea");
    expect(p).toMatchObject({ page: "/r/chez-lea", start: "/r/chez-lea/app", manifest: "/r/chez-lea/manifest.webmanifest" });
    expect(p.icon("192")).toBe("/r/chez-lea/icon/192");
    expect(ICON_NAMES.every(isIconName)).toBe(true);
    expect(isIconName("../x")).toBe(false);
  });
  it("lien d'invitation = page du resto avec le code ; lien d'installation = page du resto", () => {
    expect(inviteLink("abcd-efgh", "https://x.app", "chez-lea")).toBe("https://x.app/r/chez-lea?code=ABCDEFGH");
    expect(inviteLink("abcd-efgh", "https://x.app")).toBe("https://x.app/inscription?code=ABCDEFGH"); // fiche sans adresse : ancien lien
    expect(installLink("chez-lea", "https://x.app")).toBe("https://x.app/r/chez-lea");
  });
});

describe("redirection de l'adresse de démarrage", () => {
  it("accepte un chemin de l'app (même l'inscription) mais jamais un autre site", () => {
    expect(safePath("/inscription?code=ABCDEFGH")).toBe("/inscription?code=ABCDEFGH");
    expect(safePath("/connexion")).toBe("/connexion");
    for (const bad of ["https://evil.example", "//evil.example", "/\\evil", "evil", "", null, undefined]) expect(safePath(bad)).toBeNull();
    expect(safeNext("/inscription")).toBeNull(); // « après connexion » reste prudent
  });
});

describe("écran de lancement aux couleurs du resto", () => {
  it("PNG uni valide, à la taille et à la couleur demandées", () => {
    const png = solidPng(8, 4, "#112233");
    expect(png.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([8, 4]);
    // décompresse les pixels : 4 lignes de « filtre 0 + 8 × RVB »
    const idat = png.indexOf("IDAT");
    const len = png.readUInt32BE(idat - 4);
    const raw = inflateSync(png.subarray(idat + 4, idat + 4 + len));
    expect(raw).toHaveLength(4 * (1 + 8 * 3));
    expect([...raw.subarray(1, 4)]).toEqual([0x11, 0x22, 0x33]);
    expect(hexToRgb("zz")).toEqual([0xff, 0x1f, 0x6e]); // couleur invalide : rose par défaut, jamais d'erreur
  });
  it("seules les tailles des modèles connus sont acceptées", () => {
    expect(isLaunchName(launchName(STARTUP_MODELS[0]!))).toBe(true);
    for (const bad of ["launch-1x1.png", "../x.png", "launch-1179x2556.png.exe"]) expect(isLaunchName(bad)).toBe(false);
    const imgs = startupImagesFor((f) => `/r/chez-lea/splash/${f}`);
    expect(imgs).toHaveLength(STARTUP_MODELS.length);
    expect(imgs[0]!.url).toMatch(/^\/r\/chez-lea\/splash\/launch-\d+x\d+\.png$/);
  });
});

describe("métadonnées de la page d'un resto", () => {
  it("nom, manifeste, icône et écrans de lancement propres au resto", () => {
    const brand = parseBrand({ slug: "chez-lea", nom: "Chez Léa", sigle: "CL", couleurs: { primary: "#1d9bf0" } });
    const m = restoMetadata({ ...brand, slug: "chez-lea" });
    expect(m.manifest).toBe("/r/chez-lea/manifest.webmanifest");
    expect(m.applicationName).toBe("Chez Léa");
    expect(m.appleWebApp).toMatchObject({ title: "Chez Léa", capable: true });
    expect(JSON.stringify(m.icons)).toContain("/r/chez-lea/icon/apple-touch");
    expect(JSON.stringify(m.appleWebApp)).toContain("/r/chez-lea/splash/launch-");
    expect(JSON.stringify(m)).not.toMatch(/#HB|hb-rappels|Hashtag/i); // rien de #hb dans la page d'un autre resto
  });
});

describe("notifications aux couleurs du resto", () => {
  const msg = { title: "⏰ Vérifier le fond", body: "12h00 · Caisse", tag: "t", url: "/" };
  it("sans fiche connue : message inchangé", () => {
    expect(decorate(msg, undefined)).toEqual(msg);
  });
  it("un seul resto : son icône, texte inchangé", () => {
    const r = decorate(msg, { slug: "chez-lea", nom: "Chez Léa", multi: false });
    expect(r).toEqual({ ...msg, icon: "/r/chez-lea/icon/192", badge: "/r/chez-lea/icon/32" });
  });
  it("plusieurs restos : le nom du resto devant le texte", () => {
    const r = decorate(msg, { slug: "chez-lea", nom: "Chez Léa", multi: true });
    expect(r.body).toBe("Chez Léa · 12h00 · Caisse");
    expect(decorate({ ...msg, body: "" }, { slug: "chez-lea", nom: "Chez Léa", multi: true }).body).toBe("Chez Léa");
  });
  it("le planificateur lit nom, adresse et nombre de restos de chaque personne", async () => {
    const data = {
      handover: 1110,
      restaurants: [{ id: "hb", slug: "hb", nom: "Hashtag Bangers", handover: 1110 }, { id: "b", slug: "chez-lea", nom: "Chez Léa", handover: 1080 }],
      subs: [{ user_id: "lea", endpoint: "e1", p256dh: "k", auth_key: "a" }, { user_id: "max", endpoint: "e2", p256dh: "k", auth_key: "a" }],
      settings: [
        { user_id: "lea", restaurant_id: "b", nb_restos: 2, notify: true, schedule: "JJJJJJJ", handover_min: 1080, bilan_lead_min: 15, plan_days: {} },
        { user_id: "max", restaurant_id: "hb", nb_restos: 1, notify: true, schedule: "JJJJJJJ", handover_min: 1110, bilan_lead_min: 15, plan_days: {} },
      ],
      tasks: [], done: [], claims: [], outcomes: [], transfers_in: [],
    };
    const db = createTickDb({ rpc: async (fn: string) => ({ data: fn === "push_tick_data" ? data : null, error: null }) } as never, "s");
    const targets = await db.loadTargets(["2026-11-23"]);
    const pick = (id: string): Target["resto"] => targets.find((t) => t.userId === id)!.resto;
    expect(pick("lea")).toEqual({ slug: "chez-lea", nom: "Chez Léa", multi: true });
    expect(pick("max")).toEqual({ slug: "hb", nom: "Hashtag Bangers", multi: false });
  });
  it("ancienne base (sans adresse) : aucune décoration, aucune erreur", async () => {
    const data = { handover: 1110, restaurants: [{ id: "hb", handover: 1110 }], subs: [{ user_id: "a", endpoint: "e", p256dh: "k", auth_key: "a" }], settings: [{ user_id: "a", restaurant_id: "hb", notify: true, schedule: null, handover_min: 1110, plan_days: {} }], tasks: [], done: [] };
    const db = createTickDb({ rpc: async (fn: string) => ({ data: fn === "push_tick_data" ? data : null, error: null }) } as never, "s");
    expect((await db.loadTargets(["2026-11-23"]))[0]!.resto).toBeUndefined();
  });
});

describe("service worker : icône de la notification", () => {
  function shown(payload: unknown) {
    const handlers: Record<string, (e: unknown) => void> = {};
    const options: Record<string, unknown>[] = [];
    const self = {
      location: { hostname: "x.app", origin: "https://x.app" },
      addEventListener: (n: string, h: (e: unknown) => void) => (handlers[n] = h),
      skipWaiting: () => undefined,
      clients: {},
      registration: { showNotification: async (_t: string, o: Record<string, unknown>) => void options.push(o) },
    };
    vm.runInNewContext(readFileSync("public/sw.js", "utf8"), { self, URL, caches: {}, fetch: vi.fn() });
    handlers.push!({ data: { json: () => payload, text: () => "" }, waitUntil: () => undefined });
    return options[0]!;
  }
  it("utilise l'icône du resto reçue", () => {
    const o = shown({ title: "T", body: "B", icon: "/r/chez-lea/icon/192", badge: "/r/chez-lea/icon/32" });
    expect([o.icon, o.badge]).toEqual(["/r/chez-lea/icon/192", "/r/chez-lea/icon/32"]);
  });
  it("sans icône, ou avec une adresse étrangère : icône par défaut", () => {
    expect(shown({ title: "T" }).icon).toBe("/icons/neutral/icon-192.png");
    expect(shown({ title: "T", icon: "https://evil.example/x.png", badge: "/r/../x" })).toMatchObject({ icon: "/icons/neutral/icon-192.png", badge: "/icons/neutral/favicon-32.png" });
  });
});
