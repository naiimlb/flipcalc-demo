// Module Courses : photos de produits et tickets de caisse (bucket privé « courses-photos », un dossier par resto).
import { getSupabase } from "./supabase";

const BUCKET = "courses-photos";
export const PHOTO_MAX_BYTES = 2 * 1024 * 1024;
export type Dossier = "photos" | "tickets";

/** Chemin d'un fichier : `{resto}/{dossier}/{id}.jpg` (le même format est vérifié par la base). */
export const cheminFichier = (restoId: string, dossier: Dossier, id: string) => `${restoId}/${dossier}/${id}.jpg`;

async function decode(file: Blob): Promise<{ w: number; h: number; draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void }> {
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

/** Réduit la photo sur le téléphone (1280 px au plus, JPEG) pour qu'elle reste légère, même avec un réseau faible. */
export async function compresserImage(file: File, max = 1280, quality = 0.7): Promise<Blob> {
  let src;
  try { src = await decode(file); } catch { throw new Error("Image illisible. Essaie une autre photo."); }
  const k = Math.min(1, max / Math.max(src.w, src.h));
  const w = Math.max(1, Math.round(src.w * k));
  const h = Math.max(1, Math.round(src.h * k));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Impossible de traiter la photo sur ce téléphone.");
  src.draw(ctx, w, h);
  const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", quality));
  if (!blob) throw new Error("Impossible de traiter la photo sur ce téléphone.");
  if (blob.size > PHOTO_MAX_BYTES) throw new Error("Photo trop lourde. Rapproche-toi du produit.");
  return blob;
}

/** Envoie la photo dans le dossier du resto et renvoie son chemin. */
export async function envoyerFichier(restoId: string, dossier: Dossier, blob: Blob, id: string): Promise<string> {
  const path = cheminFichier(restoId, dossier, id);
  const { error } = await getSupabase().storage.from(BUCKET).upload(path, blob, { contentType: "image/jpeg", cacheControl: "3600", upsert: false });
  if (error) throw new Error(/row-level|not allowed|unauthorized|403/i.test(error.message) ? "Tu n'as pas accès à Courses." : "Envoi impossible. Réessaie.");
  return path;
}

/** Adresse temporaire (1 h) pour afficher un fichier privé ; null si indisponible (hors ligne, pas le droit). */
export async function urlSignee(path: string): Promise<string | null> {
  try {
    const { data, error } = await getSupabase().storage.from(BUCKET).createSignedUrl(path, 3600);
    return error ? null : data.signedUrl;
  } catch {
    return null;
  }
}

/** Supprime un ancien fichier. Sans gravité si ça échoue. */
export async function retirerFichier(path: string): Promise<void> {
  try { await getSupabase().storage.from(BUCKET).remove([path]); } catch { /* un vieux fichier qui reste ne gêne personne */ }
}
