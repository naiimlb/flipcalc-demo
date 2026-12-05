import { NextResponse } from "next/server";
import { RESTO_COOKIE, isSlug } from "@/lib/resto-slug";
import { safePath } from "@/lib/redirect";

/**
 * Adresse de démarrage de l'app installée d'un resto : on note ce resto sur le téléphone (cookie), puis on ouvre l'app.
 * `?to=/chemin` : où aller ensuite (lien d'invitation, par exemple). Un autre site n'est jamais accepté.
 */
export async function GET(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  const { slug } = await ctx.params;
  const url = new URL(req.url);
  const to = safePath(url.searchParams.get("to")) ?? "/";
  const res = NextResponse.redirect(new URL(to, url.origin), 307);
  if (isSlug(slug)) res.cookies.set(RESTO_COOKIE, slug, { path: "/", maxAge: 60 * 60 * 24 * 400, sameSite: "lax", secure: url.protocol === "https:" });
  res.headers.set("Cache-Control", "no-store");
  return res;
}
