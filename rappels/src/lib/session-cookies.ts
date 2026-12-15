// Cookies de session Supabase : longue durée pour rester connecté des semaines (jusqu'à ce qu'on se déconnecte).
// 400 jours = le maximum que les navigateurs acceptent (au-delà, ils plafonnent à 400 jours).
// httpOnly est volontairement ABSENT : les requêtes de données partent du navigateur (protégées par la RLS de la base),
// qui doit donc pouvoir lire la session. Secure + SameSite=Lax limitent l'exposition.
export const SESSION_MAX_AGE = 400 * 24 * 60 * 60; // secondes

export const SESSION_COOKIE_OPTIONS = {
  path: "/",
  sameSite: "lax" as const,
  maxAge: SESSION_MAX_AGE,
  secure: process.env.NODE_ENV === "production",
};

// DEUX ESPACES SÉPARÉS : l'app des restos et l'espace super admin (/super…) ont chacun leur PROPRE session, dans leur propre cookie.
// Un même navigateur peut donc être connecté aux deux en même temps, sans que l'un remplace ou redirige l'autre au rafraîchissement.
// Session du super admin : courte (8 h, comme sa session côté base). Les pouvoirs, eux, sont de toute façon coupés par la base.
export const SUPER_MAX_AGE = 8 * 60 * 60; // secondes
export const SUPER_SESSION_NAME = "sb-super-auth-token"; // nom (stockage) de la session super admin ; celle des restos garde le nom par défaut de Supabase

export const SUPER_COOKIE_OPTIONS = { ...SESSION_COOKIE_OPTIONS, maxAge: SUPER_MAX_AGE };
