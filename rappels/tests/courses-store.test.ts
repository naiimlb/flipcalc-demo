// Le magasin de données de Courses : copie locale, gestes immédiats, envoi sans clignotement, hors ligne, fin des courses en file.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Ligne } from "../src/lib/courses";
import type { CAction } from "../src/lib/courses-offline";

const mem = () => {
  const data = new Map<string, string>();
  return { data, get length() { return data.size; }, key: (i: number) => [...data.keys()][i] ?? null, getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };
};
const net = { down: false, appliquer: [] as CAction[][], terminer: [] as string[], serveur: [] as Ligne[], gate: null as null | Promise<void> };
vi.mock("../src/lib/courses-data", () => {
  const reseau = () => new Error("Pas de réseau : réessaie dans un instant.");
  return {
    estReseau: (e: unknown) => e instanceof Error && /réseau/i.test(e.message),
    fetchCoursesInfo: async () => { if (net.down) throw reseau(); return { actif: true, responsable: false }; },
    listMagasins: async () => { if (net.down) throw reseau(); return [{ id: "m1", nom: "Salamarket", ordre: 1, rayons: [], fournisseurId: null, archive: false }]; },
    listLignes: async () => { if (net.down) throw reseau(); return net.serveur.map((l) => ({ ...l })); },
    listArticles: async () => [],
    listRecents: async () => [{ nom: "Citrons", unite: "kg", rayon: "Fruits et légumes", magasinId: "m1" }],
    appliquerActions: async (lot: CAction[]) => { if (net.gate) await net.gate; if (net.down) throw reseau(); net.appliquer.push(lot); return lot.map((a) => a.id); },
    terminerCourses: async (_m: string, cle: string) => { if (net.down) throw reseau(); net.terminer.push(cle); return "sortie-1"; },
  };
});
vi.mock("../src/lib/store", () => ({ useAppState: () => null }));

import { __bind, __persist, __reset, __view, enqueue, noterRecent, supprimerAvecAnnulation, terminer, sync } from "../src/lib/courses-store";

const ligne = (id: string, over: Partial<Ligne> = {}): Ligne => ({
  id, magasinId: "m1", nom: id, qte: 1, unite: "kg", rayon: "Autre", note: null, statut: "a_acheter", qteAchetee: null, prixConstate: null,
  remplacePar: null, reporte: false, motif: null, source: "manuelle", createdAt: "2026-12-20T10:00:00Z", photoPath: null, ...over,
});
const act = (n: number, t: string, l: string, extra: object = {}) => ({ id: `a${n}`, at: "2026-12-20T10:00:00Z", t, ligne: l, ...extra }) as CAction;
const wait = (ms = 0) => new Promise((r) => setTimeout(r, ms));
let store: ReturnType<typeof mem>;

beforeEach(() => {
  __reset();
  net.down = false; net.appliquer = []; net.terminer = []; net.serveur = [ligne("x"), ligne("y")]; net.gate = null;
  store = mem();
  vi.stubGlobal("localStorage", store);
});

describe("ouverture", () => {
  it("s'ouvre tout de suite avec la copie du téléphone, même sans réseau, et sans dire « non ouvert »", async () => {
    store.setItem("hb-courses:u1:r1:cache", JSON.stringify({ info: { actif: true, responsable: false }, magasins: [{ id: "m1", nom: "Metro", ordre: 1, rayons: [], fournisseurId: null, archive: false }], lignes: [ligne("x")], articles: [], recents: [], at: "x" }));
    net.down = true;
    __bind("u1", "r1");
    const v = __view();
    expect(v.info).toEqual({ actif: true, responsable: false });
    expect(v.magasins?.[0]?.nom).toBe("Metro");
    expect(v.lignes?.map((l) => l.id)).toEqual(["x"]);
    await wait(5);
    expect(__view().horsLigne).toBe(true);
    expect(__view().info?.actif).toBe(true); // l'échec réseau ne change rien à l'accès connu
  });
  it("première ouverture sans réseau et sans copie : on le dit (jamais d'écran vide), puis tout se remet à jour au retour du réseau", async () => {
    net.down = true;
    __bind("u1", "r1");
    await wait(10);
    expect(__view().info).toEqual({ actif: false, responsable: false, hors: true });
    expect(JSON.parse(store.getItem("hb-courses:u1:r1:cache") ?? "{}").info ?? null).toBeNull(); // jamais gardé comme « vrai »
    net.down = false;
    await sync();
    await wait(10);
    expect(__view().info).toEqual({ actif: true, responsable: false });
    expect(__view().lignes?.map((l) => l.id)).toEqual(["x", "y"]);
  });

  it("première ouverture : la lecture du serveur remplit la copie", async () => {
    __bind("u1", "r1");
    await wait(10);
    expect(__view().lignes?.map((l) => l.id)).toEqual(["x", "y"]);
    expect(__view().recents[0]?.nom).toBe("Citrons");
    __persist();
    expect(JSON.parse(store.getItem("hb-courses:u1:r1:cache")!).lignes).toHaveLength(2);
  });
});

