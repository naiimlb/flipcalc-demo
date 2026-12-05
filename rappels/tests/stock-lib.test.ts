import { describe, expect, it } from "vitest";
import { KITS, SANS_FOURNISSEUR, buildMessage, byZone, canalError, clampQty, etat, fmtDate, fmtNum, groupToOrder, isEmail, isPhone, mailtoLink, parseQty, phoneDigits, smsLink, suggestedQty, validateZones, whatsappLink, ZONES_PAR_DEFAUT, type Fournisseur, type Produit } from "@/lib/stock";

const p = (o: Partial<Produit> = {}): Produit => ({ id: "p", nom: "Cheddar", zone: "Frigo", unite: "paquet", condTaille: 6, condLibelle: "carton de 6", fournisseurId: "f", cible: 12, stock: 4, ordre: 0, archive: false, compteLe: null, ...o });

describe("quantité proposée", () => {
  it("cible 12, stock 4, carton de 6 → 12 (2 cartons)", () => expect(suggestedQty(p())).toBe(12));
  it("rien à commander au niveau de la cible ou au-dessus", () => {
    expect(suggestedQty(p({ stock: 12 }))).toBe(0);
    expect(suggestedQty(p({ stock: 20 }))).toBe(0);
  });
  it("arrondit au colis du dessus, jamais en dessous", () => {
    expect(suggestedQty(p({ cible: 13, stock: 12 }))).toBe(6);
    expect(suggestedQty(p({ cible: 12, stock: 6 }))).toBe(6);
  });
  it("colis de 1 ou taille absurde : le besoin exact", () => {
    expect(suggestedQty(p({ condTaille: 1, cible: 10, stock: 3.5 }))).toBe(7);
    expect(suggestedQty(p({ condTaille: 0 }))).toBe(8);
  });
});
describe("état d'un produit", () => {
  it("rupture / bas / ok", () => {
    expect(etat({ cible: 10, stock: 0 })).toBe("rupture");
    expect(etat({ cible: 10, stock: 4 })).toBe("bas");
    expect(etat({ cible: 10, stock: 10 })).toBe("ok");
    expect(etat({ cible: 0, stock: 3 })).toBe("ok");
  });
});
describe("commande groupée par fournisseur", () => {
  const liste = [p({ id: "a", fournisseurId: "f1" }), p({ id: "b", fournisseurId: "f2" }), p({ id: "c", fournisseurId: null }), p({ id: "d", stock: 99 }), p({ id: "e", archive: true })];
  it("groupe, saute les produits au niveau et les archivés", () => {
    const g = groupToOrder(liste);
    expect([...g.keys()]).toEqual(["f1", "f2", SANS_FOURNISSEUR]);
  });
  it("une quantité saisie remplace la proposition, 0 retire la ligne", () => {
    const g = groupToOrder(liste, { a: 0, d: 5 });
    expect([...g.keys()]).toEqual(["f2", SANS_FOURNISSEUR, "f"]);
  });
});
describe("zones", () => {
  it("rangées dans l'ordre du resto, les inconnues à la fin", () => {
    const g = byZone([p({ id: "1", zone: "Sec" }), p({ id: "2", zone: "Frigo" }), p({ id: "3", zone: "Cave" })], ZONES_PAR_DEFAUT);
    expect(g.map((x) => x.zone)).toEqual(["Frigo", "Sec", "Autres"]);
  });
  it("validation : 1 à 12, sans doublon", () => {
    expect(validateZones([])).toMatch(/au moins/);
    expect(validateZones(["A", " a "])).toMatch(/même nom/);
    expect(validateZones(Array.from({ length: 13 }, (_, i) => `Z${i}`))).toMatch(/12/);
    expect(validateZones(["Frigo", "Bar"])).toBeNull();
  });
});
describe("nombres et dates", () => {
  it("français", () => {
    expect(fmtNum(1.5)).toBe("1,5");
    expect(fmtNum(12)).toBe("12");
    expect(fmtDate("2026-09-21")).toBe("21 septembre 2026");
    expect(fmtDate(null)).toBe("");
  });
  it("saisie de quantité : virgule ou point, pas de texte", () => {
    expect(parseQty("1,5")).toBe(1.5);
    expect(parseQty("12")).toBe(12);
    expect(parseQty("")).toBeNull();
    expect(parseQty("abc")).toBeNull();
    expect(parseQty("-3")).toBeNull();
    expect(parseQty("1.234")).toBeNull();
    expect(clampQty(-4)).toBe(0);
    expect(clampQty(2.456)).toBe(2.46);
  });
});
describe("message de commande", () => {
  it("texte attendu", () => {
    const m = buildMessage({ fournisseur: "Frais & Co", resto: "Burger du Coin", date: "2026-09-21", livraison: "2026-09-22", lignes: [{ qty: 12, nom: "Cheddar en tranches 1 kg", condLibelle: "carton de 6" }, { qty: 0, nom: "Rien" }, { qty: 10, nom: "Tomates", unite: "kg" }] });
    expect(m).toBe("Bonjour Frais & Co, commande de Burger du Coin du 21 septembre 2026 :\n- 12 x Cheddar en tranches 1 kg (carton de 6)\n- 10 x Tomates (kg)\n\nLivraison souhaitée : 22 septembre 2026. Merci !");
  });
});
describe("liens d'envoi", () => {
  it("numéros français → international", () => {
    expect(phoneDigits("06 12 34 56 78")).toBe("33612345678");
    expect(phoneDigits("+33 6 12 34 56 78")).toBe("33612345678");
    expect(phoneDigits("0033612345678")).toBe("33612345678");
    expect(phoneDigits("")).toBe("");
  });
  it("wa.me, sms (iOS et Android), mailto : texte encodé", () => {
    expect(whatsappLink("06 12 34 56 78", "a b")).toBe("https://wa.me/33612345678?text=a%20b");
    expect(smsLink("06 12 34 56 78", "a b", true)).toBe("sms:+33612345678&body=a%20b");
    expect(smsLink("06 12 34 56 78", "a b", false)).toBe("sms:+33612345678?body=a%20b");
    expect(mailtoLink("a@b.fr", "Sujet x", "t&c")).toBe("mailto:a%40b.fr?subject=Sujet%20x&body=t%26c");
  });
  it("coordonnées manquantes : message clair", () => {
    const f = (o: Partial<Fournisseur>): Fournisseur => ({ id: "f", nom: "F", telephone: null, email: null, jours: [], archive: false, ...o });
    expect(canalError("whatsapp", f({}))).toMatch(/numéro/);
    expect(canalError("sms", f({}))).toMatch(/numéro/);
    expect(canalError("email", f({}))).toMatch(/email/);
    expect(canalError("copie", f({}))).toBeNull();
    expect(canalError("whatsapp", f({ telephone: "0612345678" }))).toBeNull();
    expect(canalError("whatsapp", null)).toBeNull();
  });
  it("formats", () => {
    expect(isEmail("a@b.fr")).toBe(true);
    expect(isEmail("a@b")).toBe(false);
    expect(isPhone("06 12 34 56 78")).toBe(true);
    expect(isPhone("12")).toBe(false);
  });
});
describe("kits de départ", () => {
  it("aucun faux contact, chaque fournisseur et zone existent", () => {
    for (const k of Object.values(KITS)) {
      for (const [, zone, , taille, , sup, cible] of k.produits) {
        expect(ZONES_PAR_DEFAUT).toContain(zone);
        expect(k.fournisseurs).toContain(sup);
        expect(taille).toBeGreaterThan(0);
        expect(cible).toBeGreaterThan(0);
      }
      expect(JSON.stringify(k)).not.toMatch(/@|\+33|example/i);
    }
  });
});
