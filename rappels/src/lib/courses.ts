// Module Courses : logique pure, sans réseau.

export type Magasin = { id: string; nom: string; ordre: number; rayons: string[]; fournisseurId: string | null; archive: boolean };

export const MAGASIN_NOM_MAX = 40;
export const MAX_MAGASINS = 20;
export const MAGASINS_PAR_DEFAUT = ["Salamarket", "Inter resto", "Metro", "Candy Market"] as const;
export const RAYONS_PAR_DEFAUT = ["Fruits et légumes", "Boucherie", "Poissonnerie", "Frais", "Surgelés", "Épicerie", "Boissons", "Emballages", "Hygiène", "Autre"] as const;

/** Nom nettoyé comme le fait la base : espaces superflus retirés, 40 caractères au plus. */
export const cleanMagasinNom = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, MAGASIN_NOM_MAX);

/** Pourquoi ce nom ne peut pas être utilisé (null = possible). `autres` = les magasins actifs déjà présents, hors celui qu'on modifie. */
export function validateMagasinNom(nom: string, autres: Pick<Magasin, "nom">[]): string | null {
  const n = cleanMagasinNom(nom);
  if (!n) return "Donne un nom au magasin.";
  if (autres.some((m) => m.nom.trim().toLowerCase() === n.toLowerCase())) return "Ce magasin existe déjà.";
  return null;
}

/** Magasins dans l'ordre d'affichage : les actifs d'abord (par ordre, puis nom), les archivés ensuite. */
export function triMagasins<T extends Pick<Magasin, "ordre" | "nom" | "archive">>(list: T[]): T[] {
  return [...list].sort((a, b) => Number(a.archive) - Number(b.archive) || a.ordre - b.ordre || a.nom.localeCompare(b.nom, "fr"));
}

/** Nouvel ordre après avoir déplacé le magasin d'indice `i` d'un cran (-1 haut, +1 bas) ; liste inchangée au bord. */
export function deplacer<T>(list: T[], i: number, d: -1 | 1): T[] {
  const j = i + d;
  if (i < 0 || i >= list.length || j < 0 || j >= list.length) return list;
  const out = [...list];
  [out[i], out[j]] = [out[j]!, out[i]!];
  return out;
}

// ------------------------------------------------------------------------------------------------ listes ---
export type Statut = "a_acheter" | "achete" | "partiel" | "introuvable" | "rupture" | "trop_cher";
export type Motif = "partiel" | "introuvable" | "rupture" | "trop_cher" | "non_fait";
export type Source = "manuelle" | "stock" | "oubli" | "substitut" | "reporte";
export type Ligne = {
  id: string; magasinId: string; nom: string; qte: number; unite: string; rayon: string; note: string | null;
  statut: Statut; qteAchetee: number | null; prixConstate: number | null; remplacePar: string | null;
  reporte: boolean; motif: Motif | null; source: Source; createdAt: string; photoPath: string | null;
};
export type Article = { id: string; nom: string; unite: string; magasinId: string | null; rayon: string; favori: boolean };

export const UNITES = ["pièce", "kg", "g", "L", "cl", "carton", "sachet", "boîte", "paquet", "botte", "bouteille"] as const;
export const NOM_MAX = 80;
export const MAX_LIGNES = 500;

/** Clé de comparaison d'un nom de produit (casse, espaces et accents ignorés). */
export const normNom = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
export const cleanNom = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, NOM_MAX);

/** Pourquoi ce produit ne peut pas être ajouté (null = possible). */
export function validateLigne(nom: string, qte: number | null): string | null {
  if (!cleanNom(nom)) return "Donne un nom au produit.";
  if (qte === null || !(qte > 0)) return "Indique une quantité.";
  if (qte > 100000) return "Quantité trop grande.";
  return null;
}

