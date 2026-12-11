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

// Session du super admin : courte (8 h, comme sa session côté base). Un cookie compagnon `hb-super` prévient le proxy et le
// navigateur de renouveler les cookies avec cette durée plutôt que celle d'un employé. Les pouvoirs, eux, sont coupés par la base.
export const SUPER_COOKIE = "hb-super";
export const SUPER_MAX_AGE = 8 * 60 * 60; // secondes

export const SUPER_COOKIE_OPTIONS = { ...SESSION_COOKIE_OPTIONS, maxAge: SUPER_MAX_AGE };
