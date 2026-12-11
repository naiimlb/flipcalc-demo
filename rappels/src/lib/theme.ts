// Thème de l'app : sombre, clair, ou celui de l'appareil. Réglage propre à CET appareil (comme la marque), appliqué avant le
// premier affichage par THEME_GATE_SCRIPT (aucun flash). Les couleurs de chaque thème sont dans globals.css.

export type ThemePref = "dark" | "light" | "system";
export type Theme = "dark" | "light";

export const THEME_KEY = "hb-theme";
/** Thème des appareils qui n'ont encore rien choisi. */
export const DEFAULT_THEME_PREF: ThemePref = "light";
/** Couleur de la barre du navigateur (meta theme-color) selon le thème : le fond de page. */
export const THEME_BG: Record<Theme, string> = { dark: "#101113", light: "#f7f7f8" };

const isPref = (v: unknown): v is ThemePref => v === "dark" || v === "light" || v === "system";
export const parsePref = (v: unknown): ThemePref => (isPref(v) ? v : DEFAULT_THEME_PREF);
export const resolveTheme = (pref: ThemePref, systemDark: boolean): Theme => (pref === "system" ? (systemDark ? "dark" : "light") : pref);

/** Posé dans <head> avant tout affichage : applique le thème (attribut data-theme, color-scheme, barre du navigateur). */
export const THEME_GATE_SCRIPT = `(function(){try{var p=null;try{p=localStorage.getItem(${JSON.stringify(THEME_KEY)})}catch(e){}if(p!=="dark"&&p!=="light"&&p!=="system")p=${JSON.stringify(DEFAULT_THEME_PREF)};var d=p==="dark"||(p==="system"&&window.matchMedia("(prefers-color-scheme: dark)").matches);var t=d?"dark":"light";var e=document.documentElement;e.setAttribute("data-theme",t);e.style.colorScheme=t;var m=document.querySelector('meta[name="theme-color"]');if(m)m.setAttribute("content",d?${JSON.stringify(THEME_BG.dark)}:${JSON.stringify(THEME_BG.light)})}catch(e){}})();`;
