import { describe, expect, it } from "vitest";
import {
  DEFAULT_RULES, RULES, dayChoices, describeService, hhmm, isHexColor, logoError, logoSize, normalizeHex, parseRules, previewPalette, slugError, slugify, suggestSigle,
  timezoneChoices, validateCategories, validateHours, validateRules,
} from "@/lib/admin";

describe("adresse courte et sigle", () => {
  it("slugify : accents, espaces, symboles", () => {
    expect(slugify("Chez Léa — Roubaix")).toBe("chez-lea-roubaix");
    expect(slugify("  Hashtag   Bangers!! ")).toBe("hashtag-bangers");
    expect(slugify("Café & Co.")).toBe("cafe-co");
    expect(slugify("x".repeat(60))).toHaveLength(40);
    expect(slugify("---")).toBe("");
    expect(slugify("a".repeat(39) + " b")).toMatch(/^a{39}$/); // jamais de tiret final après la coupe
  });
  it("slugError", () => {
    expect(slugError("chez-lea")).toBeNull();
    for (const bad of ["", "a", "Chez", "a b", "admin", "api", "x".repeat(41)]) expect(slugError(bad)).not.toBeNull();
  });
  it("suggestSigle : initiales", () => {
    expect(suggestSigle("Chez Léa")).toBe("CL");
    expect(suggestSigle("Hashtag Bangers Roubaix Centre")).toBe("HBR");
    expect(suggestSigle("Bistro")).toBe("BI");
    expect(suggestSigle("")).toBe("#");
  });
  it("couleurs saisies", () => {
    expect(normalizeHex("1D9BF0")).toBe("#1d9bf0");
    expect(normalizeHex(" #1d9bf0 ")).toBe("#1d9bf0");
    expect(normalizeHex("#abc")).toBe("#aabbcc");
    for (const bad of ["", "rouge", "#12345", "#gggggg", "#1234567"]) expect(normalizeHex(bad)).toBeNull();
    expect(isHexColor("#1d9bf0")).toBe(true);
    expect(isHexColor("1d9bf0")).toBe(false);
  });
});

describe("aperçu des couleurs et lisibilité", () => {
  it("une couleur foncée est gardée telle quelle et passe tous les contrôles", () => {
    const p = previewPalette("#1d4ed8")!;
    expect(p.adjusted).toBe(false);
    expect(p.colors.primary).toBe("#1d4ed8");
    expect(p.checks.every((c) => c.ok)).toBe(true);
    expect(p.message).toMatch(/^Lisible/);
  });
  it("une couleur très claire est assombrie, et on l'explique", () => {
    const p = previewPalette("#ffee00")!;
    expect(p.adjusted).toBe(true);
    expect(p.colors.primary).not.toBe("#ffee00");
    expect(p.message).toContain(p.colors.primary);
    expect(p.checks[0]!.ok).toBe(true); // après correction : texte blanc lisible
    expect(p.checks[0]!.ratio).toBeGreaterThanOrEqual(3);
  });
  it("le rose de #hb reste lisible", () => {
    const p = previewPalette("#ff1f6e")!;
    expect(p.colors.primary).toBe("#ff1f6e");
    expect(p.checks[0]!.ok).toBe(true);
  });
  it("blanc et noir : jamais d'erreur, toujours lisible après correction", () => {
    for (const hex of ["#ffffff", "#000000", "#777777", "#00ff00", "#ff0000"]) {
      const p = previewPalette(hex)!;
      expect(p.checks[0]!.ratio).toBeGreaterThanOrEqual(3);
      expect(p.checks[1]!.ok).toBe(true);
    }
  });
  it("valeur invalide : pas d'aperçu", () => {
    expect(previewPalette("rouge")).toBeNull();
  });
});

