import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { clientCookieOptions, spaceOfPath, type Space } from "./space";

// Seules la clé « anon / publishable » (publique par conception) est utilisée dans le navigateur.
// La sécurité vient des règles RLS de la base (supabase/schema.sql), jamais de cette clé.
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export const isSupabaseConfigured = !!url && !!anonKey;

const clients: Partial<Record<Space, SupabaseClient>> = {};
/** Espace de la page affichée (côté navigateur) ; côté serveur, jamais de session ici. */
const currentSpace = (): Space => (typeof window === "undefined" ? "resto" : spaceOfPath(window.location.pathname));

export function getSupabase(): SupabaseClient {
  if (!url || !anonKey) throw new Error("Supabase n'est pas configuré");
  // La session vit dans des COOKIES (lus aussi par le proxy du serveur, qui les renouvelle à chaque visite) et se renouvelle toute seule
  // en silence : on ne revient jamais à l'écran de connexion tant qu'on ne se déconnecte pas.
  // Deux espaces, deux sessions : l'app des restos (400 jours) et l'espace super admin /super (8 h) ont chacun leur cookie.
  const space = currentSpace();
  return (clients[space] ??= createBrowserClient(url, anonKey, {
    cookieOptions: clientCookieOptions(space),
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: space === "resto" },
  }));
}

/** Référence du projet Supabase (début de l'URL), utilisée dans le nom des cookies et de l'ancien stockage local. */
export function supabaseRef(): string {
  try {
    return new URL(url ?? "").hostname.split(".")[0] ?? "";
  } catch {
    return "";
  }
}
