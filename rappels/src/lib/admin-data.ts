"use client";

import { LOGO_MAX_BYTES, logoSize, parseRules, type Hours, type Rules } from "./admin";
import { parseBrand, type Brand } from "./brand";
import { getSupabase } from "./supabase";

// Écran admin : tout passe par des fonctions SQL qui vérifient le droit sur CE resto (supabase/schema.sql, « ÉCRAN ADMIN »).

export type Fiche = {
  id: string;
  slug: string;
  nom: string;
  sigle: string;
  logoUrl: string | null;
  couleurs: unknown;
  brand: Brand;
  fuseau: string;
  hours: Hours;
  categories: string[]; // sans « Autre »
  inscriptionLibre: boolean;
  actif: boolean;
  parDefaut: boolean;
  rules: Rules;
  nbMembres: number;
  nbResponsables: number;
  tachesParCategorie: Record<string, number>;
  stockActif: boolean;
  zonesStock: string[];
  produitsParZone: Record<string, number>;
  coursesActif: boolean;
};
export type RestoRow = { id: string; slug: string; nom: string; sigle: string; brand: Brand; actif: boolean; parDefaut: boolean; nbMembres: number; nbResponsables: number; createdAt: string };

function fail(e: { message?: string; code?: string }): never {
  const m = e.message ?? "";
  if (e.code === "42501") throw new Error("Réservé au responsable de ce resto.");
  if (e.code === "22023" || e.code === "23514") throw new Error(m.charAt(0).toUpperCase() + m.slice(1).replace(/\.?$/, "."));
  if (!e.code && /failed to fetch|load failed|network/i.test(m)) throw new Error("Pas de réseau : réessaie dans un instant.");
  throw new Error("Impossible pour le moment. Réessaie.");
}
async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await getSupabase().rpc(fn, args);
  if (error) fail(error);
  return data as T;
}

type FicheRow = {
  id: string; slug: string; nom: string; sigle: string; logo_url: string | null; couleurs: unknown; fuseau: string;
  ouverture_min: number; fin_service_min: number; prep_min: number; releve_min: number; categories: string[]; inscription_libre: boolean; actif: boolean; par_defaut: boolean;
  rules: unknown; nb_membres: number; nb_responsables: number; taches_par_categorie: Record<string, number> | null;
  stock_actif?: boolean; zones_stock?: string[]; produits_par_zone?: Record<string, number> | null; courses_actif?: boolean;
};
const toFiche = (r: FicheRow): Fiche => ({
  id: r.id, slug: r.slug, nom: r.nom, sigle: r.sigle, logoUrl: r.logo_url, couleurs: r.couleurs, brand: parseBrand(r),
  fuseau: r.fuseau, hours: { open: r.ouverture_min, end: r.fin_service_min, prep: r.prep_min, handover: r.releve_min },
  categories: (r.categories ?? []).filter((c) => c !== "Autre"), inscriptionLibre: r.inscription_libre, actif: r.actif, parDefaut: r.par_defaut,
  rules: parseRules(r.rules), nbMembres: Number(r.nb_membres), nbResponsables: Number(r.nb_responsables), tachesParCategorie: r.taches_par_categorie ?? {},
  stockActif: r.stock_actif === true, zonesStock: r.zones_stock ?? [], produitsParZone: r.produits_par_zone ?? {}, coursesActif: r.courses_actif === true,
});

export const isPlatformAdmin = () => rpc<boolean>("is_platform_admin").then((v) => v === true, () => false);
export const fetchFiche = async (id: string): Promise<Fiche> => toFiche(await rpc<FicheRow>("resto_fiche", { p_resto: id }));
export const saveIdentity = (id: string, v: { nom: string; sigle: string; logoUrl: string | null; couleur: string | null }) =>
  rpc<void>("resto_update_identity", { p_resto: id, p_nom: v.nom, p_sigle: v.sigle, p_logo_url: v.logoUrl, p_couleur: v.couleur });
export const saveHours = (id: string, fuseau: string, h: Hours) =>
  rpc<void>("resto_update_hours", { p_resto: id, p_fuseau: fuseau, p_ouverture: h.open, p_fin: h.end, p_prep: h.prep, p_releve: h.handover });
export const saveRules = (id: string, rules: Rules) => rpc<void>("resto_set_rules", { p_resto: id, p_rules: rules });
/** Module stock du resto : allumé ou non, et ses zones (une zone encore utilisée ne peut pas être retirée). */
export const saveStockOption = (id: string, actif: boolean, zones: string[]) => rpc<void>("resto_set_stock", { p_resto: id, p_actif: actif, p_zones: zones });
export const saveCategories = (id: string, cats: string[], renames: Record<string, string>) => rpc<void>("resto_set_categories", { p_resto: id, p_cats: cats, p_renames: renames });

