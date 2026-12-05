import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import type { CSSProperties, ReactNode } from "react";
import { Poppins } from "next/font/google";
import { AppShell } from "@/components/AppShell";
import { BrandRoot } from "@/components/BrandSync";
import { SplashScreen } from "@/components/SplashScreen";
import { BRAND_GATE_SCRIPT, brandCssVars } from "@/lib/brand";
import { fetchBrand } from "@/lib/brand-server";
import { restoMetadata } from "@/lib/resto-metadata";
import { RESTO_COOKIE, slugOr } from "@/lib/resto-slug";
import { SPLASH_GATE_SCRIPT } from "@/lib/splash";
import { STARTUP_IMAGES } from "@/lib/startup-images";
import "./globals.css";

const poppins = Poppins({
  weight: ["400", "500", "600", "700", "800"],
  subsets: ["latin"],
  variable: "--font-poppins",
  display: "swap",
});

// Le resto de ce téléphone : celui de la dernière installation / connexion (cookie), sinon le resto par défaut.
async function currentBrand() {
  const slug = slugOr((await cookies()).get(RESTO_COOKIE)?.value);
  return fetchBrand(slug);
}

// Nom, couleurs et logo viennent de la fiche du resto (base de données) : rien n'est écrit en dur ici.
export async function generateMetadata(): Promise<Metadata> {
  const brand = await currentBrand();
  if (brand.slug) return restoMetadata({ ...brand, slug: brand.slug });
  return {
    manifest: "/manifest.webmanifest",
    title: { default: brand.nom, template: `%s · ${brand.nom}` },
    description: `Tes tâches de service, avec rappel. ${brand.nom}.`,
    applicationName: brand.nom,
    // startupImage : écran de lancement sur iPhone (aucun flash blanc avant l'animation).
    appleWebApp: { capable: true, title: brand.nom, statusBarStyle: "default", startupImage: STARTUP_IMAGES },
    formatDetection: { telephone: false },
    icons: {
      icon: [
        { url: "/icons/icon.svg", type: "image/svg+xml" },
        { url: "/icons/favicon-32.png", sizes: "32x32", type: "image/png" },
      ],
      apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
    },
  };
}

export async function generateViewport(): Promise<Viewport> {
  const brand = await currentBrand();
  return { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: brand.colors.canvas };
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  const brand = await currentBrand();
  return (
    <html lang="fr" className={poppins.variable} style={brandCssVars(brand) as CSSProperties} suppressHydrationWarning>
      <head>
        {/* Avant le premier affichage : décide si l'écran de présentation doit apparaître (cold start seulement). */}
        <script dangerouslySetInnerHTML={{ __html: SPLASH_GATE_SCRIPT }} />
        {/* …et applique les couleurs du dernier resto utilisé sur ce téléphone (sinon celles du resto par défaut, posées par le serveur). */}
        <script dangerouslySetInnerHTML={{ __html: BRAND_GATE_SCRIPT }} />
      </head>
      <body className="antialiased">
        <SplashScreen brand={brand} />
        <BrandRoot initial={brand}>
          <AppShell>{children}</AppShell>
        </BrandRoot>
      </body>
    </html>
  );
}
