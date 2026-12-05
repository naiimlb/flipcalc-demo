import { FALLBACK_BRAND, parseBrand, type Brand } from "./brand";

/**
 * Marque d'un resto (par défaut : le resto « par défaut » de la base), lue côté serveur pour la page de démarrage, le manifeste
 * et le titre de l'app. Relue toutes les 5 minutes ; si la base ne répond pas, marque neutre (jamais d'erreur).
 */
export async function fetchBrand(slug?: string): Promise<Brand> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return FALLBACK_BRAND;
  try {
    const res = await fetch(`${url}/rest/v1/rpc/brand_public${slug ? `?p_slug=${encodeURIComponent(slug)}` : ""}`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` },
      next: { revalidate: 300 },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return FALLBACK_BRAND;
    const row = (await res.json()) as unknown;
    return row ? parseBrand(row as Parameters<typeof parseBrand>[0]) : FALLBACK_BRAND;
  } catch {
    return FALLBACK_BRAND;
  }
}