export async function listRestos(): Promise<RestoRow[]> {
  type R = { id: string; slug: string; nom: string; sigle: string; couleurs: unknown; actif: boolean; par_defaut: boolean; nb_membres: number; nb_responsables: number; created_at: string };
  return ((await rpc<R[]>("admin_restos_list")) ?? []).map((r) => ({
    id: r.id, slug: r.slug, nom: r.nom, sigle: r.sigle, brand: parseBrand({ slug: r.slug, nom: r.nom, sigle: r.sigle, couleurs: r.couleurs }),
    actif: r.actif, parDefaut: r.par_defaut, nbMembres: Number(r.nb_membres), nbResponsables: Number(r.nb_responsables), createdAt: r.created_at,
  }));
}
export const createResto = (v: { nom: string; slug: string; sigle: string; couleur: string | null }) =>
  rpc<{ id: string; slug: string; code: string; expires_at: string }>("admin_resto_create", { p_nom: v.nom, p_slug: v.slug, p_sigle: v.sigle, p_couleur: v.couleur });
export const inviteResponsable = (restoId: string) => rpc<{ code: string; expires_at: string }>("admin_invite_responsable", { p_resto: restoId });

// ----- logo : réduit sur le téléphone, puis rangé dans le dossier du resto -----
async function decode(file: File): Promise<{ w: number; h: number; draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void }> {
  if (typeof createImageBitmap === "function") {
    const bmp = await createImageBitmap(file);
    return { w: bmp.width, h: bmp.height, draw: (ctx, w, h) => ctx.drawImage(bmp, 0, 0, w, h) };
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, ko) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => ko(new Error("image illisible"));
      i.src = url;
    });
    return { w: img.naturalWidth, h: img.naturalHeight, draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h) };
  } finally {
    URL.revokeObjectURL(url);
  }
}
/** Réduit l'image (512 px au plus) et la ré-encode en PNG, ou en WebP si le PNG dépasse 1 Mo. */
export async function prepareLogo(file: File): Promise<{ blob: Blob; ext: "png" | "webp" }> {
  let src;
  try {
    src = await decode(file);
  } catch {
    throw new Error("Image illisible. Essaie un autre fichier.");
  }
  const { w, h } = logoSize(src.w, src.h);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Impossible de traiter l'image sur ce téléphone.");
  src.draw(ctx, w, h);
  const toBlob = (type: string, q?: number) => new Promise<Blob | null>((ok) => canvas.toBlob(ok, type, q));
  const png = await toBlob("image/png");
  if (png && png.size <= LOGO_MAX_BYTES) return { blob: png, ext: "png" };
  const webp = await toBlob("image/webp", 0.85);
  if (webp && webp.size <= LOGO_MAX_BYTES && webp.type === "image/webp") return { blob: webp, ext: "webp" };
  throw new Error("Logo trop lourd même réduit. Choisis une image plus simple.");
}
/** Envoie le logo dans le dossier du resto et renvoie son adresse publique. Les anciens logos sont supprimés ensuite. */
export async function uploadLogo(restoId: string, file: File): Promise<string> {
  const { blob, ext } = await prepareLogo(file);
  const sb = getSupabase();
  const path = `${restoId}/logo-${Date.now()}.${ext}`;
  const { error } = await sb.storage.from("logos").upload(path, blob, { contentType: blob.type, cacheControl: "31536000", upsert: false });
  if (error) throw new Error(/row-level|not allowed|unauthorized|403/i.test(error.message) ? "Réservé au responsable de ce resto." : "Envoi impossible. Réessaie.");
  return sb.storage.from("logos").getPublicUrl(path).data.publicUrl;
}
/** Supprime les fichiers du dossier du resto sauf `keep` (nom de fichier, ou null pour tout retirer). Sans gravité si ça échoue. */
export async function cleanLogos(restoId: string, keepUrl: string | null): Promise<void> {
  try {
    const sb = getSupabase();
    const { data } = await sb.storage.from("logos").list(restoId, { limit: 100 });
    const keep = keepUrl ? decodeURIComponent(keepUrl.split("/").pop() ?? "") : null;
    const old = (data ?? []).filter((f) => f.name !== keep).map((f) => `${restoId}/${f.name}`);
    if (old.length) await sb.storage.from("logos").remove(old);
  } catch {
    /* un vieux fichier qui reste ne gêne personne */
  }
}
