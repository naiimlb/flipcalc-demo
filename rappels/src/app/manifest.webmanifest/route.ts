import { fetchBrand } from "@/lib/brand-server";
import { manifestResponse } from "@/lib/resto-manifest";

/** Manifeste du resto par défaut (adresse historique « /manifest.webmanifest » : les installations existantes de #hb). */
export async function GET() {
  return manifestResponse(await fetchBrand());
}
