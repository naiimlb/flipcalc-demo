/**
 * Écran de présentation : rendu par le SERVEUR dans le HTML (donc visible dès le premier affichage, aucun flash blanc).
 * Son animation est en CSS pur (voir globals.css). SplashController le ferme dès que l'app est prête.
 */
export function SplashScreen() {
  return (
    <div id="hb-splash" aria-hidden="true">
      <div className="hb-logo">#HB</div>
      <div className="hb-line" />
      <p className="hb-name">Hashtagbangers</p>
      <p className="hb-tag">Ton service, sous contrôle.</p>
    </div>
  );
}
