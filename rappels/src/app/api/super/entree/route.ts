import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies, headers } from "next/headers";
import { SUPER_COOKIE, SUPER_COOKIE_OPTIONS } from "@/lib/session-cookies";
import { clientIp, entrer, type GateDeps } from "@/server/super-gate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const reply = (status: number, body: unknown) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/**
 * Entrée du super admin : le code part ici (jamais vers la base depuis le navigateur). La base le vérifie (haché), applique les
 * blocages et journalise ; si le code est bon, cette route ouvre la session du compte technique et la fait enregistrer.
 * Le mot de passe à usage unique et l'adresse interne du compte ne quittent jamais cette fonction. Voir docs/SUPER-ADMIN.md.
 */
export async function POST(request: Request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) return reply(503, { ok: false, message: "Entrée indisponible pour le moment." });

  const h = await headers();
  const jar = await cookies();
  let body: unknown = null;
  try {
    body = await request.json();
  } catch {
    /* corps invalide : refusé plus bas */
  }

  const sb = createServerClient(url, anon, {
    cookieOptions: SUPER_COOKIE_OPTIONS,
    cookies: {
      getAll: () => jar.getAll(),
      setAll(list) {
        for (const { name, value, options } of list) jar.set(name, value, { ...options, ...SUPER_COOKIE_OPTIONS, maxAge: options.maxAge === 0 ? 0 : SUPER_COOKIE_OPTIONS.maxAge });
      },
    },
  });
  // Appel de super_entree sans aucune session : il ne sert que le secret partagé (comme le planificateur de notifications).
  const gate = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });

  const deps: GateDeps = {
    secret: process.env.SUPER_GATE_SECRET,
    async entree(secret, code, empreinte) {
      const { data, error } = await gate.rpc("super_entree", { p_secret: secret, p_code: code, p_empreinte: empreinte });
      if (error || !data) throw new Error("entree");
      return data;
    },
    async signIn(email, password) {
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) return false;
      jar.set(SUPER_COOKIE, "1", { ...SUPER_COOKIE_OPTIONS }); // prévient le proxy et le navigateur : session courte
      return true;
    },
    async ouvrir(ticket) {
      const { error } = await sb.rpc("super_session_ouvrir", { p_ticket: ticket });
      return !error;
    },
    async signOut() {
      await sb.auth.signOut();
      jar.delete(SUPER_COOKIE);
    },
  };

  const r = await entrer({ origin: h.get("origin"), host: h.get("x-forwarded-host") ?? h.get("host"), ip: clientIp(h), body }, deps);
  return reply(r.status, r.body);
}
