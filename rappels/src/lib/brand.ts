// Marque d'un restaurant : nom, sigle (logo texte), logo, couleurs. Lue depuis la fiche du resto en base — rien n'est écrit en dur
// dans les écrans. Ce fichier est pur (serveur ET navigateur) : il valide ce que la base renvoie (jamais de CSS ni d'adresse
// dangereuse), complète les couleurs manquantes et garantit un texte lisible.

/** `base` : la couleur choisie par le resto, seulement si l'app a dû l'assombrir pour l'ancien thème (sert à calculer l'accent du nouveau thème). */
export type BrandColors = { primary: string; primaryDeep: string; primarySoft: string; ink: string; mute: string; line: string; canvas: string; base?: string };
export type Brand = { slug: string | null; nom: string; sigle: string; logoUrl: string | null; colors: BrandColors };

/** Couleurs neutres (gris-bleu) : celles de l'app quand aucun resto n'est choisi, et le complément d'une fiche sans couleurs. Aucun resto n'a « sa » couleur par défaut. */
export const DEFAULT_COLORS: BrandColors = { primary: "#4b5d78", primaryDeep: "#3b495e", primarySoft: "#e9ecef", ink: "#141414", mute: "#62626b", line: "#edeff2", canvas: "#fafafb" };
/** Marque neutre : l'app avant qu'un resto soit choisi (page de connexion d'un téléphone vierge) ou si la fiche est introuvable. Aucun resto n'a de place à part. */
export const FALLBACK_BRAND: Brand = { slug: null, nom: "Rappels", sigle: "R", logoUrl: null, colors: DEFAULT_COLORS };

/** En-tête posé par le proxy sur toutes les pages de l'espace super admin (jamais sur celles d'un resto). */
export const SPACE_HEADER = "x-hb-space";
export const SUPER_SPACE = "super";

const HEX = /^#[0-9a-f]{6}$/i;
const isHex = (v: unknown): v is string => typeof v === "string" && HEX.test(v);

