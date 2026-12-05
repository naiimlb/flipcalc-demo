// Module stock (repris de « Commande Express ») : logique pure, sans réseau — quantités proposées, état d'un produit, message de commande.

export type Produit = {
  id: string; nom: string; zone: string; unite: string; condTaille: number; condLibelle: string | null;
  fournisseurId: string | null; cible: number; stock: number; ordre: number; archive: boolean; compteLe: string | null;
};
export type Fournisseur = { id: string; nom: string; telephone: string | null; email: string | null; jours: string[]; archive: boolean };
export type Etat = "rupture" | "bas" | "ok";

export const JOURS = ["lun", "mar", "mer", "jeu", "ven", "sam", "dim"] as const;
export const ZONES_PAR_DEFAUT = ["Frigo", "Congélateur", "Sec", "Boissons", "Emballages"];
export const MAX_ZONES = 12;
export const ZONE_MAX_LEN = 24;
export const SANS_FOURNISSEUR = "__sans__";

const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

/** Nombre à la française : 1,5 — sans zéros inutiles. */
export const fmtNum = (n: number) => String(Math.round(n * 100) / 100).replace(".", ",");
/** « 21 septembre 2026 » depuis « 2026-09-21 ». */
export function fmtDate(iso: string | null | undefined): string {
  const [y, m, d] = String(iso ?? "").slice(0, 10).split("-").map(Number);
  return y && m && d ? `${d} ${MOIS[m - 1]} ${y}` : "";
}
/** Lit une quantité tapée au clavier (virgule ou point) ; vide ou illisible → null. */
export function parseQty(raw: string): number | null {
  const s = raw.trim().replace(",", ".");
  if (!/^\d{0,7}(\.\d{0,2})?$/.test(s) || s === "" || s === ".") return null;
  const n = Number(s);
  return Number.isFinite(n) && n <= 1_000_000 ? n : null;
}
export const clampQty = (n: number) => Math.min(1_000_000, Math.max(0, Math.round(n * 100) / 100));

/** Quantité proposée : le besoin (cible − stock), arrondi au colis entier du dessus. */
export function suggestedQty(p: Pick<Produit, "cible" | "stock" | "condTaille">): number {
  const need = Math.max(0, p.cible - p.stock);
  if (need <= 0) return 0;
  const pack = p.condTaille > 0 ? p.condTaille : 1;
  return Math.ceil(Math.round((need / pack) * 1e6) / 1e6) * pack;
}
export function etat(p: Pick<Produit, "cible" | "stock">): Etat {
  if (p.stock <= 0) return "rupture";
  if (p.cible > 0 && p.stock < p.cible) return "bas";
  return "ok";
}

/** Produits à commander, groupés par fournisseur (clé SANS_FOURNISSEUR si aucun) ; `qty` peut remplacer la quantité proposée. */
export function groupToOrder(produits: Produit[], qty: Record<string, number> = {}): Map<string, Produit[]> {
  const out = new Map<string, Produit[]>();
  for (const p of produits) {
    if (p.archive) continue;
    const q = qty[p.id] ?? suggestedQty(p);
    if (q <= 0) continue;
    const k = p.fournisseurId ?? SANS_FOURNISSEUR;
    out.set(k, [...(out.get(k) ?? []), p]);
  }
  return out;
}

/** Produits rangés par zone, dans l'ordre des zones du resto ; les zones inconnues (anciens produits) vont à la fin. */
export function byZone(produits: Produit[], zones: string[]): { zone: string; produits: Produit[] }[] {
  const known = zones.map((z) => ({ zone: z, produits: produits.filter((p) => p.zone === z) }));
  const rest = produits.filter((p) => !zones.includes(p.zone));
  return [...known, ...(rest.length ? [{ zone: "Autres", produits: rest }] : [])].filter((g) => g.produits.length > 0);
}

// ------------------------------------------------------------------------------------------------ zones ---
export const cleanZone = (z: string) => z.replace(/\s+/g, " ").trim().slice(0, ZONE_MAX_LEN);
export function validateZones(zones: string[]): string | null {
  const clean = zones.map(cleanZone).filter(Boolean);
  if (clean.length < 1) return "Garde au moins une zone.";
  if (clean.length > MAX_ZONES) return `${MAX_ZONES} zones au plus.`;
  if (new Set(clean.map((z) => z.toLowerCase())).size !== clean.length) return "Deux zones ont le même nom.";
  return null;
}

// -------------------------------------------------------------------------------------------- messages ---
const INDICATIF = "33"; // France : 06… devient +336…
/** Numéro au format international sans « + » (pour wa.me). */
export function phoneDigits(raw: string | null | undefined): string {
  let s = String(raw ?? "").replace(/[^\d+]/g, "");
  if (!s) return "";
  if (s.startsWith("+")) s = s.slice(1);
  else if (s.startsWith("00")) s = s.slice(2);
  else if (s.startsWith("0")) s = INDICATIF + s.slice(1);
  return s.replace(/\D/g, "");
}
export const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) && s.length <= 120;
export const isPhone = (s: string) => phoneDigits(s).length >= 9 && phoneDigits(s).length <= 15;

