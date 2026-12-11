import type { Brand } from "./brand";
import { restoPaths } from "./resto-slug";
import { STARTUP_BG } from "./startup-images";

/**
 * Manifeste de l'app installée : nom sous l'icône, couleurs de lancement et icône du resto (fiche en base).
 * Un resto avec une adresse courte a son identité propre (deux restos = deux installations possibles sur le même téléphone) ;
 * sans adresse (base injoignable), un manifeste neutre.
 */
export function buildManifest(brand: Brand) {
  const p = brand.slug ? restoPaths(brand.slug) : null;
  return {
    id: p ? p.page : "/",
    name: brand.slug ? `${brand.nom} — Rappels` : brand.nom,
    short_name: brand.nom.slice(0, 12), // le nom court sous l'icône : 12 caractères tiennent sur tous les écrans
    description: "Tes tâches de service, avec rappel.",
    lang: "fr",
    start_url: p ? p.start : "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: STARTUP_BG, // fond de lancement sombre, le même que l'écran de présentation (évite le flash blanc)
    theme_color: STARTUP_BG,
    icons: p
      ? [
          { src: p.icon("192"), sizes: "192x192", type: "image/png" },
          { src: p.icon("512"), sizes: "512x512", type: "image/png" },
          { src: p.icon("maskable-512"), sizes: "512x512", type: "image/png", purpose: "maskable" },
        ]
      : [
          { src: "/icons/neutral/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icons/neutral/icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "/icons/neutral/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
  };
}

/** `perPhone` : le manifeste dépend du cookie du téléphone (adresse sans resto dans l'URL) : jamais partagé par un cache commun. */
export const manifestResponse = (brand: Brand, perPhone = false) =>
  new Response(JSON.stringify(buildManifest(brand)), {
    headers: { "Content-Type": "application/manifest+json", "Cache-Control": perPhone ? "private, no-cache" : "public, max-age=300, s-maxage=300", ...(perPhone ? { Vary: "Cookie" } : {}) },
  });
