import { fetchBrand } from "@/lib/brand-server";
import { isSlug } from "@/lib/resto-slug";
import { solidPng } from "@/lib/solid-png";
import { isLaunchName, STARTUP_BG } from "@/lib/startup-images";

export const runtime = "nodejs";

/** Écran de lancement iPhone : fond sombre uni (le même pour tous les restos), à la taille exacte du modèle. L'adresse reste propre au resto. */
export async function GET(_req: Request, ctx: { params: Promise<{ slug: string; file: string }> }) {
  const { slug, file } = await ctx.params;
  if (!isSlug(slug) || !isLaunchName(file)) return new Response("Introuvable", { status: 404 });
  const brand = await fetchBrand(slug);
  if (brand.slug !== slug) return new Response("Introuvable", { status: 404 });
  const m = /^launch-(\d+)x(\d+)\.png$/.exec(file)!;
  const png = solidPng(Number(m[1]), Number(m[2]), STARTUP_BG);
  return new Response(new Uint8Array(png), { headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=300, s-maxage=300" } });
}
