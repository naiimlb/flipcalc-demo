// Mode magasin : copie locale et file d'actions rejouables (logique pure).
import { describe, expect, it } from "vitest";
import type { Ligne } from "../src/lib/courses";
import { BATCH, appliquerFile, appliquerLocal, ajouterFile, chargerCopie, chargerFile, cleFile, envoyerFile, retirerFile, sauverCopie, type CAction, type KV } from "../src/lib/courses-offline";

const mem = (): KV & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
};
const ligne = (id: string, over: Partial<Ligne> = {}): Ligne => ({
  id, magasinId: "m1", nom: id, qte: 4, unite: "kg", rayon: "Autre", note: null, statut: "a_acheter", qteAchetee: null, prixConstate: null,
  remplacePar: null, reporte: false, motif: null, source: "manuelle", createdAt: "2026-12-20T10:00:00Z", photoPath: null, ...over,
});
const act = (n: number, t: CAction["t"], ligneId: string, extra: object = {}): CAction => ({ id: `a${n}`, at: "2026-12-20T10:00:00Z", t, ligne: ligneId, ...extra }) as CAction;

describe("appliquerLocal", () => {
  it("acheté, partiel, introuvable, rupture, trop cher, remplacé, annulé", () => {
    const l = [ligne("x")];
    expect(appliquerLocal(l, act(1, "achete", "x"))[0]).toMatchObject({ statut: "achete", qteAchetee: 4 });
    expect(appliquerLocal(l, act(1, "partiel", "x", { qte: 1.5 }))[0]).toMatchObject({ statut: "partiel", qteAchetee: 1.5, motif: "partiel" });
    expect(appliquerLocal(l, act(1, "partiel", "x", { qte: 4 }))[0]).toMatchObject({ statut: "achete", qteAchetee: 4 });
    expect(appliquerLocal(l, act(1, "introuvable", "x"))[0]).toMatchObject({ statut: "introuvable", motif: "introuvable", qteAchetee: 0 });
    expect(appliquerLocal(l, act(1, "rupture", "x"))[0]).toMatchObject({ statut: "rupture" });
    expect(appliquerLocal(l, act(1, "trop_cher", "x", { prix: 3.2 }))[0]).toMatchObject({ statut: "trop_cher", prixConstate: 3.2 });
    // le prix payé est privé : il part au serveur mais ne change pas la liste affichée
    expect(appliquerLocal(l, act(2, "prix", "x", { prix: 9 }))).toEqual(l);
    expect(appliquerLocal(l, act(1, "remplace", "x", { par: "Autre marque" }))[0]).toMatchObject({ statut: "achete", remplacePar: "Autre marque" });
    const done = appliquerLocal(l, act(1, "achete", "x"));
    expect(appliquerLocal(done, act(2, "annule", "x"))[0]).toMatchObject({ statut: "a_acheter", qteAchetee: null });
  });
  it("un oubli ajouté ne l'est qu'une fois ; une action sur un produit absent est sans effet", () => {
    const ajout = act(1, "ajout", "n1", { magasin: "m1", nom: "Cumin", qte: 1, unite: "sachet", rayon: "Épicerie" });
    const once = appliquerLocal([], ajout);
    expect(once).toHaveLength(1);
    expect(appliquerLocal(once, ajout)).toHaveLength(1);
    expect(appliquerLocal([ligne("x")], act(1, "achete", "absent"))).toEqual([ligne("x")]);
  });
  it("applique la file dans l'ordre : le dernier geste gagne", () => {
    const f = [act(1, "achete", "x"), act(2, "annule", "x"), act(3, "rupture", "x")];
    expect(appliquerFile([ligne("x")], f)[0]!.statut).toBe("rupture");
  });
});

describe("file et copie locales", () => {
  it("la file survit à un redémarrage et se vide au fur et à mesure", () => {
    const kv = mem();
    const key = cleFile("u", "m1");
    ajouterFile(kv, key, act(1, "achete", "x"));
    ajouterFile(kv, key, act(2, "rupture", "y"));
    expect(chargerFile(kv, key).map((a) => a.id)).toEqual(["a1", "a2"]);
    expect(retirerFile(kv, key, ["a1"]).map((a) => a.id)).toEqual(["a2"]);
    expect(retirerFile(kv, key, ["a2"])).toEqual([]);
    expect(kv.data.has(key)).toBe(false);
  });
  it("tolère un stockage vide, corrompu ou refusé", () => {
    const kv = mem();
    kv.setItem("k", "{pas du json");
    expect(chargerFile(kv, "k")).toEqual([]);
    expect(chargerCopie(kv, "k")).toBeNull();
    const plein: KV = { getItem: () => null, setItem: () => { throw new Error("quota"); }, removeItem: () => undefined };
    expect(() => ajouterFile(plein, "k", act(1, "achete", "x"))).not.toThrow();
    expect(sauverCopie(plein, "k", [])).toBe(false);
  });
  it("garde la copie de la liste avec sa date", () => {
    const kv = mem();
    sauverCopie(kv, "c", [ligne("x")], new Date("2026-12-20T12:00:00Z"));
    expect(chargerCopie(kv, "c")).toMatchObject({ at: "2026-12-20T12:00:00.000Z", lignes: [{ id: "x" }] });
  });
});

describe("envoyerFile", () => {
  const file = (n: number) => Array.from({ length: n }, (_, i) => act(i, "achete", `l${i}`));
  it("envoie par lots dans l'ordre et vide la file", async () => {
    const lots: string[][] = [];
    const r = await envoyerFile(file(BATCH + 5), async (lot) => { lots.push(lot.map((a) => a.id)); return lot.map((a) => a.id); });
    expect(r).toEqual({ restantes: [], echec: null });
    expect(lots.map((l) => l.length)).toEqual([BATCH, 5]);
    expect(lots[0]![0]).toBe("a0");
  });
  it("réseau coupé en plein envoi : ce qui n'est pas confirmé reste, dans le même ordre", async () => {
    let n = 0;
    const done: string[] = [];
    const r = await envoyerFile(file(BATCH * 2), async (lot) => { if (n++ === 1) throw new Error("Failed to fetch"); return lot.map((a) => a.id); }, (ids) => done.push(...ids));
    expect(r.echec?.message).toBe("Failed to fetch");
    expect(done).toHaveLength(BATCH);
    expect(r.restantes).toHaveLength(BATCH);
    expect(r.restantes[0]!.id).toBe(`a${BATCH}`);
  });
  it("une action non confirmée reste en file ; aucune confirmation = arrêt (pas de boucle infinie)", async () => {
    const r = await envoyerFile(file(3), async () => []);
    expect(r.restantes).toHaveLength(3);
    expect(r.echec).not.toBeNull();
    const r2 = await envoyerFile(file(3), async (lot) => [lot[0]!.id]);
    expect(r2.restantes).toHaveLength(0);
  });
  it("renvoyer la même action après un échec ne change rien côté affichage (idempotent)", () => {
    const f = [act(1, "achete", "x")];
    expect(appliquerFile(appliquerFile([ligne("x")], f), f)).toEqual(appliquerFile([ligne("x")], f));
  });
});
