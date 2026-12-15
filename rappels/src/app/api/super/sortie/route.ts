import { createServerClient } from "@supabase/ssr";
import { cookies, headers } from "next/headers";
import { SUPER_COOKIE_OPTIONS } from "@/lib/session-cookies";
import { clientCookieOptions } from "@/lib/space";
import { sameOrigin } from "@/server/super-gate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const reply = (status: number, body: unknown) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** Sortie du super admin : la base ferme la session (plus aucun pouvoir, même avec les cookies), puis on efface les cookies. */
export async function POST() {
  const h = await headers();
  if (!sameOrigin(h.get("origin"), h.get("x-forwarded-host") ?? h.get("host"))) return reply(403, { ok: false, message: "Demande refusée." });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) return reply(503, { ok: false, message: "Entrée indisponible pour le moment." });

  const jar = await cookies();
  const sb = createServerClient(url, anon, {
    cookieOptions: clientCookieOptions("super"),
    cookies: {
      getAll: () => jar.getAll(),
      setAll(list) {
        for (const { name, value, options } of list) jar.set(name, value, { ...options, ...SUPER_COOKIE_OPTIONS, maxAge: options.maxAge === 0 ? 0 : SUPER_COOKIE_OPTIONS.maxAge });
      },
    },
  });
  await sb.rpc("super_sortie").then(() => undefined, () => undefined); // si la base ne répond pas, les cookies partent quand même
  await sb.auth.signOut().catch(() => undefined);
  return reply(200, { ok: true });
}
