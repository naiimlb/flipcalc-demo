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
      "- Riz : trop cher (vu à 9,5 €)",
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