export type Ligne = { qty: number; nom: string; condLibelle?: string | null; unite?: string | null };
export function buildMessage(o: { fournisseur: string; resto: string; date: string; livraison?: string | null; lignes: Ligne[] }): string {
  const lignes = o.lignes.filter((l) => l.qty > 0).map((l) => {
    const cond = l.condLibelle || l.unite || "";
    return `- ${fmtNum(l.qty)} x ${l.nom}${cond ? ` (${cond})` : ""}`;
  });
  return [
    `Bonjour ${o.fournisseur || "Fournisseur"}, commande de ${o.resto || "notre établissement"} du ${fmtDate(o.date)} :`,
    ...lignes, "",
    `Livraison souhaitée : ${fmtDate(o.livraison || o.date)}. Merci !`,
  ].join("\n");
}
export type Canal = "whatsapp" | "sms" | "email" | "copie";
export function whatsappLink(phone: string | null | undefined, text: string) {
  const d = phoneDigits(phone);
  return d ? `https://wa.me/${d}?text=${encodeURIComponent(text)}` : `https://wa.me/?text=${encodeURIComponent(text)}`;
}
export function smsLink(phone: string | null | undefined, text: string, ios: boolean) {
  const d = phoneDigits(phone);
  return `sms:${d ? `+${d}` : ""}${ios ? "&" : "?"}body=${encodeURIComponent(text)}`;
}
export const mailtoLink = (email: string | null | undefined, subject: string, text: string) =>
  `mailto:${encodeURIComponent(email ?? "")}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`;
/** Pourquoi on ne peut pas envoyer par ce canal à ce fournisseur (null = possible). */
export function canalError(canal: Canal, f: Fournisseur | null): string | null {
  if (canal === "copie" || !f) return null;
  if ((canal === "whatsapp" || canal === "sms") && !f.telephone) return "Ajoute un numéro à ce fournisseur.";
  if (canal === "email" && !f.email) return "Ajoute un email à ce fournisseur.";
  return null;
}

// --------------------------------------------------------------------- kits de départ (sans coordonnées) ---
/** [nom, zone, unité, taille du colis, libellé du colis, fournisseur, stock cible] — jamais de faux numéro ni de faux email. */
type KitLigne = [string, string, string, number, string, string, number];
export const KITS: Record<string, { label: string; fournisseurs: string[]; produits: KitLigne[] }> = {
  "fast-food": {
    label: "Fast-food",
    fournisseurs: ["Grossiste", "Boulanger", "Produits frais"],
    produits: [
      ["Steak haché 45 g", "Congélateur", "pièce", 48, "carton de 48", "Grossiste", 240],
      ["Steak haché 150 g", "Congélateur", "pièce", 24, "carton de 24", "Grossiste", 96],
      ["Frites surgelées 2,5 kg", "Congélateur", "sac", 4, "carton de 4 sacs", "Grossiste", 16],
      ["Nuggets de poulet 1 kg", "Congélateur", "sachet", 6, "carton de 6", "Grossiste", 12],
      ["Cheddar en tranches 1 kg", "Frigo", "paquet", 6, "carton de 6", "Produits frais", 12],
      ["Salade iceberg", "Frigo", "pièce", 6, "colis de 6", "Produits frais", 12],
      ["Tomates rondes", "Frigo", "kg", 5, "cageot de 5 kg", "Produits frais", 10],
      ["Oignons rouges", "Frigo", "kg", 5, "sac de 5 kg", "Produits frais", 10],
      ["Pain burger sésame", "Sec", "pièce", 48, "carton de 48", "Boulanger", 240],
      ["Pain burger brioché", "Sec", "pièce", 48, "carton de 48", "Boulanger", 96],
      ["Ketchup 5 L", "Sec", "bidon", 2, "carton de 2", "Grossiste", 4],
      ["Mayonnaise 5 L", "Sec", "bidon", 2, "carton de 2", "Grossiste", 4],
      ["Huile de friture 10 L", "Sec", "bidon", 2, "carton de 2", "Grossiste", 6],
      ["Coca-Cola 33 cl", "Boissons", "canette", 24, "pack de 24", "Grossiste", 96],
      ["Eau minérale 50 cl", "Boissons", "bouteille", 24, "pack de 24", "Grossiste", 48],
      ["Gobelet 40 cl + couvercle", "Emballages", "pièce", 500, "carton de 500", "Grossiste", 1000],
      ["Boîte burger kraft", "Emballages", "pièce", 300, "carton de 300", "Grossiste", 900],
      ["Sac papier à emporter", "Emballages", "pièce", 250, "lot de 250", "Grossiste", 500],
    ],
  },
  snack: {
    label: "Snack",
    fournisseurs: ["Grossiste", "Boulanger", "Produits frais"],
    produits: [
      ["Galette à tacos 30 cm", "Sec", "pièce", 48, "carton de 48", "Boulanger", 192],
      ["Pain panini", "Sec", "pièce", 30, "sachet de 30", "Boulanger", 90],
      ["Frites surgelées 2,5 kg", "Congélateur", "sac", 4, "carton de 4 sacs", "Grossiste", 12],
      ["Escalope de poulet marinée", "Congélateur", "kg", 5, "carton de 5 kg", "Grossiste", 15],
      ["Fromage râpé 1 kg", "Frigo", "sachet", 6, "carton de 6", "Produits frais", 12],
      ["Salade iceberg", "Frigo", "pièce", 6, "colis de 6", "Produits frais", 12],
      ["Tomates rondes", "Frigo", "kg", 5, "cageot de 5 kg", "Produits frais", 10],
      ["Huile de friture 10 L", "Sec", "bidon", 2, "carton de 2", "Grossiste", 4],
      ["Coca-Cola 33 cl", "Boissons", "canette", 24, "pack de 24", "Grossiste", 72],
      ["Eau minérale 50 cl", "Boissons", "bouteille", 24, "pack de 24", "Grossiste", 48],
      ["Sac papier à emporter", "Emballages", "pièce", 250, "lot de 250", "Grossiste", 500],
    ],
  },
};
