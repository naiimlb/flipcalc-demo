import type { Metadata, Viewport } from "next";
import { EllipsisVertical, Share, Smartphone } from "lucide-react";
import { notFound } from "next/navigation";
import { buttonClass } from "@/components/ui/Button";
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

  return (
    <div className="mx-auto flex min-h-[calc(100dvh-2rem)] w-full max-w-[440px] flex-col justify-center py-8">
      {/* Les couleurs de CE resto sur toute la page (fond compris), quel que soit le resto retenu sur le téléphone. Valeurs : codes #rrggbb calculés par l'app. */}
      <style>{`:root{${Object.entries(brandCssVars(brand)).map(([k, v]) => `${k}:${v} !important`).join(";")}}`}</style>
      <div className="mb-5 flex justify-center">
        {brand.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={brand.logoUrl} alt={brand.nom} style={{ height: 64 }} className="w-auto object-contain" />
        ) : (
          <span aria-label={brand.nom} className="inline-flex h-16 min-w-20 items-center justify-center rounded-card bg-accent px-3 text-display font-semibold tracking-[-0.02em] text-on-accent">
            {brand.sigle}
          </span>
        )}
      </div>
      <h1 className="text-center text-display font-semibold tracking-[-0.01em] text-fg">{brand.nom}</h1>
      <p className="mb-6 mt-2 text-center text-body text-muted">{code ? "Tu es invité(e) à rejoindre l'équipe." : "Tes tâches de service, avec rappel."}</p>

      {code ? (
        <div className="space-y-3">
          <a href={open(`/inscription?code=${code}`)} className={buttonClass("primary", true)}>Créer mon compte</a>
          <a href={open("/connexion")} className={buttonClass("secondary", true)}>J&apos;ai déjà un compte</a>
        </div>
      ) : (
        <a href={p.start} className={buttonClass("primary", true)}>Ouvrir l&apos;app</a>
      )}

      <section className="mt-8 rounded-card border border-hairline bg-surface p-4 md:p-5">
        <h2 className="flex items-center gap-2 text-heading font-semibold text-fg"><Smartphone aria-hidden size={20} strokeWidth={1.5} className="text-muted" />Installer l&apos;app</h2>
        <p className="mt-1 text-small text-muted">Elle apparaît sur ton écran d&apos;accueil avec le nom « {brand.nom} » et l&apos;icône du resto.</p>
        <p className="mt-4 text-body font-medium text-fg">iPhone (Safari)</p>
        <ol className="mt-1 list-decimal space-y-1.5 pl-5 text-small text-muted marker:text-subtle">
          <li>Touche <b className="font-medium text-fg">Partager</b> (le carré avec une flèche <Share aria-hidden size={14} strokeWidth={1.5} className="inline align-[-2px]" />).</li>
          <li>Choisis <b className="font-medium text-fg">Sur l&apos;écran d&apos;accueil</b>.</li>
          <li>Ouvre l&apos;app depuis l&apos;icône et connecte-toi <b className="font-medium text-fg">dedans</b> (Safari et l&apos;app ne partagent pas la connexion).</li>
        </ol>
        <p className="mt-4 text-body font-medium text-fg">Android (Chrome)</p>
        <ol className="mt-1 list-decimal space-y-1.5 pl-5 text-small text-muted marker:text-subtle">
          <li>Touche le menu <EllipsisVertical aria-hidden size={14} strokeWidth={1.5} className="inline align-[-2px]" /> (les trois points).</li>
          <li>Choisis <b className="font-medium text-fg">Installer l&apos;application</b> (ou <b className="font-medium text-fg">Ajouter à l&apos;écran d&apos;accueil</b>).</li>
        </ol>
        <p className="mt-4 text-caption text-subtle">Tu travailles dans plusieurs restos ? Installe chaque lien : chacun garde son nom et son icône.</p>
      </section>
    </div>
  );
}