// ----- couleurs -----
type Rgb = [number, number, number];
const toRgb = (hex: string): Rgb => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
const toHex = ([r, g, b]: Rgb) => `#${[r, g, b].map((x) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, "0")).join("")}`;
/** Mélange `t` (0 → a, 1 → b). */
export const mix = (a: string, b: string, t: number): string => {
  const [x, y] = [toRgb(a), toRgb(b)];
  return toHex([x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t]);
};
const lum = (hex: string) => {
  const f = (c: number) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const [r, g, b] = toRgb(hex);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
/** Rapport de contraste WCAG entre deux couleurs (1 à 21). */
export const contrast = (a: string, b: string): number => {
  const [x, y] = [lum(a), lum(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};
/** Assombrit une couleur jusqu'à ce que du texte BLANC dessus soit lisible (rapport `min`). */
export function darkenForWhite(hex: string, min: number): string {
  let c = hex;
  for (let i = 0; i < 40 && contrast(c, "#ffffff") < min; i++) c = mix(c, "#000000", 0.06);
  return c;
}

/** Palette complète à partir de ce que la fiche contient (couleurs absentes ou invalides : calculées depuis la couleur principale). */
export function deriveColors(raw: unknown): BrandColors {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const chosen = isHex(o.primary) ? o.primary.toLowerCase() : DEFAULT_COLORS.primary;
  const primary = darkenForWhite(chosen, 3); // boutons : texte blanc lisible
  const custom = isHex(o.primary);
  const base = isHex(o.base) ? o.base.toLowerCase() : custom && chosen !== primary ? chosen : undefined;
  return {
    ...(base ? { base } : {}),
    primary,
    primaryDeep: darkenForWhite(isHex(o.primaryDeep) ? o.primaryDeep.toLowerCase() : custom ? mix(primary, "#000000", 0.22) : DEFAULT_COLORS.primaryDeep, 4.5), // petit texte
    primarySoft: isHex(o.primarySoft) ? o.primarySoft.toLowerCase() : custom ? mix(primary, "#ffffff", 0.88) : DEFAULT_COLORS.primarySoft,
    ink: isHex(o.ink) ? o.ink.toLowerCase() : DEFAULT_COLORS.ink,
    mute: isHex(o.mute) ? o.mute.toLowerCase() : DEFAULT_COLORS.mute,
    line: isHex(o.line) ? o.line.toLowerCase() : custom ? mix(primary, "#ffffff", 0.9) : DEFAULT_COLORS.line,
    canvas: isHex(o.canvas) ? o.canvas.toLowerCase() : custom ? mix(primary, "#ffffff", 0.97) : DEFAULT_COLORS.canvas,
  };
}

// ----- accent (thèmes sombre et clair) -----
/** Surfaces des deux thèmes (mêmes valeurs que globals.css) : l'accent est vérifié contre elles. */
export const SURFACES = { dark: { bg: "#101113", surface: "#16181b", surface2: "#1c1f23" }, light: { bg: "#f7f7f8", surface: "#ffffff", surface2: "#f1f2f4" } } as const;
const NEAR_BLACK = "#101113";
export type Accent = {
  /** Fond des boutons et des éléments actifs. */
  fill: string;
  /** Texte posé sur `fill` (≥ 4,5:1). */
  on: string;
  /** Accent en petit texte sur fond sombre / sur fond clair (≥ 4,5:1 sur toutes les surfaces du thème). */
  inkDark: string;
  inkLight: string;
};
/** Éclaircit `hex` jusqu'à ce qu'il soit lisible (≥ `min`) sur `bg`. */
function lightenFor(hex: string, bg: string, min: number): string {
  let c = hex;
  for (let i = 0; i < 40 && contrast(c, bg) < min; i++) c = mix(c, "#ffffff", 0.08);
  return c;
}
function darkenFor(hex: string, bg: string, min: number): string {
  let c = hex;
  for (let i = 0; i < 40 && contrast(c, bg) < min; i++) c = mix(c, "#000000", 0.08);
  return c;
}
/** Accent complet à partir de la couleur choisie par le resto : boutons lisibles, petit texte lisible dans les DEUX thèmes. */
export function deriveAccent(chosen: string): Accent {
  const hex = isHex(chosen) ? chosen.toLowerCase() : DEFAULT_COLORS.primary;
  // Couleur claire : texte foncé dessus. Sinon texte blanc, sur un fond assombri juste ce qu'il faut (≥ 4,5:1).
  const light = lum(hex) > 0.4;
  return {
    fill: light ? hex : darkenForWhite(hex, 4.5),
    on: light ? NEAR_BLACK : "#ffffff",
    inkDark: lightenFor(hex, SURFACES.dark.surface2, 4.5),
    inkLight: darkenFor(hex, SURFACES.light.surface2, 4.5),
  };
}
export const accentOf = (b: Brand): Accent => deriveAccent(b.colors.base ?? b.colors.primary);

// ----- fiche → marque -----
/** Adresse de logo acceptée : https://… ou chemin du site (/…). Jamais « javascript: », « data: » ni « // ». */
export const safeLogoUrl = (v: unknown): string | null => {
  if (typeof v !== "string") return null;
  const u = v.trim();
  if (u.length === 0 || u.length > 500) return null;
  return /^https:\/\/[^\s"'<>]+$/i.test(u) || /^\/(?!\/)[^\s"'<>]*$/.test(u) ? u : null;
};

export type BrandRow = { slug?: string | null; nom?: unknown; sigle?: unknown; logo_url?: unknown; couleurs?: unknown } | null | undefined;
export function parseBrand(row: BrandRow): Brand {
  if (!row || typeof row !== "object") return FALLBACK_BRAND;
  const nom = typeof row.nom === "string" && row.nom.trim() ? row.nom.trim().slice(0, 60) : FALLBACK_BRAND.nom;
  const sigle = typeof row.sigle === "string" && row.sigle.trim() ? row.sigle.trim().slice(0, 6) : (nom.charAt(0).toUpperCase() || "#");
  return { slug: typeof row.slug === "string" ? row.slug : null, nom, sigle, logoUrl: safeLogoUrl(row.logo_url), colors: deriveColors(row.couleurs) };
}

// ----- application dans la page -----
export function brandCssVars(b: Brand): Record<string, string> {
  const c = b.colors;
  const a = accentOf(b);
  return { "--color-accent": a.fill, "--color-on-accent": a.on, "--color-accent-ink-dark": a.inkDark, "--color-accent-ink-light": a.inkLight, "--color-pink": c.primary, "--color-pink-deep": c.primaryDeep, "--color-pink-soft": c.primarySoft, "--color-ink": c.ink, "--color-mute": c.mute, "--color-line": c.line, "--color-canvas": c.canvas };
}
/** Taille du sigle dans l'écran de démarrage : un sigle court est plus grand. */
export const splashSigleSize = (sigle: string) => (sigle.length <= 2 ? 44 : sigle.length === 3 ? 38 : 26);

export const BRAND_CACHE_KEY = "hb-brand";
/** Dernière marque connue, gardée sur le téléphone : appliquée avant le premier affichage, même hors ligne. */
export const serializeBrand = (b: Brand) => JSON.stringify({ v: 1, brand: b, vars: brandCssVars(b) });
export function readBrand(raw: string | null): Brand | null {
  if (!raw) return null;
  try {
    const o = JSON.parse(raw) as { v?: number; brand?: Brand };
    return o.v === 1 && o.brand ? parseBrand({ slug: o.brand.slug, nom: o.brand.nom, sigle: o.brand.sigle, logo_url: o.brand.logoUrl, couleurs: o.brand.colors }) : null;
  } catch {
    return null;
  }
}

/** Script posé dans <head> : couleurs de la dernière marque connue AVANT tout affichage (pas de flash aux mauvaises couleurs). */
export const BRAND_GATE_SCRIPT = `(function(){try{var c=JSON.parse(localStorage.getItem(${JSON.stringify(BRAND_CACHE_KEY)})||"null");if(!c||c.v!==1)return;var s=document.documentElement.style,v=c.vars;for(var k in v){if(/^--color-[a-z-]+$/.test(k)&&/^#[0-9a-fA-F]{6}$/.test(v[k]))s.setProperty(k,v[k]);}window.__hbBrand=c.brand;}catch(e){}})();`;
/** Script posé juste après l'écran de démarrage : son nom et son sigle suivent la dernière marque connue. */
export const SPLASH_BRAND_SCRIPT = `(function(){try{var b=window.__hbBrand;if(!b)return;var l=document.getElementById("hb-splash-logo"),n=document.getElementById("hb-splash-name");if(l){l.textContent=b.sigle;l.style.fontSize=(b.sigle.length<=2?44:b.sigle.length===3?38:26)+"px";}if(n)n.textContent=b.nom;}catch(e){}})();`;

/**
 * Identité de l'espace super admin : la sienne, indépendante de tout resto (nom, sigle, couleurs). Jamais lue en base, jamais mémorisée
 * sur le téléphone : aucun logo, nom ni couleur d'un resto n'apparaît dans cet espace.
 */
export const SUPER_BRAND: Brand = parseBrand({
  slug: null,
  nom: "Super admin",
  sigle: "ADMIN",
  couleurs: { primary: "#4338ca", ink: "#15152b", mute: "#5b5b73" },
});
