// Entrée du super admin (étape 12) : la logique de la route, sans réseau. Le code est vérifié par la base (tests/super-admin.test.ts) ;
// ici on prouve ce que fait le serveur autour : origine, taille, secret, empreinte, session, et surtout ce qui ne sort jamais.
import { describe, expect, it } from "vitest";
import { CODE_MAX, clientIp, entrer, fingerprint, minutesLeft, sameOrigin, type GateDeps, type GateRequest } from "@/server/super-gate";

const SECRET = "secret-de-test";
const HOST = "hb-rappels.vercel.app";
const req = (over: Partial<GateRequest> = {}): GateRequest => ({ origin: `https://${HOST}`, host: HOST, ip: "203.0.113.7", body: { code: "abcd" }, ...over });

function deps(over: Partial<GateDeps> = {}) {
  const calls = { entree: [] as unknown[][], signIn: 0, ouvrir: 0, signOut: 0 };
  const d: GateDeps = {
    secret: SECRET,
    now: () => Date.parse("2026-12-11T10:00:00Z"),
    async entree(...a) {
      calls.entree.push(a);
      return { ok: true, email: "super-aaaa@admin.invalid", password: "mot-de-passe-unique", ticket: "ticket-secret" };
    },
    async signIn() {
      calls.signIn++;
      return true;
    },
    async ouvrir() {
      calls.ouvrir++;
      return true;
    },
    async signOut() {
      calls.signOut++;
    },
    ...over,
  };
  return { d, calls };
}

