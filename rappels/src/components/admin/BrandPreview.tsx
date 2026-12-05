"use client";

import type { CSSProperties } from "react";
import { brandCssVars, type Brand } from "@/lib/brand";

/** Aperçu fidèle d'un écran de l'app avec la marque donnée (mêmes classes que l'app : seules les couleurs changent). */
export function BrandPreview({ brand, logoSrc }: { brand: Brand; logoSrc?: string | null }) {
  const logo = logoSrc === undefined ? brand.logoUrl : logoSrc;
  return (
    <div aria-label="Aperçu de l'app" style={brandCssVars(brand) as CSSProperties} className="overflow-hidden rounded-3xl border-2 border-line bg-canvas">
      <div className="px-4 pb-3 pt-4">
        <div className="mb-3 flex items-center justify-between">
          {logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logo} alt="" className="h-9 w-auto object-contain" />
          ) : (
            <span className="inline-flex h-9 min-w-12 items-center justify-center rounded-xl bg-pink px-2 text-lg font-extrabold text-white">{brand.sigle}</span>
          )}
          <span className="rounded-full bg-pink-soft px-3 py-1 text-xs font-extrabold uppercase text-pink-deep">Soir</span>
        </div>
        <p className="h-street text-2xl">{brand.nom}</p>
        <div className="mt-3 rounded-2xl bg-white p-3 shadow-card">
          <p className="text-[15px] font-extrabold">Vérifier le fond</p>
          <p className="text-xs text-mute">12h00 · Caisse</p>
          <button type="button" tabIndex={-1} className="mt-2 min-h-11 w-full rounded-full bg-pink text-sm font-extrabold text-white shadow-pop">C&apos;est fait</button>
          <p className="mt-2 text-xs font-bold text-pink-deep">Me le rappeler dans 10 min</p>
        </div>
      </div>
      <div className="grid grid-cols-3 border-t-2 border-line bg-white text-center text-xs font-bold">
        <span className="py-2.5 text-pink-deep">● Aujourd&apos;hui</span>
        <span className="py-2.5 text-mute">Planning</span>
        <span className="py-2.5 text-mute">Réglages</span>
      </div>
    </div>
  );
}
