// Quel resto cette installation / ce téléphone utilise : l'adresse courte (« slug ») du resto, gardée dans un cookie.
// Le cookie ne sert qu'à choisir le nom, l'icône et les couleurs de la première page : les DONNÉES, elles, dépendent
// toujours du compte connecté (la base ne donne à chacun que son resto).
export const RESTO_COOKIE = "hb-resto";

const SLUG = /^[a-z0-9-]{2,40}$/;
export const isSlug = (v: unknown): v is string => typeof v === "string" && SLUG.test(v);

/** Le slug d'une valeur de cookie, ou undefined si elle n'est pas valide (jamais d'erreur). */
export const slugOr = (v: string | null | undefined): string | undefined => (isSlug(v) ? v : undefined);

/** Adresses propres à un resto. */
export const restoPaths = (slug: string) => ({
  page: `/r/${slug}`,
  start: `/r/${slug}/app`,
  manifest: `/r/${slug}/manifest.webmanifest`,
  icon: (name: IconName) => `/r/${slug}/icon/${name}`,
  splash: (file: string) => `/r/${slug}/splash/${file}`,
});

export const ICON_NAMES = ["192", "512", "maskable-512", "apple-touch", "32"] as const;
export type IconName = (typeof ICON_NAMES)[number];
export const isIconName = (v: string): v is IconName => (ICON_NAMES as readonly string[]).includes(v);
