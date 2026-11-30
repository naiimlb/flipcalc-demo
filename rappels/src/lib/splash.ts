// Écran de présentation : quand l'afficher, et comment il se ferme. Les durées vivent dans globals.css (--splash-*).

/** Réglage « Afficher l'écran de présentation » (propre à l'appareil, activé par défaut). */
export const SPLASH_SETTING_KEY = "hb-splash";
/** Posé dès que l'écran a été montré pendant cette session : un simple retour sur l'app ne le rejoue pas. */
export const SPLASH_LAUNCHED_KEY = "hb-launched";
/** Pages d'ouverture normale : seules celles-ci montrent l'écran. Une notification ouvre /taches/…, /bilan… : jamais d'écran. */
export const SPLASH_PATHS = ["/", "/connexion", "/inscription", "/mot-de-passe-oublie"];

/** Décision pure (testée) : faut-il montrer l'écran de présentation ? */
export function shouldShowSplash(path: string, setting: string | null, launched: string | null): boolean {
  if (setting === "off") return false;
  if (launched === "1") return false;
  return SPLASH_PATHS.includes(path);
}

/**
 * Script exécuté AVANT le premier affichage (dans <head>) : il pose html[data-splash="off"] quand l'écran ne doit pas apparaître,
 * pour qu'il n'y ait aucun clignotement. Même règle que shouldShowSplash, écrite en texte pour tourner sans attendre React.
 */
export const SPLASH_GATE_SCRIPT = `(function(){try{var d=document.documentElement,s=null,l=null;try{s=localStorage.getItem(${JSON.stringify(SPLASH_SETTING_KEY)});l=sessionStorage.getItem(${JSON.stringify(SPLASH_LAUNCHED_KEY)})}catch(e){}var ok=${JSON.stringify(SPLASH_PATHS)}.indexOf(location.pathname)>-1&&s!=="off"&&l!=="1";if(!ok)d.setAttribute("data-splash","off")}catch(e){}})();`;

/** Lit une durée CSS (« 1100ms » ou « 1.1s ») sur <html> : c'est globals.css qui décide, pas le code. */
export function cssMs(name: string, fallback: number): number {
  if (typeof document === "undefined") return fallback;
  const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const n = parseFloat(raw);
  if (!Number.isFinite(n)) return fallback;
  return raw.endsWith("ms") ? n : raw.endsWith("s") ? n * 1000 : fallback;
}
