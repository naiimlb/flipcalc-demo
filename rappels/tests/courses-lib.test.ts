import { describe, expect, it } from "vitest";
import { buildRapport, journalTexte, MAGASINS_PAR_DEFAUT, cleanMagasinNom, deplacer, grouperParRayon, normNom, parseNombre, progression, suggestions, triMagasins, validateLigne, validateMagasinNom, type Article } from "../src/lib/courses";

describe("magasins (logique pure)", () => {
  it("les 4 magasins de départ", () => {
    expect([...MAGASINS_PAR_DEFAUT]).toEqual(["Salamarket", "Inter resto", "Metro", "Candy Market"]);
  });
  it("nettoie le nom comme la base", () => {
    expect(cleanMagasinNom("  Candy   Market ")).toBe("Candy Market");
    expect(cleanMagasinNom("x".repeat(60))).toHaveLength(40);
  });
  it("refuse un nom vide ou déjà pris (sans tenir compte de la casse)", () => {
    expect(validateMagasinNom("   ", [])).toMatch(/nom/i);
    expect(validateMagasinNom("metro", [{ nom: "Metro" }])).toMatch(/existe/);
    expect(validateMagasinNom("Metro 2", [{ nom: "Metro" }])).toBeNull();
  });
  it("trie : actifs par ordre, archivés à la fin", () => {
    const l = [{ nom: "B", ordre: 1, archive: false }, { nom: "Z", ordre: 0, archive: true }, { nom: "A", ordre: 0, archive: false }];
    expect(triMagasins(l).map((m) => m.nom)).toEqual(["A", "B", "Z"]);
  });
  it("déplace d'un cran, sans sortir de la liste", () => {
    expect(deplacer([1, 2, 3], 1, -1)).toEqual([2, 1, 3]);
    expect(deplacer([1, 2, 3], 2, 1)).toEqual([1, 2, 3]);
    expect(deplacer([1, 2, 3], 0, -1)).toEqual([1, 2, 3]);
  });
});

describe("listes : logique pure", () => {
  it("compare les noms sans casse, espaces ni accents", () => {
    expect(normNom("  Crème   Fraîche ")).toBe("creme fraiche");
  });
  it("valide un produit", () => {
    expect(validateLigne("", 1)).toMatch(/nom/);
    expect(validateLigne("Sel", null)).toMatch(/quantité/);
    expect(validateLigne("Sel", 0)).toMatch(/quantité/);
    expect(validateLigne("Sel", 100001)).toMatch(/grande/);
    expect(validateLigne("Sel", 2)).toBeNull();
  });
  it("groupe par rayon dans l'ordre du magasin, rayons inconnus après, vides omis", () => {
    const l = [{ rayon: "Boucherie", n: 1 }, { rayon: "Fruits", n: 2 }, { rayon: "Zzz", n: 3 }, { rayon: "Fruits", n: 4 }];
    const g = grouperParRayon(l, ["Fruits", "Boucherie", "Frais"]);
    expect(g.map((x) => [x.rayon, x.lignes.map((y) => y.n)])).toEqual([["Fruits", [2, 4]], ["Boucherie", [1]], ["Zzz", [3]]]);
  });
  it("calcule la progression", () => {
    expect(progression([])).toEqual({ fait: 0, total: 0, pct: 0 });
    expect(progression([{ statut: "achete" }, { statut: "a_acheter" }, { statut: "rupture" }, { statut: "a_acheter" }])).toEqual({ fait: 2, total: 4, pct: 50 });
  });
  it("suggère : favoris d'abord, début de mot avant contient, sans les exclus", () => {
    const a = (nom: string, favori = false): Article => ({ id: nom, nom, unite: "pièce", magasinId: null, rayon: "Autre", favori });
    const arts = [a("Poivre"), a("Tomates cerises"), a("Tomates", true), a("Purée de tomates"), a("Citrons")];
    expect(suggestions(arts, "tom").map((x) => x.nom)).toEqual(["Tomates", "Tomates cerises", "Purée de tomates"]);
    expect(suggestions(arts, "tom", 6, ["tomates"]).map((x) => x.nom)).toEqual(["Tomates cerises", "Purée de tomates"]);
    expect(suggestions(arts, "").map((x) => x.nom)[0]).toBe("Tomates");
    expect(suggestions(arts, "xyz")).toEqual([]);
  });
  it("lit un nombre tapé", () => {
    expect(parseNombre("2,5")).toBe(2.5);
    expect(parseNombre("0")).toBeNull();
    expect(parseNombre("abc")).toBeNull();
    expect(parseNombre("1234567")).toBeNull();
  });
});

