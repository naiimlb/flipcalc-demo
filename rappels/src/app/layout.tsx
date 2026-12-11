import type { Metadata, Viewport } from "next";
import { cookies, headers } from "next/headers";
import type { CSSProperties, ReactNode } from "react";
import { Inter } from "next/font/google";
import { AppShell } from "@/components/AppShell";
import { BrandRoot } from "@/components/BrandSync";
import { SplashScreen } from "@/components/SplashScreen";
import { BRAND_GATE_SCRIPT, brandCssVars, FALLBACK_BRAND, SPACE_HEADER, SUPER_BRAND, SUPER_SPACE } from "@/lib/brand";
import { fetchBrand } from "@/lib/brand-server";
import { restoMetadata } from "@/lib/resto-metadata";
import { RESTO_COOKIE, slugOr } from "@/lib/resto-slug";
import { SPLASH_GATE_SCRIPT } from "@/lib/splash";
import { DEFAULT_THEME_PREF, resolveTheme, THEME_BG, THEME_GATE_SCRIPT } from "@/lib/theme";
import "./globals.css";

// Icône neutre de l'espace super admin (SVG intégré : rien à charger, rien qui vienne d'un resto).
const SUPER_ICON = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#4338ca"/><text x="32" y="43" font-family="Arial" font-size="30" font-weight="700" text-anchor="middle" fill="#fff">SA</text></svg>')}`;

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

// L'espace super admin n'appartient à aucun resto : identité à part, aucune lecture de la marque d'un resto.
const isSuperSpace = async () => (await headers()).get(SPACE_HEADER) === SUPER_SPACE;

// Le resto de ce téléphone : celui de la dernière installation / connexion (cookie). Sans resto choisi : identité neutre de l'app
// (aucun resto n'a de place à part, #hb compris).
async function currentBrand() {
  if (await isSuperSpace()) return SUPER_BRAND;
  const slug = slugOr((await cookies()).get(RESTO_COOKIE)?.value);
  return slug ? fetchBrand(slug) : FALLBACK_BRAND;
}

// Nom, couleurs et logo viennent de la fiche du resto (base de données) : rien n'est écrit en dur ici.
export async function generateMetadata(): Promise<Metadata> {
  if (await isSuperSpace()) {
    // Ni manifeste (pas installable au nom d'un resto), ni indexation, ni icône de resto.
    return {
      title: { default: SUPER_BRAND.nom, template: `%s · ${SUPER_BRAND.nom}` },
      robots: { index: false, follow: false },
      formatDetection: { telephone: false },
      icons: { icon: [{ url: SUPER_ICON, type: "image/svg+xml" }] },
    };
  }
  const brand = await currentBrand();
  if (brand.slug) return restoMetadata({ ...brand, slug: brand.slug });
  return {
    manifest: "/manifest.webmanifest",
    title: { default: brand.nom, template: `%s · ${brand.nom}` },
    description: `Tes tâches de service, avec rappel. ${brand.nom}.`,
    applicationName: brand.nom,
    appleWebApp: { capable: true, title: brand.nom, statusBarStyle: "default" },
    formatDetection: { telephone: false },
    icons: {
      icon: [
        { url: "/icons/neutral/icon.svg", type: "image/svg+xml" },
        { url: "/icons/neutral/favicon-32.png", sizes: "32x32", type: "image/png" },
      ],
      apple: [{ url: "/icons/neutral/apple-touch-icon.png", sizes: "180x180" }],
    },
  };
}

export async function generateViewport(): Promise<Viewport> {
  return { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: THEME_BG[resolveTheme(DEFAULT_THEME_PREF, false)] };
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  const superSpace = await isSuperSpace();
  const brand = await currentBrand();
  return (
    <html lang="fr" className={inter.variable} data-theme={resolveTheme(DEFAULT_THEME_PREF, false)} style={brandCssVars(brand) as CSSProperties} suppressHydrationWarning>
      <head>
        {/* Thème sombre / clair de cet appareil, appliqué avant tout affichage (aucun flash). */}
        <script dangerouslySetInnerHTML={{ __html: THEME_GATE_SCRIPT }} />
        {/* Avant le premier affichage : décide si l'écran de présentation doit apparaître (cold start seulement). */}
        <script dangerouslySetInnerHTML={{ __html: SPLASH_GATE_SCRIPT }} />
        {/* …et applique les couleurs du dernier resto utilisé sur ce téléphone (sinon celles, neutres, de l'app, posées par le serveur). */}
        {!superSpace && <script dangerouslySetInnerHTML={{ __html: BRAND_GATE_SCRIPT }} />}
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
