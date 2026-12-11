import { createHmac } from "node:crypto";

// Entrée du super admin par code : la logique de la route, séparée du réseau pour pouvoir être testée.
// Le code n'est jamais vérifié ici : c'est la base qui le compare (haché) et qui applique les blocages (super_entree).
// Ni l'adresse de l'appareil (seulement son empreinte), ni le mot de passe à usage unique ne sortent de ce fichier.

export const CODE_MAX = 64;

type Entree =
  | { ok: true; email: string; password: string; ticket: string }
  | { ok: false; raison: "code" | "bloque" | "indisponible"; restants?: number; jusqu_a?: string };

export type GateDeps = {
  /** Secret partagé avec la base (variable SUPER_GATE_SECRET, coffre Supabase « super_gate_secret »). */
  secret: string | undefined;
  /** super_entree : vérifie le code, applique les blocages, journalise. Lève une erreur si la base répond mal. */
  entree(secret: string, code: string, empreinte: string): Promise<Entree>;
  /** Ouvre la session du compte technique (cookies posés par la route). */
  signIn(email: string, password: string): Promise<boolean>;
  /** super_session_ouvrir : enregistre la session avec le ticket (c'est elle qui donne les pouvoirs). */
  ouvrir(ticket: string): Promise<boolean>;
  /** Referme la session ouverte (si l'enregistrement a échoué : aucun pouvoir, aucun cookie utile). */
  signOut(): Promise<void>;
  now?: () => number;
};

export type GateRequest = { origin: string | null; host: string | null; ip: string | null; body: unknown };
export type GateReply =
  | { status: 200; body: { ok: true } }
  | { status: 400 | 401 | 403 | 429 | 500 | 503; body: { ok: false; message: string; restants?: number; jusquA?: string } };

/** Empreinte d'un appareil : calculée avec le secret, l'adresse n'est jamais gardée en clair. */
export function fingerprint(secret: string, ip: string | null): string {
  return createHmac("sha256", secret).update(`appareil:${ip ?? "inconnue"}`).digest("hex");
}

/** Première adresse de la chaîne transmise par Vercel (le client ne peut pas la choisir : Vercel la réécrit). */
export function clientIp(h: { get(name: string): string | null }): string | null {
  const raw = h.get("x-vercel-forwarded-for") ?? h.get("x-forwarded-for") ?? h.get("x-real-ip");
  const first = raw?.split(",")[0]?.trim();
  return first ? first.slice(0, 64) : null;
}

/** Même site seulement : un autre site ne peut pas faire essayer des codes depuis le navigateur d'une personne. */
export function sameOrigin(origin: string | null, host: string | null): boolean {
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export function minutesLeft(jusquA: string | undefined, now: number): number {
  const t = jusquA ? Date.parse(jusquA) : NaN;
  // 5 s de marge : l'heure de la base et celle du serveur ne sont jamais tout à fait identiques (sinon « 16 min » pour un blocage de 15).
  return Number.isFinite(t) ? Math.max(1, Math.ceil((t - now - 5_000) / 60_000)) : 15;
}

const fail = (status: 400 | 401 | 403 | 429 | 500 | 503, message: string, extra: { restants?: number; jusquA?: string } = {}): GateReply => ({ status, body: { ok: false, message, ...extra } });
const OOPS = "Impossible pour le moment. Réessaie.";

export async function entrer(req: GateRequest, deps: GateDeps): Promise<GateReply> {
  if (!sameOrigin(req.origin, req.host)) return fail(403, "Demande refusée.");
  const code = (req.body as { code?: unknown } | null)?.code;
  if (typeof code !== "string" || code.length === 0 || code.length > CODE_MAX) return fail(400, "Écris ton code d'accès.");
  if (!deps.secret) return fail(503, "Entrée indisponible pour le moment."); // jamais de détail sur ce qui manque
  let r: Entree;
  try {
    r = await deps.entree(deps.secret, code, fingerprint(deps.secret, req.ip));
  } catch {
    return fail(500, OOPS);
  }

  if (!r.ok) {
    if (r.raison === "bloque") {
      const min = minutesLeft(r.jusqu_a, (deps.now ?? Date.now)());
      return fail(429, `Trop d'essais. Réessaie dans ${min} min.`, { jusquA: r.jusqu_a });
    }
    if (r.raison === "code") {
      const n = r.restants ?? 0;
      return fail(401, `Code incorrect. Encore ${n} essai${n > 1 ? "s" : ""}.`, { restants: n });
    }
    return fail(503, "Entrée indisponible pour le moment.");
  }

  // Bon code : on ouvre la session avec le mot de passe à usage unique, puis on l'enregistre. L'un sans l'autre ne donne rien.
  try {
    if (!(await deps.signIn(r.email, r.password))) throw new Error("connexion");
    if (!(await deps.ouvrir(r.ticket))) throw new Error("enregistrement");
  } catch {
    await deps.signOut().catch(() => undefined);
    return fail(500, OOPS);
  }
  return { status: 200, body: { ok: true } };
}