describe("compte rendu et journal : textes", () => {
  const sortie = {
    magasinNom: "Salamarket", parPrenom: "Max",
    achetes: [
      { nom: "Tomates", qte: 5, unite: "kg", achetee: 5, remplace_par: null },
      { nom: "Thym", qte: 1, unite: "botte", achetee: 1, remplace_par: "Herbes de Provence" },
    ],
    manquants: [
      { ligne: "1", nom: "Lait", qte: 6, unite: "L", motif: "partiel" as const, achetee: 2, reste: 4, prix: null },
      { ligne: "2", nom: "Riz", qte: 4, unite: "kg", motif: "trop_cher" as const, achetee: null, reste: 4, prix: 9.5 },
      { ligne: "3", nom: "Sel", qte: 2, unite: "kg", motif: "introuvable" as const, achetee: null, reste: 2, prix: null },
    ],
  };
  it("résume les courses pour le partage", () => {
    expect(buildRapport(sortie, "20/12 à 15h42")).toBe([
      "Courses Salamarket — 20/12 à 15h42 (Max)",
      "",
      "Acheté (2) : Tomates 5 kg, Thym 1 botte",
      "",
      "Manquant (3) :",
      "- Lait : en partie (2 sur 6 L)",
      "- Riz : autre prix (vu à 9,5 €)",
      "- Sel : introuvable",
      "",
      "Remplacé : Thym → Herbes de Provence",
    ].join("\n"));
  });
  it("dit quand rien ne manque ni n'a été acheté", () => {
    expect(buildRapport({ magasinNom: "Metro", parPrenom: null, achetes: [], manquants: [] }, "x")).toBe("Courses Metro — x\n\nAcheté (0) : rien\n\nRien ne manque.");
  });
  it("met le journal en français", () => {
    expect(journalTexte({ at: "", prenom: "Max", action: "action_achete", details: {} })).toBe("Max a acheté");
    expect(journalTexte({ at: "", prenom: "Zed", action: "ligne_ajoutee", details: { nom: "Citrons" } })).toBe("Zed a ajouté Citrons");
    expect(journalTexte({ at: "", prenom: null, action: "courses_terminees", details: { magasin: "Metro" } })).toBe("Quelqu'un a terminé les courses Metro");
    expect(journalTexte({ at: "", prenom: "Zed", action: "inconnue_x", details: {} })).toBe("Zed inconnue x");
  });
});

// --------------------------------------------------------------------------------- phase 2 : dictée, dépenses ---
import { cheminFichier } from "../src/lib/courses-photos";
import { depensesParMagasin as parMagasin, depensesParMois as parMois, fmtEuro, moisDe, moisLabel, parseDictee as dictee } from "../src/lib/courses";

describe("dictée vocale", () => {
  it("lit quantité, unité et nom", () => {
    expect(dictee("2 kg de tomates")).toEqual({ qte: 2, unite: "kg", nom: "Tomates" });
    expect(dictee("deux kilos de tomates")).toEqual({ qte: 2, unite: "kg", nom: "Tomates" });
    expect(dictee("trois bouteilles d'huile")).toEqual({ qte: 3, unite: "bouteille", nom: "Huile" });
    expect(dictee("1,5 litres de lait")).toEqual({ qte: 1.5, unite: "L", nom: "Lait" });
    expect(dictee("6 citrons")).toEqual({ qte: 6, unite: null, nom: "Citrons" });
    expect(dictee("une demi boîte de sel").nom).not.toBe("");
  });
  it("sans quantité, le texte reste le nom", () => {
    expect(dictee("tomates cerises")).toEqual({ qte: null, unite: null, nom: "Tomates cerises" });
    expect(dictee("sel")).toEqual({ qte: null, unite: null, nom: "Sel" });
    expect(dictee("   ")).toEqual({ qte: null, unite: null, nom: "" });
  });
  it("une quantité absurde n'est pas reprise", () => {
    expect(dictee("999999 pommes").qte).toBeNull();
  });
});

describe("dépenses", () => {
  const items = [
    { termineeLe: "2026-12-10T10:00:00Z", magasinNom: "Metro", total: 100.5 },
    { termineeLe: "2026-12-12T10:00:00Z", magasinNom: "Metro", total: 20 },
    { termineeLe: "2026-12-12T11:00:00Z", magasinNom: "Salamarket", total: 30.25 },
    { termineeLe: "2026-10-03T10:00:00Z", magasinNom: "Metro", total: 50 },
    { termineeLe: "2025-01-03T10:00:00Z", magasinNom: "Metro", total: 999 },
  ];
  it("6 mois du plus ancien au plus récent, mois vides compris, hors période ignoré", () => {
    const m = parMois(items, new Date("2026-12-15T12:00:00Z"));
    expect(m.map((x) => x.mois)).toEqual(["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"]);
    expect(m.map((x) => x.total)).toEqual([0, 0, 0, 50, 0, 150.75]);
    expect(m[5]!.nb).toBe(3);
  });
  it("passe bien l'année", () => {
    expect(parMois([], new Date("2026-02-10T12:00:00Z"), 3).map((x) => x.mois)).toEqual(["2025-12", "2026-01", "2026-02"]);
  });
  it("par magasin, le plus dépensier d'abord", () => {
    expect(parMagasin(items, "2026-12")).toEqual([{ magasin: "Metro", total: 120.5, nb: 2 }, { magasin: "Salamarket", total: 30.25, nb: 1 }]);
    expect(parMagasin(items, "2026-11")).toEqual([]);
  });
  it("mise en forme", () => {
    expect(moisDe("2026-12-31T23:30:00Z")).toBe("2027-01"); // minuit passé à Paris
    expect(moisLabel("2026-12")).toBe("décembre 2026");
    expect(fmtEuro(1234.5).replace(/\s/g, " ")).toBe("1 234,50 €");
  });
  it("chemin d'un fichier : dossier du resto", () => {
    expect(cheminFichier("r1", "tickets", "x")).toBe("r1/tickets/x.jpg");
  });
});

