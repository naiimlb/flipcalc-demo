import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import { brandCssVars } from "@/lib/brand";
import { fetchBrand } from "@/lib/brand-server";
import { isSlug, restoPaths } from "@/lib/resto-slug";
import { restoMetadata } from "@/lib/resto-metadata";
import { isCodeShape, normalizeCode } from "@/lib/invite-code";
import { DEFAULT_THEME_PREF, resolveTheme, THEME_BG } from "@/lib/theme";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ code?: string }> };

async function load(slug: string) {
  if (!isSlug(slug)) return null;
  const brand = await fetchBrand(slug);
  return brand.slug === slug ? { ...brand, slug } : null;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const brand = await load(slug);
  return brand ? { ...restoMetadata(brand), title: { absolute: brand.nom } } : {};
}

export async function generateViewport({ params }: Props): Promise<Viewport> {
  await params;
  return { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: THEME_BG[resolveTheme(DEFAULT_THEME_PREF, false)] };
}

/** Page d'accueil d'un resto : installer l'app (avec SON nom et SON icône) et, avec un lien d'invitation, créer son compte. */
export default async function RestoPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const { code: rawCode } = await searchParams;
  const brand = await load(slug);
  if (!brand) notFound();
  const p = restoPaths(slug);
  const code = rawCode && isCodeShape(rawCode) ? normalizeCode(rawCode) : null;
  const open = (to: string) => `${p.start}?to=${encodeURIComponent(to)}`;

  const btn = "flex min-h-14 w-full items-center justify-center rounded-full px-6 text-lg font-extrabold";
  return (
    <div className="pt-6">
      {/* Les couleurs de CE resto sur toute la page (fond compris), quel que soit le resto retenu sur le téléphone. Valeurs : codes #rrggbb calculés par l'app. */}
      <style>{`:root{${Object.entries(brandCssVars(brand)).map(([k, v]) => `${k}:${v} !important`).join(";")}}`}</style>
      <div className="mb-5 flex justify-center">
        {brand.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={brand.logoUrl} alt={brand.nom} style={{ height: 64 }} className="w-auto object-contain" />
        ) : (
          <span aria-label={brand.nom} className="inline-flex h-16 min-w-20 items-center justify-center rounded-2xl bg-pink px-3 text-3xl font-extrabold text-white">
            {brand.sigle}
          </span>
        )}
      </div>
      <h1 className="h-street text-center text-3xl">{brand.nom}</h1>
      <p className="mb-6 mt-2 text-center text-[15px] font-medium text-mute">{code ? "Tu es invité(e) à rejoindre l'équipe." : "Tes tâches de service, avec rappel."}</p>

      {code ? (
        <div className="space-y-3">
          <a href={open(`/inscription?code=${code}`)} className={`${btn} bg-pink text-white shadow-pop`}>Créer mon compte</a>
          <a href={open("/connexion")} className={`${btn} border-2 border-pink text-pink-deep`}>J&apos;ai déjà un compte</a>
        </div>
      ) : (
        <a href={p.start} className={`${btn} bg-pink text-white shadow-pop`}>Ouvrir l&apos;app</a>
      )}

      <section className="mt-8 rounded-3xl border-2 border-line bg-white p-4 shadow-card">
        <h2 className="text-[17px] font-extrabold">📲 Installer l&apos;app</h2>
        <p className="mt-1 text-sm text-mute">Elle apparaît sur ton écran d&apos;accueil avec le nom « {brand.nom} » et l&apos;icône du resto.</p>
        <p className="mt-4 text-[15px] font-extrabold">iPhone (Safari)</p>
        <ol className="mt-1 list-decimal space-y-1 pl-5 text-sm leading-snug">
          <li>Touche <b>Partager</b> (le carré avec une flèche).</li>
          <li>Choisis <b>Sur l&apos;écran d&apos;accueil</b>.</li>
          <li>Ouvre l&apos;app depuis l&apos;icône et connecte-toi <b>dedans</b> (Safari et l&apos;app ne partagent pas la connexion).</li>
        </ol>
        <p className="mt-4 text-[15px] font-extrabold">Android (Chrome)</p>
        <ol className="mt-1 list-decimal space-y-1 pl-5 text-sm leading-snug">
          <li>Touche le menu <b>⋮</b>.</li>
          <li>Choisis <b>Installer l&apos;application</b> (ou <b>Ajouter à l&apos;écran d&apos;accueil</b>).</li>
        </ol>
        <p className="mt-4 text-xs text-mute">Tu travailles dans plusieurs restos ? Installe chaque lien : chacun garde son nom et son icône.</p>
      </section>
    </div>
  );
}
