import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Poppins } from "next/font/google";
import { AppShell } from "@/components/AppShell";
import { SplashScreen } from "@/components/SplashScreen";
import { SPLASH_GATE_SCRIPT } from "@/lib/splash";
import { STARTUP_IMAGES } from "@/lib/startup-images";
import "./globals.css";

const poppins = Poppins({
  weight: ["400", "500", "600", "700", "800"],
  subsets: ["latin"],
  variable: "--font-poppins",
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: "HB Rappels", template: "%s · HB Rappels" },
  description: "Tes tâches de service, avec rappel. Hashtag Bangers, Roubaix.",
  applicationName: "HB Rappels",
  // startupImage : écran de lancement rose sur iPhone (aucun flash blanc avant l'animation).
  appleWebApp: { capable: true, title: "HB Rappels", statusBarStyle: "default", startupImage: STARTUP_IMAGES },
  formatDetection: { telephone: false },
  icons: {
    icon: [
      { url: "/icons/icon.svg", type: "image/svg+xml" },
      { url: "/icons/favicon-32.png", sizes: "32x32", type: "image/png" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#fff8fb",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="fr" className={poppins.variable} suppressHydrationWarning>
      <head>
        {/* Avant le premier affichage : décide si l'écran de présentation doit apparaître (cold start seulement). */}
        <script dangerouslySetInnerHTML={{ __html: SPLASH_GATE_SCRIPT }} />
      </head>
      <body className="antialiased">
        <SplashScreen />
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