describe("horaires", () => {
  const hb = { open: 660, end: 120, prep: 630, handover: 1110 };
  it("ceux de #hb sont valides et se décrivent", () => {
    expect(validateHours(hb)).toBeNull();
    expect(describeService(hb)).toBe("11h00 → 02h00 (le lendemain) · 15 h de service");
    expect(describeService({ open: 540, end: 1380, prep: 510, handover: 960 })).toBe("09h00 → 23h00 · 14 h de service");
  });
  it("mêmes refus que la base", () => {
    expect(validateHours({ ...hb, end: 700 })).toMatch(/1 h au moins/);
    expect(validateHours({ ...hb, prep: 700 })).toMatch(/avant l'ouverture/);
    expect(validateHours({ ...hb, handover: 600 })).toMatch(/pendant le service/);
    expect(validateHours({ ...hb, handover: 120 })).toMatch(/pendant le service/);
    expect(validateHours({ ...hb, open: 1500 })).toBe("Heure invalide.");
    expect(validateHours({ ...hb, open: 660.5 })).toBe("Heure invalide.");
  });
  it("heures proposées", () => {
    expect(dayChoices(15)).toHaveLength(96);
    expect(dayChoices(15)[0]).toBe(0);
    expect(dayChoices(15).at(-1)).toBe(1425);
    expect(hhmm(1110)).toBe("18h30");
    expect(hhmm(1500)).toBe("01h00");
  });
  it("fuseaux : Paris d'abord, le fuseau actuel toujours présent", () => {
    const z = timezoneChoices("Mars/Olympus");
    expect(z[0]).toBe("Europe/Paris");
    expect(z).toContain("Mars/Olympus");
    expect(z).toContain("America/New_York");
  });
});

describe("règles", () => {
  it("valeurs de départ = celles de #hb", () => {
    expect(DEFAULT_RULES).toEqual({ relance_delay_min: 5, relance_max: 6, transfer_timeout_min: 60, bilan_reminder_min: 10 });
    expect(RULES.map((r) => r.key)).toEqual(["relance_delay_min", "relance_max", "transfer_timeout_min", "bilan_reminder_min"]);
  });
  it("parseRules complète ce qui manque", () => {
    expect(parseRules({ relance_max: 2, relance_delay_min: "x" })).toEqual({ ...DEFAULT_RULES, relance_max: 2 });
    expect(parseRules(null)).toEqual(DEFAULT_RULES);
  });
  it("validateRules : entiers dans les limites", () => {
    expect(validateRules(DEFAULT_RULES)).toBeNull();
    expect(validateRules({ ...DEFAULT_RULES, relance_max: 21 })).toMatch(/Nombre de relances/);
    expect(validateRules({ ...DEFAULT_RULES, relance_delay_min: 0 })).toMatch(/Délai avant une relance/);
    expect(validateRules({ ...DEFAULT_RULES, bilan_reminder_min: 1.5 })).not.toBeNull();
    expect(validateRules({ ...DEFAULT_RULES, transfer_timeout_min: Number.NaN })).not.toBeNull();
  });
});

describe("catégories", () => {
  it("nettoie et refuse doublons / « Autre » / trop nombreuses", () => {
    expect(validateCategories([" Caisse ", "", "Salle  du  fond"])).toEqual({ ok: true, list: ["Caisse", "Salle du fond"] });
    expect(validateCategories(["Bar", "bar"])).toMatchObject({ ok: false });
    expect(validateCategories(["Autre"])).toMatchObject({ ok: false });
    expect(validateCategories(Array.from({ length: 20 }, (_, i) => `C${i}`))).toMatchObject({ ok: false });
    expect(validateCategories(Array.from({ length: 19 }, (_, i) => `C${i}`))).toMatchObject({ ok: true });
    const long = validateCategories(["x".repeat(40)]);
    expect(long.ok && long.list[0]).toHaveLength(24);
  });
});

describe("logo", () => {
  it("types acceptés, taille de départ", () => {
    expect(logoError({ type: "image/png", size: 1000 })).toBeNull();
    expect(logoError({ type: "image/svg+xml", size: 1000 })).not.toBeNull(); // pas de SVG (peut contenir du code)
    expect(logoError({ type: "image/gif", size: 1000 })).not.toBeNull();
    expect(logoError({ type: "image/png", size: 11 * 1024 * 1024 })).not.toBeNull();
  });
  it("réduit sans déformer ni agrandir", () => {
    expect(logoSize(2048, 1024)).toEqual({ w: 512, h: 256 });
    expect(logoSize(300, 100)).toEqual({ w: 300, h: 100 });
    expect(logoSize(1, 5000)).toEqual({ w: 1, h: 512 });
  });
});