describe("entrée du super admin : la route", () => {
  it("bon code : session ouverte puis enregistrée, et la réponse ne contient rien d'autre que « ok »", async () => {
    const { d, calls } = deps();
    const r = await entrer(req(), d);
    expect(r).toEqual({ status: 200, body: { ok: true } });
    expect(calls).toMatchObject({ signIn: 1, ouvrir: 1, signOut: 0 });
    const out = JSON.stringify(r);
    for (const secret of ["mot-de-passe-unique", "ticket-secret", "super-aaaa", "admin.invalid", SECRET, "203.0.113.7"]) expect(out).not.toContain(secret);
  });

  it("la base reçoit le code, le secret partagé et une empreinte : jamais l'adresse", async () => {
    const { d, calls } = deps();
    await entrer(req(), d);
    const [secret, code, empreinte] = calls.entree[0] as string[];
    expect(secret).toBe(SECRET);
    expect(code).toBe("abcd");
    expect(empreinte).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(calls.entree)).not.toContain("203.0.113.7");
  });

  it("l'empreinte est stable pour un appareil, différente d'un appareil à l'autre et d'un secret à l'autre", () => {
    expect(fingerprint(SECRET, "1.2.3.4")).toBe(fingerprint(SECRET, "1.2.3.4"));
    expect(fingerprint(SECRET, "1.2.3.4")).not.toBe(fingerprint(SECRET, "1.2.3.5"));
    expect(fingerprint(SECRET, "1.2.3.4")).not.toBe(fingerprint("autre", "1.2.3.4"));
    expect(fingerprint(SECRET, null)).toMatch(/^[0-9a-f]{64}$/);
  });

  it("mauvais code : message court avec les essais restants, aucune session ouverte", async () => {
    const { d, calls } = deps({ entree: async () => ({ ok: false, raison: "code", restants: 3 }) });
    expect(await entrer(req(), d)).toEqual({ status: 401, body: { ok: false, message: "Code incorrect. Encore 3 essais.", restants: 3 } });
    const { d: d1 } = deps({ entree: async () => ({ ok: false, raison: "code", restants: 1 }) });
    expect((await entrer(req(), d1)).body).toMatchObject({ message: "Code incorrect. Encore 1 essai." });
    expect(calls).toMatchObject({ signIn: 0, ouvrir: 0 });
  });

  it("blocage : message avec les minutes restantes (au moins 1)", async () => {
    const { d } = deps({ entree: async () => ({ ok: false, raison: "bloque", jusqu_a: "2026-12-11T10:14:10Z" }) });
    const r = await entrer(req(), d);
    expect(r.status).toBe(429);
    expect(r.body).toMatchObject({ ok: false, message: "Trop d'essais. Réessaie dans 15 min." });
    expect(minutesLeft("2026-12-11T10:00:05Z", Date.parse("2026-12-11T10:00:00Z"))).toBe(1);
    expect(minutesLeft(undefined, 0)).toBe(15);
  });

  it("secret serveur manquant : refus sans détail, la base n'est même pas appelée", async () => {
    const { d, calls } = deps({ secret: undefined });
    const r = await entrer(req(), d);
    expect(r).toEqual({ status: 503, body: { ok: false, message: "Entrée indisponible pour le moment." } });
    expect(calls.entree).toHaveLength(0);
    expect(JSON.stringify(r)).not.toMatch(/SUPER_GATE|secret|variable/i);
  });

  it("autre site, origine absente ou fausse : refusé avant toute vérification", async () => {
    const { d, calls } = deps();
    for (const over of [{ origin: "https://pirate.example" }, { origin: null }, { origin: "n'importe quoi" }, { host: null }]) {
      expect((await entrer(req(over), d)).status).toBe(403);
    }
    expect(calls.entree).toHaveLength(0);
    expect(sameOrigin(`https://${HOST}`, HOST)).toBe(true);
    expect(sameOrigin(`https://${HOST}.pirate.example`, HOST)).toBe(false);
  });

  it("code absent, vide, trop long ou pas du texte : refusé sans appeler la base", async () => {
    const { d, calls } = deps();
    for (const body of [null, {}, { code: "" }, { code: 12345 }, { code: ["a"] }, { code: "x".repeat(CODE_MAX + 1) }, "texte"]) {
      expect((await entrer(req({ body }), d)).status).toBe(400);
    }
    expect(calls.entree).toHaveLength(0);
    expect((await entrer(req({ body: { code: "x".repeat(CODE_MAX) } }), d)).status).toBe(200);
  });

  it("la base répond mal ou ne répond pas : message neutre, pas de session", async () => {
    const { d, calls } = deps({ entree: async () => { throw new Error("connexion refusée par db.interne.supabase.co"); } });
    const r = await entrer(req(), d);
    expect(r).toEqual({ status: 500, body: { ok: false, message: "Impossible pour le moment. Réessaie." } });
    expect(JSON.stringify(r)).not.toContain("supabase");
    expect(calls.signIn).toBe(0);
  });

  it("code bon mais connexion impossible : on referme tout, aucun pouvoir", async () => {
    const { d, calls } = deps({ signIn: async () => false });
    expect((await entrer(req(), d)).status).toBe(500);
    expect(calls).toMatchObject({ ouvrir: 0, signOut: 1 });
  });

  it("ticket refusé (session non enregistrée) : déconnexion et erreur", async () => {
    const { d, calls } = deps({ ouvrir: async () => false });
    const r = await entrer(req(), d);
    expect(r.status).toBe(500);
    expect(r.body).toEqual({ ok: false, message: "Impossible pour le moment. Réessaie." });
    expect(calls.signOut).toBe(1);
  });

  it("code non encore posé : indisponible", async () => {
    const { d } = deps({ entree: async () => ({ ok: false, raison: "indisponible" }) });
    expect((await entrer(req(), d)).status).toBe(503);
  });

  it("l'adresse vient de l'en-tête de Vercel, première valeur seulement", () => {
    const h = (o: Record<string, string>) => ({ get: (n: string) => o[n] ?? null });
    expect(clientIp(h({ "x-vercel-forwarded-for": "1.1.1.1, 2.2.2.2", "x-forwarded-for": "9.9.9.9" }))).toBe("1.1.1.1");
    expect(clientIp(h({ "x-forwarded-for": " 3.3.3.3 , 4.4.4.4" }))).toBe("3.3.3.3");
    expect(clientIp(h({}))).toBeNull();
  });
});
