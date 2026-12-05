import type { Metadata } from "next";
import type { Brand } from "./brand";
import { restoPaths } from "./resto-slug";
import { startupImagesFor } from "./startup-images";

/** Titre, icônes, manifeste et écrans de lancement d'un resto (tout ce que le téléphone lit à l'installation). */
export function restoMetadata(brand: Brand & { slug: string }): Metadata {
  const p = restoPaths(brand.slug);
  return {
    title: { default: brand.nom, template: `%s · ${brand.nom}` },
    description: `Tes tâches de service, avec rappel. ${brand.nom}.`,
    applicationName: brand.nom,
    manifest: p.manifest,
    // startupImage : écran de lancement sur iPhone (aux couleurs du resto, aucun flash blanc avant l'animation).
    appleWebApp: { capable: true, title: brand.nom, statusBarStyle: "default", startupImage: startupImagesFor(p.splash) },
    formatDetection: { telephone: false },
    icons: {
      icon: [{ url: p.icon("32"), sizes: "32x32", type: "image/png" }],
      apple: [{ url: p.icon("apple-touch"), sizes: "180x180" }],
    },
  };
}
