import { fetchBrand } from "@/lib/brand-server";
import { manifestResponse } from "@/lib/resto-manifest";
import { isSlug } from "@/lib/resto-slug";

/** Manifeste de l'app installée POUR CE RESTO : son nom sous l'icône, ses couleurs, son icône. Un slug inconnu = 404. */
export async function GET(_req: Request, ctx: { params: Promise<{ slug: string }> }) {
  const { slug } = await ctx.params;
  if (!isSlug(slug)) return new Response("Introuvable", { status: 404 });
  const brand = await fetchBrand(slug);
  if (brand.slug !== slug) return new Response("Introuvable", { status: 404 });
  return manifestResponse(brand);
}
