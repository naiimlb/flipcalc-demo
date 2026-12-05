import { SPLASH_BRAND_SCRIPT, splashSigleSize, type Brand } from "@/lib/brand";

/**
 * Écran de présentation : rendu par le SERVEUR dans le HTML (donc visible dès le premier affichage, aucun flash blanc).
 * Son animation est en CSS pur (voir globals.css). SplashController le ferme dès que l'app est prête.
 * Nom, sigle et couleur viennent de la fiche du resto ; un petit script les remplace par ceux du dernier resto utilisé sur ce téléphone.
 */
export function SplashScreen({ brand }: { brand: Brand }) {
  return (
    <>
      <div id="hb-splash" aria-hidden="true">
        <div id="hb-splash-logo" className="hb-logo" style={{ fontSize: splashSigleSize(brand.sigle) }} suppressHydrationWarning>{brand.sigle}</div>
        <div className="hb-line" />
        <p id="hb-splash-name" className="hb-name" suppressHydrationWarning>{brand.nom}</p>
        <p className="hb-tag">Ton service, sous contrôle.</p>
      </div>
      <script dangerouslySetInnerHTML={{ __html: SPLASH_BRAND_SCRIPT }} />
    </>
  );
}