import { lireSaisie, magasinDuJour, pasDe, rayonProbable, recentsPour, resumeLocal, RAYONS_PAR_DEFAUT, type Ligne as LigneT } from "../src/lib/courses";

describe("écran rapide : magasin du jour, récents, saisie, rayon", () => {
  const mags = [{ id: "a", archive: false }, { id: "b", archive: false }, { id: "c", archive: true }];
  const l = (magasinId: string, statut: LigneT["statut"] = "a_acheter") => ({ magasinId, statut });
  it("magasin du jour : le dernier utilisé, sinon le plus rempli, sinon le premier", () => {
    expect(magasinDuJour(mags, [l("a"), l("b"), l("b")], "a")).toBe("a");
    expect(magasinDuJour(mags, [l("a"), l("b"), l("b")], null)).toBe("b");
    expect(magasinDuJour(mags, [l("b", "achete")], "zzz")).toBe("a");
    expect(magasinDuJour(mags, [l("c"), l("c")], "c")).toBe("a"); // un magasin archivé n'est jamais choisi
    expect(magasinDuJour([], [], null)).toBeNull();
  });
  it("récents : ceux du magasin d'abord, sans doublon ni produit déjà dans la liste", () => {
    const r = [
      { nom: "Citrons", unite: "kg", rayon: "Fruits et légumes", magasinId: "b" }, { nom: "Pain", unite: "pièce", rayon: "Autre", magasinId: "a" },
      { nom: "citrons", unite: "kg", rayon: "Autre", magasinId: "a" }, { nom: "Sel", unite: "kg", rayon: "Épicerie", magasinId: "a" },
    ];
    expect(recentsPour(r, "a", ["Sel"]).map((x) => x.nom)).toEqual(["Pain", "citrons"]);
    expect(recentsPour(r, "a", [], 2)).toHaveLength(2);
  });
  it("saisie : « 2 kg tomates » donne quantité, unité et nom ; sans quantité, 1", () => {
    expect(lireSaisie("2 kg tomates")).toMatchObject({ nom: "Tomates", qte: 2, unite: "kg", avecQuantite: true });
    expect(lireSaisie("Citrons")).toMatchObject({ nom: "Citrons", qte: 1, unite: null, avecQuantite: false });
  });
  it("rayon probable d'après le nom, seulement parmi les rayons du magasin", () => {
    const R = [...RAYONS_PAR_DEFAUT];
    expect(rayonProbable("Tomates cerises", R)).toBe("Fruits et légumes");
    expect(rayonProbable("Poulet mariné", R)).toBe("Boucherie");
    expect(rayonProbable("Coca-Cola", R)).toBe("Boissons");
    expect(rayonProbable("Gobelets 30 cl", R)).toBe("Emballages");
    expect(rayonProbable("Liquide vaisselle", R)).toBe("Hygiène");
    expect(rayonProbable("Truc bizarre", R)).toBe("Autre");
    expect(rayonProbable("Tomates", ["Autre"])).toBe("Autre");
  });
  it("pas des boutons + / − : demi pour kg et L, un sinon", () => {
    expect(pasDe("kg")).toBe(0.5);
    expect(pasDe("L")).toBe(0.5);
    expect(pasDe("pièce")).toBe(1);
  });
  it("résumé local : acheté, partiel, pas trouvé, non fait", () => {
    const mk = (id: string, statut: LigneT["statut"], extra: Partial<LigneT> = {}): LigneT => ({ id, magasinId: "a", nom: id, qte: 4, unite: "kg", rayon: "Autre", note: null, statut, qteAchetee: null, prixConstate: null, remplacePar: null, reporte: false, motif: null, source: "manuelle", createdAt: "", photoPath: null, ...extra });
    const r = resumeLocal([mk("t", "achete", { qteAchetee: 4 }), mk("p", "partiel", { qteAchetee: 1 }), mk("i", "introuvable"), mk("n", "a_acheter"), mk("c", "trop_cher", { prixConstate: 3 })]);
    expect(r.achetes.map((a) => a.nom)).toEqual(["t", "p"]);
    expect(r.manquants.map((m) => [m.nom, m.motif, m.reste])).toEqual([["p", "partiel", 3], ["i", "introuvable", 4], ["n", "non_fait", 4], ["c", "trop_cher", 4]]);
  });
});
