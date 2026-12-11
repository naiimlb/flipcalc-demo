"use client";

import { useState } from "react";
import { useBrand } from "@/lib/brand-store";

/** Logo du resto actif : son image si la fiche en a une (et qu'elle charge), sinon son sigle (« #HB ») aux couleurs du resto. */
export function Logo({ height = 40 }: { height?: number }) {
  const brand = useBrand();
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  if (!brand.logoUrl || failedUrl === brand.logoUrl) {
    return (
      <span
        aria-label={brand.nom}
        className="inline-flex items-center justify-center rounded-control bg-accent font-semibold tracking-[-0.02em] text-on-accent"
        style={{ height, minWidth: height * 1.3, fontSize: height * (brand.sigle.length > 3 ? 0.32 : 0.45), paddingInline: height * 0.15 }}
      >
        {brand.sigle}
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={brand.logoUrl}
      alt={brand.nom}
      style={{ height }}
      className="w-auto object-contain"
      ref={(el) => {
        // L'erreur de chargement peut survenir avant l'hydratation : on revérifie.
        if (el && el.complete && el.naturalWidth === 0) setFailedUrl(brand.logoUrl);
      }}
      onError={() => setFailedUrl(brand.logoUrl)}
    />
  );
}