/** Produits groupés par rayon, dans l'ordre des rayons du magasin ; les rayons inconnus viennent ensuite ; les rayons vides sont omis. */
export function grouperParRayon<T extends { rayon: string }>(lignes: T[], rayons: string[]): { rayon: string; lignes: T[] }[] {
  const rank = new Map(rayons.map((r, i) => [r, i]));
  const by = new Map<string, T[]>();
  for (const l of lignes) by.set(l.rayon, [...(by.get(l.rayon) ?? []), l]);
  return [...by.entries()]
    .sort(([a], [b]) => (rank.get(a) ?? 1e6) - (rank.get(b) ?? 1e6) || a.localeCompare(b, "fr"))
    .map(([rayon, list]) => ({ rayon, lignes: list }));
}

/** Où j'en suis : produits traités (achetés ou signalés) sur le total. */
export function progression(lignes: Pick<Ligne, "statut">[]): { fait: number; total: number; pct: number } {
  const fait = lignes.filter((l) => l.statut !== "a_acheter").length;
  return { fait, total: lignes.length, pct: lignes.length ? Math.round((fait / lignes.length) * 100) : 0 };
}

/** Suggestions pendant la frappe : favoris d'abord, puis ceux qui commencent par la saisie, puis ceux qui la contiennent. */
export function suggestions(articles: Article[], saisie: string, limit = 6, exclus: string[] = []): Article[] {
  const q = normNom(saisie);
  const out = new Set(exclus.map(normNom));
  const pool = articles.filter((a) => !out.has(normNom(a.nom)));
  const score = (a: Article) => {
    const n = normNom(a.nom);
    if (!q) return a.favori ? 0 : 9;
    if (n.startsWith(q)) return a.favori ? 0 : 1;
    if (n.includes(q)) return a.favori ? 2 : 3;
    return 9;
  };
  return pool.filter((a) => score(a) < 9).sort((a, b) => score(a) - score(b) || a.nom.localeCompare(b.nom, "fr")).slice(0, limit);
}

/** Lecture d'un nombre tapé (« 2,5 »). */
export function parseNombre(raw: string): number | null {
  const s = raw.trim().replace(",", ".");
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(s)) return null;
  const n = Number(s);
  return n > 0 ? n : null;
}
export const fmtQte = (n: number) => String(Math.round(n * 100) / 100).replace(".", ",");

// ------------------------------------------------------------------------------------------ compte rendu ---
export type RapportAchete = { nom: string; qte: number; unite: string; achetee: number; remplace_par: string | null; ligne?: string; produit?: string | null };
export type RapportManquant = { ligne: string; nom: string; qte: number; unite: string; motif: Motif; achetee: number | null; reste: number; prix: number | null };
export type Decision = { d: "racheter" | "reporter" | "supprimer"; vers: string | null };
export type Sortie = {
  id: string; magasinId: string | null; magasinNom: string; parId: string | null; parPrenom: string | null; termineeLe: string;
  achetes: RapportAchete[]; manquants: RapportManquant[]; decisions: Record<string, Decision>; aTraiter: number;
};

export const MOTIF_LABEL: Record<Motif, string> = { partiel: "En partie", introuvable: "Introuvable", rupture: "En rupture", trop_cher: "Trop cher", non_fait: "Pas fait" };

/** Texte prêt à envoyer au responsable (WhatsApp, SMS, copie). `quand` = date et heure déjà mises en forme. */
export function buildRapport(s: Pick<Sortie, "magasinNom" | "parPrenom" | "achetes" | "manquants">, quand: string): string {
  const lignes: string[] = [`Courses ${s.magasinNom} — ${quand}${s.parPrenom ? ` (${s.parPrenom})` : ""}`];
  const q = (n: number, u: string) => `${fmtQte(n)} ${u}`;
  const remplaces = s.achetes.filter((a) => a.remplace_par);
  lignes.push("", `Acheté (${s.achetes.length}) : ${s.achetes.length ? s.achetes.map((a) => `${a.nom} ${q(a.achetee, a.unite)}`).join(", ") : "rien"}`);
  if (s.manquants.length) {
    lignes.push("", `Manquant (${s.manquants.length}) :`);
    for (const m of s.manquants) {
      const detail = m.motif === "partiel" ? `en partie (${fmtQte(m.achetee ?? 0)} sur ${q(m.qte, m.unite)})` : MOTIF_LABEL[m.motif].toLowerCase();
      lignes.push(`- ${m.nom} : ${detail}${m.motif === "trop_cher" && m.prix != null ? ` (vu à ${fmtQte(m.prix)} €)` : ""}`);
    }
  } else lignes.push("", "Rien ne manque.");
  if (remplaces.length) lignes.push("", `Remplacé : ${remplaces.map((a) => `${a.nom} → ${a.remplace_par}`).join(", ")}`);
  return lignes.join("\n");
}

