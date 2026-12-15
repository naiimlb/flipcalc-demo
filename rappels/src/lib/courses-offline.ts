// Mode magasin : copie locale de la liste + file d'actions rejouables. Logique pure (le stockage est injecté), sans réseau.
// Chaque action a un identifiant : envoyée deux fois (réseau coupé en plein envoi), la base ne l'applique qu'une fois.
import type { Ligne, Source } from "./courses";

export type CAction =
  | { id: string; at: string; t: "achete" | "introuvable" | "rupture" | "annule"; ligne: string }
  | { id: string; at: string; t: "partiel"; ligne: string; qte: number }
  | { id: string; at: string; t: "trop_cher"; ligne: string; prix: number | null }
  | { id: string; at: string; t: "remplace"; ligne: string; par: string }
  | { id: string; at: string; t: "prix"; ligne: string; prix: number | null }
  | { id: string; at: string; t: "ajout"; ligne: string; magasin: string; nom: string; qte: number; unite: string; rayon: string; note?: string | null; source?: Source }
  | { id: string; at: string; t: "modifie"; ligne: string; nom: string; qte: number; unite: string; rayon: string; note: string | null }
  | { id: string; at: string; t: "supprime"; ligne: string };

export const BATCH = 50;

export const newId = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : "00000000-0000-4000-8000-" + Math.random().toString(16).slice(2, 14).padEnd(12, "0"));

/** Applique UNE action à la liste affichée (même sens que la base : courses_appliquer). Action sur un produit absent : sans effet. */
export function appliquerLocal(lignes: Ligne[], a: CAction): Ligne[] {
  if (a.t === "ajout") {
    if (lignes.some((l) => l.id === a.ligne)) return lignes;
    const l: Ligne = {
      id: a.ligne, magasinId: a.magasin, nom: a.nom, qte: a.qte, unite: a.unite, rayon: a.rayon, note: a.note ?? null, statut: "a_acheter",
      qteAchetee: null, prixConstate: null, remplacePar: null, reporte: false, motif: null, source: a.source ?? "oubli", createdAt: a.at, photoPath: null,
    };
    return [...lignes, l];
  }
  if (a.t === "supprime") return lignes.some((l) => l.id === a.ligne) ? lignes.filter((l) => l.id !== a.ligne) : lignes;
  return lignes.map((l) => {
    if (l.id !== a.ligne) return l;
    switch (a.t) {
      case "modifie": return { ...l, nom: a.nom, qte: a.qte, unite: a.unite, rayon: a.rayon, note: a.note };
      case "achete": return { ...l, statut: "achete", qteAchetee: l.qte, motif: null, prixConstate: null, remplacePar: null };
      case "partiel": return a.qte >= l.qte
        ? { ...l, statut: "achete", qteAchetee: l.qte, motif: null }
        : { ...l, statut: "partiel", qteAchetee: a.qte, motif: "partiel", prixConstate: null, remplacePar: null };
      case "introuvable":
      case "rupture": return { ...l, statut: a.t, qteAchetee: 0, motif: a.t, prixConstate: null, remplacePar: null };
      case "trop_cher": return { ...l, statut: "trop_cher", qteAchetee: 0, motif: "trop_cher", prixConstate: a.prix, remplacePar: null };
      case "remplace": return { ...l, statut: "achete", qteAchetee: l.qte, motif: null, prixConstate: null, remplacePar: a.par };
      case "prix": return l; // le prix payé est privé : il part au serveur mais ne s'affiche pas ici
      case "annule": return { ...l, statut: "a_acheter", qteAchetee: null, motif: null, prixConstate: null, remplacePar: null };
    }
  });
}

/** La liste telle qu'elle doit s'afficher : la copie du serveur, plus les actions pas encore envoyées, dans l'ordre. */
export const appliquerFile = (lignes: Ligne[], file: CAction[]) => file.reduce(appliquerLocal, lignes);

// ------------------------------------------------------------------------------------------------ stockage ---
export type KV = Pick<Storage, "getItem" | "setItem" | "removeItem">;
export const cleFile = (userId: string, magasinId: string) => `hb-courses:${userId}:${magasinId}:file`;
export const cleCopie = (userId: string, magasinId: string) => `hb-courses:${userId}:${magasinId}:copie`;

