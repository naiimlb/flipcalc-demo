import type { MetadataRoute } from "next";
import { fetchBrand } from "@/lib/brand-server";

// Nom et couleurs de l'app installée : ceux du resto (fiche en base). Le lien d'installation propre à chaque resto vient à l'étape 7.
export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const brand = await fetchBrand();
  return {
    name: `${brand.nom} — Rappels`,
    short_name: brand.nom.slice(0, 20),
    description: "Tes tâches de service, avec rappel.",
    lang: "fr",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: brand.colors.primary, // fond de lancement aux couleurs du resto (évite le flash blanc)
    theme_color: brand.colors.primary,
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