// ------------------------------------------------------------------------------------------------ journal ---
export type JournalLigne = { at: string; prenom: string | null; action: string; details: Record<string, unknown> };

const ACTIONS: Record<string, string> = {
  module_allume: "a activé Courses", module_eteint: "a éteint Courses", acces_donne: "a donné l'accès à Courses", acces_retire: "a retiré l'accès à Courses",
  magasins_crees: "magasins de départ créés", magasin_cree: "a ajouté le magasin", magasin_modifie: "a modifié le magasin", magasin_archive: "a archivé le magasin",
  magasin_restaure: "a restauré le magasin", magasins_ordonnes: "a réordonné les magasins", rayons_modifies: "a modifié les rayons d'un magasin",
  ligne_ajoutee: "a ajouté", ligne_fusionnee: "a ajouté (quantité additionnée)", ligne_modifiee: "a modifié", ligne_deplacee: "a déplacé", ligne_supprimee: "a supprimé",
  favori_defini: "a changé un favori", propositions_ajoutees: "a ajouté les produits en alerte au stock",
  action_achete: "a acheté", action_partiel: "a acheté en partie", action_introuvable: "n'a pas trouvé", action_rupture: "a signalé en rupture",
  action_trop_cher: "a trouvé trop cher", action_remplace: "a remplacé", action_annule: "a annulé un achat sur", action_ajout: "a ajouté un oubli :",
  action_prix: "a noté un prix", photo_ajoutee: "a ajouté une photo", photo_retiree: "a retiré une photo", ticket_ajoute: "a ajouté le ticket de caisse", ticket_retire: "a retiré le ticket de caisse",
  stock_applique: "a ajouté les achats au stock", stock_ignore: "a laissé le stock tel quel",
  courses_terminees: "a terminé les courses", decision_racheter: "a décidé de racheter ailleurs", decision_reporter: "a décidé de reporter", decision_supprimer: "a décidé de supprimer",
};

/** Une ligne du journal en français (« Max a acheté Tomates »). */
export function journalTexte(j: JournalLigne): string {
  const d = j.details ?? {};
  const cible = [d.nom, d.magasin].find((v) => typeof v === "string" && v) as string | undefined;
  return `${j.prenom ?? "Quelqu'un"} ${ACTIONS[j.action] ?? j.action.replace(/_/g, " ")}${cible ? ` ${cible}` : ""}`;
}

// -------------------------------------------------------------------------------------------- saisie rapide ---
const NOMBRES: Record<string, number> = {
  zero: 0, un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, onze: 11, douze: 12, treize: 13, quatorze: 14,
  quinze: 15, seize: 16, vingt: 20, trente: 30, quarante: 40, cinquante: 50, demi: 0.5, demie: 0.5,
};
const UNITES_DITES: [RegExp, string][] = [
  [/^(kilos?|kilogrammes?|kgs?)$/, "kg"], [/^(grammes?|gr?)$/, "g"], [/^(litres?|l)$/, "L"], [/^(centilitres?|cl)$/, "cl"],
  [/^cartons?$/, "carton"], [/^sachets?$/, "sachet"], [/^(boites?|boîtes?)$/, "boîte"], [/^paquets?$/, "paquet"], [/^bottes?$/, "botte"],
  [/^bouteilles?$/, "bouteille"], [/^(pieces?|pièces?|unites?|unités?)$/, "pièce"],
];
export type Dictee = { qte: number | null; unite: string | null; nom: string };

