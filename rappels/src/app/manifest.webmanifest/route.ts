import { cookies } from "next/headers";
import { FALLBACK_BRAND } from "@/lib/brand";
import { fetchBrand } from "@/lib/brand-server";
import { manifestResponse } from "@/lib/resto-manifest";
import { RESTO_COOKIE, slugOr } from "@/lib/resto-slug";

/** Manifeste de l'adresse historique : celui du resto de ce téléphone (cookie), sinon celui de l'app neutre. Aucun resto n'est favorisé. */
export async function GET() {
  const slug = slugOr((await cookies()).get(RESTO_COOKIE)?.value);
  return manifestResponse(slug ? await fetchBrand(slug) : FALLBACK_BRAND, true);
}