function lire<T>(kv: KV, key: string, fallback: T): T {
  try {
    const raw = kv.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function ecrire(kv: KV, key: string, v: unknown): boolean {
  try { kv.setItem(key, JSON.stringify(v)); return true; } catch { return false; }
}

export const chargerFile = (kv: KV, key: string): CAction[] => {
  const f = lire<unknown>(kv, key, []);
  return Array.isArray(f) ? (f as CAction[]).filter((a) => a && typeof a.id === "string" && typeof a.t === "string") : [];
};
export function ajouterFile(kv: KV, key: string, a: CAction): CAction[] {
  const f = [...chargerFile(kv, key), a];
  ecrire(kv, key, f);
  return f;
}
export function retirerFile(kv: KV, key: string, ids: string[]): CAction[] {
  const gone = new Set(ids);
  const f = chargerFile(kv, key).filter((a) => !gone.has(a.id));
  if (f.length) ecrire(kv, key, f);
  else { try { kv.removeItem(key); } catch { /* rien */ } }
  return f;
}

// Une seule file et un seul cache par personne et par resto (tous les magasins ensemble).
export const cleFileGlobale = (userId: string, restoId: string) => `hb-courses:${userId}:${restoId}:queue`;
export const cleCache = (userId: string, restoId: string) => `hb-courses:${userId}:${restoId}:cache`;
export const cleTerminer = (userId: string, restoId: string) => `hb-courses:${userId}:${restoId}:terminer`;
export const cleEnCours = (userId: string, restoId: string) => `hb-courses:${userId}:${restoId}:encours`;
export const cleDernier = (userId: string, restoId: string) => `hb-courses:${userId}:${restoId}:dernier`;

/** Ce que le téléphone garde pour s'ouvrir tout de suite, même sans réseau. */
export type Cache = { info: { actif: boolean; responsable: boolean } | null; magasins: unknown[] | null; lignes: Ligne[] | null; articles: unknown[]; recents: unknown[]; at: string };
export const chargerCache = (kv: KV, key: string): Cache | null => {
  const c = lire<Cache | null>(kv, key, null);
  return c && typeof c === "object" ? c : null;
};
export const sauverCache = (kv: KV, key: string, c: Omit<Cache, "at">, now = new Date()) => ecrire(kv, key, { ...c, at: now.toISOString() } satisfies Cache);

/** Fin des courses demandée pendant que le téléphone n'avait pas de réseau : envoyée une seule fois (même clé) au retour du réseau. */
export type TermineEnFile = { cle: string; magasinId: string; at: string };
export const chargerTerminer = (kv: KV, key: string): TermineEnFile[] => {
  const f = lire<unknown>(kv, key, []);
  return Array.isArray(f) ? (f as TermineEnFile[]).filter((t) => t && typeof t.cle === "string" && typeof t.magasinId === "string") : [];
};
export function sauverTerminer(kv: KV, key: string, list: TermineEnFile[]) {
  if (list.length) ecrire(kv, key, list);
  else { try { kv.removeItem(key); } catch { /* rien */ } }
}

/** Anciennes files (une par magasin, avant l'écran unique) : on les reprend dans la file unique pour ne rien perdre. */
export function reprendreAnciennesFiles(kv: KV & { length?: number; key?: (i: number) => string | null }, userId: string, fileKey: string): CAction[] {
  const n = kv.length ?? 0;
  const keys: string[] = [];
  for (let i = 0; i < n; i++) {
    const k = kv.key?.(i);
    if (k && k.startsWith(`hb-courses:${userId}:`) && k.endsWith(":file") && k.split(":").length === 4) keys.push(k);
  }
  let out: CAction[] = [];
  for (const k of keys) {
    const f = chargerFile(kv, k);
    if (f.length) out = [...out, ...f];
    try { kv.removeItem(k); } catch { /* rien */ }
  }
  if (out.length) for (const a of out) ajouterFile(kv, fileKey, a);
  return out;
}

export type Copie = { lignes: Ligne[]; at: string };
export const chargerCopie = (kv: KV, key: string): Copie | null => {
  const c = lire<Copie | null>(kv, key, null);
  return c && Array.isArray(c.lignes) ? c : null;
};
export const sauverCopie = (kv: KV, key: string, lignes: Ligne[], now = new Date()) => ecrire(kv, key, { lignes, at: now.toISOString() } satisfies Copie);

// ------------------------------------------------------------------------------------------------ envoi ---
export type Envoi = { restantes: CAction[]; echec: Error | null };

/**
 * Envoie la file par lots, dans l'ordre. `send` renvoie les identifiants traités (appliqués, déjà vus ou ignorés) ; ils sortent de la file.
 * Au premier échec (réseau coupé), on s'arrête : tout ce qui n'est pas confirmé reste dans la file, rien n'est perdu ni réordonné.
 */
export async function envoyerFile(file: CAction[], send: (lot: CAction[]) => Promise<string[]>, onTraitees?: (ids: string[]) => void): Promise<Envoi> {
  let reste = [...file];
  while (reste.length) {
    const lot = reste.slice(0, BATCH);
    try {
      const ids = new Set(await send(lot));
      // Une action absente de la réponse reste en file (elle sera renvoyée) ; seules les confirmées sortent.
      const faites = lot.filter((a) => ids.has(a.id)).map((a) => a.id);
      if (faites.length === 0) return { restantes: reste, echec: new Error("aucune action confirmée") };
      onTraitees?.(faites);
      reste = reste.filter((a) => !ids.has(a.id));
    } catch (e) {
      return { restantes: reste, echec: e instanceof Error ? e : new Error(String(e)) };
    }
  }
  return { restantes: [], echec: null };
}