describe("gestes", () => {
  it("un geste s'affiche tout de suite, part en arrière-plan, et le produit ne clignote jamais", async () => {
    __bind("u1", "r1");
    await wait(10);
    let gate!: () => void;
    net.gate = new Promise<void>((r) => { gate = r; });
    const vus: string[] = [];
    enqueue(act(1, "achete", "x"));
    vus.push(__view().lignes!.find((l) => l.id === "x")!.statut);
    expect(__view().enAttente).toBe(1);
    gate();
    await wait(10);
    vus.push(__view().lignes!.find((l) => l.id === "x")!.statut);
    expect(vus).toEqual(["achete", "achete"]);
    expect(__view().enAttente).toBe(0);
    expect(net.appliquer).toHaveLength(1);
    expect(store.getItem("hb-courses:u1:r1:queue")).toBeNull();
  });
  it("sans réseau, les gestes restent en file et partent au retour du réseau, dans l'ordre", async () => {
    __bind("u1", "r1");
    await wait(10);
    net.down = true;
    enqueue(act(1, "achete", "x"));
    enqueue(act(2, "annule", "x"));
    enqueue(act(3, "rupture", "y"));
    await wait(10);
    expect(__view().horsLigne).toBe(true);
    expect(__view().enAttente).toBe(3);
    expect(__view().lignes!.map((l) => l.statut)).toEqual(["a_acheter", "rupture"]);
    expect(JSON.parse(store.getItem("hb-courses:u1:r1:queue")!)).toHaveLength(3);
    net.down = false;
    await sync();
    expect(__view().enAttente).toBe(0);
    expect(net.appliquer.flat().map((a) => a.id)).toEqual(["a1", "a2", "a3"]);
  });
  it("une file laissée sur le téléphone après un redémarrage est reprise puis envoyée (y compris les anciennes files par magasin)", async () => {
    store.setItem("hb-courses:u1:m1:file", JSON.stringify([act(9, "achete", "x")]));
    store.setItem("hb-courses:u1:r1:queue", JSON.stringify([act(8, "rupture", "y")]));
    net.down = true;
    __bind("u1", "r1");
    expect(__view().enAttente).toBe(2);
    expect(store.getItem("hb-courses:u1:m1:file")).toBeNull();
    await wait(10);
    net.down = false;
    await sync();
    expect(net.appliquer.flat().map((a) => a.id).sort()).toEqual(["a8", "a9"]);
    expect(__view().enAttente).toBe(0);
  });
  it("une lecture qui a croisé un envoi ne remet pas un produit coché à « à acheter »", async () => {
    __bind("u1", "r1");
    await wait(10);
    enqueue(act(1, "achete", "x"));
    await wait(10);
    net.serveur = [ligne("x"), ligne("y")]; // la lecture arrive en retard : le serveur n'a pas encore l'achat dans cette réponse
    expect(__view().lignes!.find((l) => l.id === "x")!.statut).toBe("achete");
  });
  it("ajout, modification : appliqués tout de suite ; suppression avec « Annuler »", async () => {
    vi.useFakeTimers();
    try {
      __bind("u1", "r1");
      await vi.advanceTimersByTimeAsync(10);
      enqueue({ id: "n1", at: "2026-12-20T10:00:00Z", t: "ajout", ligne: "z", magasin: "m1", nom: "Persil", qte: 2, unite: "botte", rayon: "Fruits et légumes", source: "manuelle" });
      enqueue(act(2, "modifie", "x", { nom: "Tomates", qte: 3, unite: "kg", rayon: "Fruits et légumes", note: null }));
      expect(__view().lignes!.find((l) => l.id === "z")).toMatchObject({ nom: "Persil", source: "manuelle" });
      expect(__view().lignes!.find((l) => l.id === "x")).toMatchObject({ nom: "Tomates", qte: 3 });
      const annuler = supprimerAvecAnnulation("y", (id) => act(3, "supprime", id));
      expect(__view().lignes!.some((l) => l.id === "y")).toBe(false);
      annuler();
      expect(__view().lignes!.some((l) => l.id === "y")).toBe(true);
      supprimerAvecAnnulation("y", (id) => act(4, "supprime", id));
      await vi.advanceTimersByTimeAsync(6100);
      expect(net.appliquer.flat().some((a) => a.id === "a4")).toBe(true);
      expect(__view().lignes!.some((l) => l.id === "y")).toBe(false);
      expect(net.appliquer.flat().some((a) => a.id === "a3")).toBe(false); // la suppression annulée n'est jamais partie
    } finally { vi.useRealTimers(); }
  });
  it("un produit tout juste ajouté devient « récent » sans attendre le réseau", async () => {
    __bind("u1", "r1");
    await wait(10);
    noterRecent({ nom: "Cumin", unite: "sachet", rayon: "Épicerie", magasinId: "m1" });
    expect(__view().recents[0]?.nom).toBe("Cumin");
  });
});

describe("terminer", () => {
  it("avec du réseau : achats envoyés d'abord, puis résumé figé", async () => {
    __bind("u1", "r1");
    await wait(10);
    enqueue(act(1, "achete", "x"));
    const r = await terminer("m1", "cle-1");
    expect(r).toEqual({ id: "sortie-1" });
    expect(net.appliquer.flat().map((a) => a.id)).toEqual(["a1"]);
    expect(net.terminer).toEqual(["cle-1"]);
  });
  it("sans réseau : gardé sur le téléphone, envoyé UNE seule fois au retour du réseau (même si on le demande deux fois)", async () => {
    __bind("u1", "r1");
    await wait(10);
    net.down = true;
    enqueue(act(1, "achete", "x"));
    expect(await terminer("m1", "cle-2")).toEqual({ enFile: true });
    expect(await terminer("m1", "cle-2")).toEqual({ enFile: true });
    expect(JSON.parse(store.getItem("hb-courses:u1:r1:terminer")!)).toHaveLength(1);
    expect(net.terminer).toEqual([]);
    net.down = false;
    await sync();
    expect(net.terminer).toEqual(["cle-2"]);
    expect(net.appliquer.flat().map((a) => a.id)).toEqual(["a1"]); // les achats partent avant la fin
    expect(store.getItem("hb-courses:u1:r1:terminer")).toBeNull();
    await sync();
    expect(net.terminer).toEqual(["cle-2"]);
  });
});
