import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { contrast } from "@/lib/brand";
import { fetchBrand } from "@/lib/brand-server";
import { isIconName, isSlug } from "@/lib/resto-slug";

export const runtime = "nodejs";

// Icône de l'app d'un resto : son sigle en blanc (ou en noir si sa couleur est trop claire) sur sa couleur principale.
const SPEC = {
  "192": { size: 192, scale: 1, round: true },
  "512": { size: 512, scale: 1, round: true },
  "maskable-512": { size: 512, scale: 0.8, round: false }, // zone de sécurité : Android découpe lui-même la forme
  "apple-touch": { size: 180, scale: 0.9, round: false }, // iOS arrondit lui-même ; pas de transparence
  "32": { size: 32, scale: 1, round: true },
} as const;

// Le fichier est joint au déploiement par outputFileTracingIncludes (next.config.ts).
let font: Promise<Buffer> | null = null;
const loadFont = () => (font ??= readFile(join(process.cwd(), "src/assets/Poppins-ExtraBold.ttf")));

export async function GET(_req: Request, ctx: { params: Promise<{ slug: string; name: string }> }) {
  const { slug, name } = await ctx.params;
  if (!isSlug(slug) || !isIconName(name)) return new Response("Introuvable", { status: 404 });
  const brand = await fetchBrand(slug);
  if (brand.slug !== slug) return new Response("Introuvable", { status: 404 });

  const { size, scale, round } = SPEC[name];
  const n = [...brand.sigle].length;
  const fontSize = Math.round(size * scale * Math.min(0.5, 0.74 / (0.64 * n)));
  const color = contrast(brand.colors.primary, "#ffffff") >= 3 ? "#ffffff" : brand.colors.ink;

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: brand.colors.primary,
          color,
          fontFamily: "Poppins",
          fontWeight: 800,
          fontSize,
          letterSpacing: -fontSize * 0.04,
          borderRadius: round ? Math.round(size * 0.227) : 0,
        }}
      >
        {brand.sigle}
      </div>
    ),
    {
      width: size,
      height: size,
      fonts: [{ name: "Poppins", data: await loadFont(), weight: 800, style: "normal" }],
      headers: { "Cache-Control": "public, max-age=300, s-maxage=300" },
    },
  );
}
