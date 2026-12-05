// Écran admin : règles de saisie et aperçus, en fonctions pures (testées). La base refuse de toute façon les valeurs
// incohérentes (mêmes règles côté SQL) : ici on les explique AVANT l'envoi, en français, et on montre le résultat.
import { contrast, deriveColors, type BrandColors } from "./brand";

// ----- adresse courte, couleur, sigle -----
export const SLUG_RE = /^[a-z0-9-]{2,40}$/;
export const RESERVED_SLUGS = ["admin", "api"];

/** « Chez Léa — Roubaix » → « chez-lea-roubaix » (accents retirés, tirets, 40 caractères au plus). */
export function slugify(nom: string): string {
  return nom
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
}
export const slugError = (s: string): string | null =>
  !SLUG_RE.test(s) ? "2 à 40 lettres minuscules, chiffres ou tirets." : RESERVED_SLUGS.includes(s) ? "Cette adresse est réservée." : null;

/** Sigle proposé d'après le nom : initiales des mots (« Chez Léa » → « CL »), 3 lettres au plus. */
export function suggestSigle(nom: string): string {
  const words = nom.normalize("NFC").split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const caps = words.map((w) => w.charAt(0).toUpperCase());
  return (caps.length > 1 ? caps.slice(0, 3).join("") : (words[0] ?? "").slice(0, 2).toUpperCase()) || "#";
}
export const isHexColor = (v: string): boolean => /^#[0-9a-fA-F]{6}$/.test(v);
/** Ce que la personne tape (« 1d9bf0 », « #1D9BF0 », « #abc ») → « #1d9bf0 », ou null. */
export function normalizeHex(v: string): string | null {
  const t = v.trim().replace(/^#/, "").toLowerCase();
  if (/^[0-9a-f]{3}$/.test(t)) return `#${t[0]}${t[0]}${t[1]}${t[1]}${t[2]}${t[2]}`;
  return /^[0-9a-f]{6}$/.test(t) ? `#${t}` : null;
}

// ----- couleurs : aperçu et lisibilité -----
export type Check = { label: string; ratio: number; ok: boolean; need: number };
export type PalettePreview = { colors: BrandColors; checks: Check[]; adjusted: boolean; adjustedFrom: string; message: string };

/** Palette réellement appliquée à partir de la couleur choisie, et ce qui reste lisible ou non. */
export function previewPalette(hex: string): PalettePreview | null {
  const chosen = normalizeHex(hex);
  if (!chosen) return null;
  const colors = deriveColors({ primary: chosen });
  const adjusted = colors.primary !== chosen;
  const checks: Check[] = [
    { label: "Texte blanc sur les boutons", ratio: contrast(colors.primary, "#ffffff"), need: 3, ok: false },
    { label: "Petits textes de couleur sur fond blanc", ratio: contrast(colors.primaryDeep, "#ffffff"), need: 4.5, ok: false },
    { label: "Petits textes sur les zones teintées", ratio: contrast(colors.primaryDeep, colors.primarySoft), need: 4.5, ok: false },
  ].map((c) => ({ ...c, ratio: Math.round(c.ratio * 10) / 10, ok: c.ratio >= c.need }));
  const message = adjusted
    ? `Cette couleur est trop claire pour du texte blanc : l'app utilisera ${colors.primary}, plus foncée, pour rester lisible.`
    : checks.every((c) => c.ok)
      ? "Lisible : texte blanc et petits textes passent le contrôle."
      : "Attention : certains textes seront peu lisibles avec cette couleur.";
  return { colors, checks, adjusted, adjustedFrom: chosen, message };
}

// ----- horaires (mêmes règles que la fiche en base) -----
export type Hours = { open: number; end: number; prep: number; handover: number };
export const hhmm = (min: number): string => {
  const m = ((min % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}h${String(m % 60).padStart(2, "0")}`;
};
/** Toutes les heures de la journée par pas de `step` minutes (0 → 1439). */
export const dayChoices = (step = 15): number[] => Array.from({ length: Math.floor(1440 / step) }, (_, i) => i * step);

export function validateHours(h: Hours): string | null {
  for (const v of [h.open, h.end, h.prep, h.handover]) if (!Number.isInteger(v) || v < 0 || v > 1439) return "Heure invalide.";
  const endExt = h.end < h.open ? h.end + 1440 : h.end;
  if (endExt - h.open < 60) return "Le service doit durer 1 h au moins.";
  if (h.prep > h.open) return "Les premières tâches doivent être avant l'ouverture.";
  if (h.handover <= h.open || h.handover >= endExt) return "La relève doit tomber pendant le service.";
  return null;
}
/** Durée du service (« 15 h ») et indication « le lendemain » si la fin passe minuit. */
export function describeService(h: Hours): string {
  const endExt = h.end < h.open ? h.end + 1440 : h.end;
  const len = (endExt - h.open) / 60;
  const lenText = Number.isInteger(len) ? `${len} h` : `${Math.floor(len)} h ${String(Math.round((len % 1) * 60)).padStart(2, "0")}`;
  return `${hhmm(h.open)} → ${hhmm(h.end)}${h.end < h.open ? " (le lendemain)" : ""} · ${lenText} de service`;
}

/** Fuseaux proposés : tous ceux que le navigateur connaît (sinon une liste de base). */
const BASE_ZONES = ["Europe/Paris", "Europe/Brussels", "Europe/Zurich", "Europe/Luxembourg", "Europe/London", "Europe/Madrid", "Europe/Rome", "Europe/Berlin", "Africa/Casablanca", "Africa/Tunis", "Africa/Algiers", "America/Montreal", "America/New_York", "America/Martinique", "America/Guadeloupe", "Indian/Reunion", "Pacific/Tahiti", "Pacific/Noumea"];
export function timezoneChoices(current?: string): string[] {
  let zones: string[] = BASE_ZONES;
  try {
    const all = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.("timeZone");
    if (all && all.length > 20) zones = all;
  } catch {
    /* navigateur ancien : liste de base */
  }
  const set = new Set(zones);
  if (current) set.add(current);
  return [...set].sort((a, b) => (a === "Europe/Paris" ? -1 : b === "Europe/Paris" ? 1 : a.localeCompare(b)));
}

// ----- règles (seuils d'alerte) -----
export type RuleKey = "relance_delay_min" | "relance_max" | "transfer_timeout_min" | "bilan_reminder_min";
export type RuleDef = { key: RuleKey; label: string; help: string; unit: string; min: number; max: number; step: number; fallback: number };
export const RULES: RuleDef[] = [
  { key: "relance_delay_min", label: "Délai avant une relance", help: "Une tâche pas faite est rappelée après ce délai.", unit: "min", min: 1, max: 120, step: 1, fallback: 5 },
  { key: "relance_max", label: "Nombre de relances", help: "Après ce nombre de rappels, on arrête (0 = aucune relance).", unit: "relances", min: 0, max: 20, step: 1, fallback: 6 },
  { key: "transfer_timeout_min", label: "Délai pour répondre à une transmission", help: "Une tâche transmise à un collègue revient si personne ne répond.", unit: "min", min: 5, max: 720, step: 5, fallback: 60 },
  { key: "bilan_reminder_min", label: "2ᵉ rappel du bilan", help: "Si le bilan de fin de service n'a pas été ouvert.", unit: "min", min: 1, max: 120, step: 1, fallback: 10 },
];
export type Rules = Record<RuleKey, number>;
export const DEFAULT_RULES: Rules = Object.fromEntries(RULES.map((r) => [r.key, r.fallback])) as Rules;
export function parseRules(raw: unknown): Rules {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return Object.fromEntries(RULES.map((r) => [r.key, typeof o[r.key] === "number" && Number.isFinite(o[r.key]) ? (o[r.key] as number) : r.fallback])) as Rules;
}
export function validateRules(v: Partial<Record<RuleKey, unknown>>): string | null {
  for (const r of RULES) {
    const n = v[r.key];
    if (typeof n !== "number" || !Number.isInteger(n) || n < r.min || n > r.max) return `${r.label} : un nombre entier entre ${r.min} et ${r.max}.`;
  }
  return null;
}

// ----- catégories -----
export const MAX_CATEGORIES = 19; // + « Autre », toujours en dernier
export const CATEGORY_MAX_LEN = 24;
export const cleanCategory = (s: string): string => s.replace(/\s+/g, " ").trim().slice(0, CATEGORY_MAX_LEN);
/** Liste à enregistrer (sans « Autre », ajouté par la base) : nettoyée, sans doublon. Erreur en français sinon. */
export function validateCategories(list: string[]): { ok: true; list: string[] } | { ok: false; error: string } {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of list) {
    const c = cleanCategory(raw);
    if (!c) continue;
    if (c.toLowerCase() === "autre") return { ok: false, error: "« Autre » existe déjà : elle reste toujours en dernier." };
    if (seen.has(c.toLowerCase())) return { ok: false, error: `« ${c} » est en double.` };
    seen.add(c.toLowerCase());
    out.push(c);
  }
  if (out.length > MAX_CATEGORIES) return { ok: false, error: `${MAX_CATEGORIES} catégories au plus.` };
  return { ok: true, list: out };
}

// ----- logo -----
export const LOGO_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
export const LOGO_MAX_SIDE = 512;
export const LOGO_MAX_BYTES = 1024 * 1024;
export function logoError(file: { type: string; size: number }): string | null {
  if (!(LOGO_TYPES as readonly string[]).includes(file.type)) return "Image PNG, JPEG ou WebP seulement.";
  if (file.size > 10 * 1024 * 1024) return "Image trop lourde (10 Mo au plus).";
  return null;
}
/** Dimensions de l'image réduite : côté le plus long = 512 px au plus, jamais agrandie. */
export function logoSize(w: number, h: number): { w: number; h: number } {
  const k = Math.min(1, LOGO_MAX_SIDE / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}