/** « 2 kg de tomates », « deux bouteilles d'huile », « trois citrons » → quantité, unité et nom (ce qui n'est pas reconnu reste dans le nom). */
export function parseDictee(raw: string): Dictee {
  const texte = raw.replace(/\s+/g, " ").trim();
  const m = /^(\d+(?:[.,]\d+)?|[a-zéèêûîô]+)(?:\s*)(.*)$/i.exec(texte);
  let qte: number | null = null;
  let reste = texte;
  if (m) {
    const w = m[1]!.toLowerCase();
    const n = /^\d/.test(w) ? Number(w.replace(",", ".")) : NOMBRES[w];
    if (n !== undefined && n > 0 && n <= 100000) { qte = n; reste = m[2]!.trim(); }
  }
  let unite: string | null = null;
  if (qte !== null) {
    const u = /^([a-zéèêûîôç]+)\b\s*(.*)$/i.exec(reste);
    const hit = u ? UNITES_DITES.find(([re]) => re.test(u[1]!.toLowerCase())) : undefined;
    if (hit && u) { unite = hit[1]; reste = u[2]!.trim(); }
    reste = reste.replace(/^(de |du |des |d['’])\s*/i, "").trim();
  }
  const nom = cleanNom(reste || texte);
  return { qte, unite, nom: nom ? nom[0]!.toUpperCase() + nom.slice(1) : nom };
}

// ------------------------------------------------------------------------------------------------ dépenses ---
export type SortiePrive = { sortieId: string; total: number | null; ticketPath: string | null; stockDecision: "applique" | "ignore" | null };
export type Depense = { termineeLe: string; magasinNom: string; total: number };

/** Le mois civil (« 2026-12 ») d'une date, à l'heure de Paris. */
export const moisDe = (iso: string) => new Date(iso).toLocaleDateString("fr-CA", { timeZone: "Europe/Paris" }).slice(0, 7);

/** Total par mois sur les `nb` derniers mois (du plus ancien au plus récent), mois sans achat compris. */
export function depensesParMois(items: Depense[], now: Date, nb = 6): { mois: string; total: number; nb: number }[] {
  const [y, mo] = moisDe(now.toISOString()).split("-").map(Number) as [number, number];
  const out: { mois: string; total: number; nb: number }[] = [];
  for (let i = nb - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(y, mo - 1 - i, 1));
    out.push({ mois: `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`, total: 0, nb: 0 });
  }
  for (const it of items) {
    const row = out.find((r) => r.mois === moisDe(it.termineeLe));
    if (row) { row.total = Math.round((row.total + it.total) * 100) / 100; row.nb += 1; }
  }
  return out;
}
/** Total par magasin pour un mois (« 2026-12 »), le plus dépensier d'abord. */
export function depensesParMagasin(items: Depense[], mois: string): { magasin: string; total: number; nb: number }[] {
  const by = new Map<string, { magasin: string; total: number; nb: number }>();
  for (const it of items) {
    if (moisDe(it.termineeLe) !== mois) continue;
    const r = by.get(it.magasinNom) ?? { magasin: it.magasinNom, total: 0, nb: 0 };
    r.total = Math.round((r.total + it.total) * 100) / 100;
    r.nb += 1;
    by.set(it.magasinNom, r);
  }
  return [...by.values()].sort((a, b) => b.total - a.total || a.magasin.localeCompare(b.magasin, "fr"));
}
export const fmtEuro = (n: number) => `${n.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
/** « décembre 2026 » à partir de « 2026-12 ». */
export const moisLabel = (mois: string) => new Date(`${mois}-01T12:00:00Z`).toLocaleDateString("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" });
