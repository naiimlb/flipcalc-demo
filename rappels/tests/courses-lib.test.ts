import { describe, expect, it } from "vitest";
import { MAGASINS_PAR_DEFAUT, cleanMagasinNom, deplacer, triMagasins, validateMagasinNom } from "../src/lib/courses";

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
