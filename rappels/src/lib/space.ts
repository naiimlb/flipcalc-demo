// Les deux espaces de l'app, strictement séparés : « resto » (tout sauf /super) et « super » (/super…, et ses routes /api/super…).
// Chacun a sa session (son cookie), son identité et ses règles ; rien ne passe de l'un à l'autre sans rechargement complet.
import { SESSION_COOKIE_OPTIONS, SUPER_COOKIE_OPTIONS, SUPER_SESSION_NAME } from "./session-cookies";

export type Space = "resto" | "super";

/** Espace d'une adresse (chemin, sans domaine). */
export const spaceOfPath = (pathname: string): Space =>
  pathname === "/super" || pathname.startsWith("/super/") || pathname === "/api/super" || pathname.startsWith("/api/super/") ? "super" : "resto";

/** Options (durée, etc.) du cookie de session de l'espace. */
export const cookieOptionsOf = (space: Space) => (space === "super" ? SUPER_COOKIE_OPTIONS : SESSION_COOKIE_OPTIONS);

/** Nom de stockage de la session de l'espace (undefined = nom par défaut de Supabase, celui des restos). */
export const sessionNameOf = (space: Space): string | undefined => (space === "super" ? SUPER_SESSION_NAME : undefined);

/** Options à donner à createBrowserClient / createServerClient pour l'espace (nom du cookie compris). */
export const clientCookieOptions = (space: Space) => ({ ...cookieOptionsOf(space), ...(space === "super" ? { name: SUPER_SESSION_NAME } : {}) });

/** Ce cookie est-il une session de CET espace ? (la session super s'appelle « sb-super-auth-token », celle des restos « sb-<projet>-auth-token ») */
export function isSessionCookieOf(space: Space, cookieName: string): boolean {
  const isSuperCookie = cookieName === SUPER_SESSION_NAME || cookieName.startsWith(`${SUPER_SESSION_NAME}.`);
  if (space === "super") return isSuperCookie;
  return !isSuperCookie && cookieName.startsWith("sb-") && cookieName.includes("auth-token");
}
