// Écrans de lancement iPhone (apple-touch-startup-image) : fond sombre uni, à la taille exacte de chaque modèle.
// Le fond uni se prolonge sans à-coup dans l'écran de présentation animé (même couleur : #hb-splash dans globals.css).
// Générés par scripts/generate-splash.mjs.
/** Fond de l'écran de lancement et de présentation : le fond du thème sombre, identique pour tous les restos. */
export const STARTUP_BG = "#101113";
const MODELS: { w: number; h: number; ratio: number }[] = [
  { w: 440, h: 956, ratio: 3 }, // 16 Pro Max
  { w: 402, h: 874, ratio: 3 }, // 16 Pro
  { w: 430, h: 932, ratio: 3 }, // 14 Pro Max, 15 Plus, 15 Pro Max, 16 Plus
  { w: 393, h: 852, ratio: 3 }, // 14 Pro, 15, 15 Pro, 16
  { w: 428, h: 926, ratio: 3 }, // 12 / 13 Pro Max, 14 Plus
  { w: 390, h: 844, ratio: 3 }, // 12, 13, 14
  { w: 375, h: 812, ratio: 3 }, // X, XS, 11 Pro
  { w: 360, h: 780, ratio: 3 }, // 12 mini, 13 mini
  { w: 414, h: 896, ratio: 3 }, // XS Max, 11 Pro Max
  { w: 414, h: 896, ratio: 2 }, // XR, 11
  { w: 414, h: 736, ratio: 3 }, // 8 Plus
  { w: 375, h: 667, ratio: 2 }, // 8, SE 2 / 3
  { w: 320, h: 568, ratio: 2 }, // SE 1
];

export const launchName = (m: { w: number; h: number; ratio: number }) => `launch-${m.w * m.ratio}x${m.h * m.ratio}.png`;
export const startupFile = (m: { w: number; h: number; ratio: number }) => `/splash/${launchName(m)}`;
export const STARTUP_MODELS = MODELS;

/** Dimensions exactes (en pixels) des écrans de lancement connus : « launch-1179x2556.png » → vrai. */
export const isLaunchName = (file: string) => MODELS.some((m) => launchName(m) === file);

const media = (m: { w: number; h: number; ratio: number }) =>
  `(device-width: ${m.w}px) and (device-height: ${m.h}px) and (-webkit-device-pixel-ratio: ${m.ratio}) and (orientation: portrait)`;

/** Écrans de lancement du resto par défaut (fichiers fixes) ; pour un resto précis : `startupImagesFor(adresse)`. */
export const STARTUP_IMAGES = MODELS.map((m) => ({ url: startupFile(m), media: media(m) }));

/** Écrans de lancement aux couleurs d'un resto : `splash(fichier)` donne l'adresse de chaque image. */
export const startupImagesFor = (splash: (file: string) => string) => MODELS.map((m) => ({ url: splash(launchName(m)), media: media(m) }));
