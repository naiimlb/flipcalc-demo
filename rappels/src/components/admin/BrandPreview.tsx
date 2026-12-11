"use client";

import type { CSSProperties } from "react";
import { brandCssVars, type Brand } from "@/lib/brand";

/** Aperçu fidèle d'un écran de l'app avec la marque donnée (mêmes jetons que l'app : seule la couleur d'accent change). */
export function BrandPreview({ brand, logoSrc, theme }: { brand: Brand; logoSrc?: string | null; theme?: "dark" | "light" }) {
  const logo = logoSrc === undefined ? brand.logoUrl : logoSrc;
  return (
    <div aria-label={theme ? `Aperçu de l'app (thème ${theme === "dark" ? "sombre" : "clair"})` : "Aperçu de l'app"} data-theme={theme} style={brandCssVars(brand) as CSSProperties} className={`overflow-hidden rounded-card border border-hairline bg-bg text-fg ${theme ? "neutral-brand" : ""}`}>
      <div className="px-4 pb-3 pt-4">
        <div className="mb-3 flex items-center justify-between">
          {logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logo} alt="" className="h-9 w-auto object-contain" />
          ) : (
            <span className="inline-flex h-9 min-w-12 items-center justify-center rounded-control bg-accent px-2 text-body font-semibold text-on-accent">{brand.sigle}</span>
          )}
          <span className="rounded-control border border-accent/30 bg-accent/10 px-2 py-0.5 text-caption font-medium text-accent-ink">Soir</span>
        </div>
        <p className="text-heading font-semibold text-fg">{brand.nom}</p>
        <div className="mt-3 rounded-card border border-hairline bg-surface p-3">
          <p className="text-body font-medium text-fg">Vérifier le fond</p>
          <p className="text-small text-muted">12h00 · Caisse</p>
          <span className="mt-2 flex min-h-11 w-full items-center justify-center rounded-control bg-accent text-body font-medium text-on-accent">C&apos;est fait</span>
          <p className="mt-2 text-small font-medium text-accent-ink">Me le rappeler dans 10 min</p>
        </div>
      </div>
      <div className="grid grid-cols-3 border-t border-hairline bg-surface text-center text-caption font-medium">
        <span className="relative py-2.5 text-fg"><span aria-hidden className="absolute inset-x-0 top-0 mx-auto h-0.5 w-8 rounded-full bg-accent" />Aujourd&apos;hui</span>
        <span className="py-2.5 text-subtle">Planning</span>
        <span className="py-2.5 text-subtle">Réglages</span>
      </div>
    </div>
  );
}
