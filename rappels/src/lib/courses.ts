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
