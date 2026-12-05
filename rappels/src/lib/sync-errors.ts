// Erreurs d'enregistrement : on garde le détail TECHNIQUE (code, message, requête) pour le diagnostic, et on affiche à
// l'utilisateur un message honnête. « Vérifie ta connexion » n'est dit que s'il n'y a vraiment pas de réseau.
import { serviceConfig } from "./service";

/** Détail technique d'une erreur d'enregistrement (copiable depuis le mode Test). */
export type TechError = {
  at: string;
  /** Action : « cocher », « décocher », « modifier une tâche », « réglages », « planning »… */
  op: string;
  table?: string;
  code?: string;
  status?: number;
  message: string;
  details?: string | null;
  hint?: string | null;
  taskId?: string;
  userId?: string;
  /** navigator.onLine au moment de l'erreur. */
  online: boolean;
};

export class SyncError extends Error {
  constructor(readonly tech: TechError) {
    super(tech.message);
    this.name = "SyncError";
  }
}

type RawError = { message?: string; code?: string; details?: string | null; hint?: string | null };

/** Fabrique un TechError à partir de la réponse de Supabase (`error` + `status` HTTP). */
export function techFrom(error: RawError, ctx: { op: string; table?: string; status?: number; taskId?: string; userId?: string; online: boolean; now?: Date }): TechError {
  return {
    at: (ctx.now ?? new Date()).toISOString(),
    op: ctx.op,
    ...(ctx.table ? { table: ctx.table } : {}),
    ...(error.code ? { code: error.code } : {}),
    ...(ctx.status ? { status: ctx.status } : {}),
    message: error.message ?? "erreur inconnue",
    ...(error.details ? { details: error.details } : {}),
    ...(error.hint ? { hint: error.hint } : {}),
    ...(ctx.taskId ? { taskId: ctx.taskId } : {}),
    ...(ctx.userId ? { userId: ctx.userId } : {}),
    online: ctx.online,
  };
}

/** Le navigateur se dit-il hors ligne ? (undefined = on ne sait pas : on suppose en ligne) */
export const isOnline = (): boolean => !(typeof navigator !== "undefined" && navigator.onLine === false);

const NETWORK_RE = /failed to fetch|network ?error|load failed|fetch failed|networkerror|the internet connection appears to be offline|network request failed/i;

/**
 * Vraie coupure réseau : le navigateur se dit hors ligne, ou la requête n'a jamais obtenu de réponse HTTP
 * (supabase-js renvoie alors un message du type « TypeError: Failed to fetch », sans code Postgres ni statut).
 */
export function isNetworkFailure(t: Pick<TechError, "online" | "message" | "code" | "status">): boolean {
  if (!t.online) return true;
  if (t.status && t.status > 0) return false; // le serveur a répondu : ce n'est pas le réseau
  return !t.code && NETWORK_RE.test(t.message);
}

/** Session expirée ou refusée (jeton) : le serveur répond 401 ou « JWT expired ». */
export function isAuthFailure(t: Pick<TechError, "message" | "code" | "status">): boolean {
  return t.status === 401 || t.code === "PGRST301" || t.code === "PGRST303" || /jwt (expired|invalid)/i.test(t.message);
}

/** Texte court pour l'utilisateur, ou null si l'action est simplement mise en attente (réseau coupé). */
export function userMessage(t: TechError): { title: string; body: string } | null {
  if (isNetworkFailure(t)) return null;
  if (isAuthFailure(t)) return { title: "🔒 Session expirée", body: "Reconnecte-toi puis réessaie." };
  return { title: "⚠️ Pas enregistré", body: "Impossible d'enregistrer. Réessaie." };
}

/** Une ligne de journal (≤ 300 caractères côté base) : tout le nécessaire pour comprendre sans reproduire. */
export function journalLine(t: TechError): string {
  const parts = [t.op, t.table && `table ${t.table}`, t.status && `HTTP ${t.status}`, t.code && `code ${t.code}`, t.message, t.hint && `indice: ${t.hint}`, t.taskId && `tâche ${t.taskId.slice(0, 8)}`];
  return parts.filter(Boolean).join(" · ").slice(0, 300);
}

/** Texte complet à coller dans la conversation (bouton « Copier la dernière erreur technique »). */
export function techReport(t: TechError, extra: { prenom?: string; appVersion?: string } = {}): string {
  const when = new Date(t.at).toLocaleString("fr-FR", { timeZone: serviceConfig().tz });
  return [
    "ERREUR D'ENREGISTREMENT",
    `Quand : ${when} (Paris) · ${t.at}`,
    `Action : ${t.op}`,
    t.table ? `Table : ${t.table}` : null,
    t.status ? `HTTP : ${t.status}` : null,
    t.code ? `Code : ${t.code}` : null,
    `Message : ${t.message}`,
    t.details ? `Détails : ${t.details}` : null,
    t.hint ? `Indice : ${t.hint}` : null,
    t.taskId ? `Tâche : ${t.taskId}` : null,
    t.userId ? `Utilisateur : ${t.userId}${extra.prenom ? ` (${extra.prenom})` : ""}` : null,
    `Réseau (navigator.onLine) : ${t.online ? "oui" : "non"}`,
    extra.appVersion ? `Version : ${extra.appVersion}` : null,
  ].filter(Boolean).join("\n");
}
