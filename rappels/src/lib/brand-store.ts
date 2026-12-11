"use client";

import { createContext, useContext, useSyncExternalStore } from "react";
import { BRAND_CACHE_KEY, brandCssVars, FALLBACK_BRAND, parseBrand, readBrand, serializeBrand, type Brand } from "./brand";
import { RESTO_COOKIE, isSlug } from "./resto-slug";
import { getSupabase } from "./supabase";

/** Marque lue par le serveur (resto par défaut) : sert au premier affichage, avant que la personne soit connectée. */
export const BrandContext = createContext<Brand>(FALLBACK_BRAND);

/** Marque imposée à tout un espace (super admin) : prime sur celle mémorisée sur le téléphone. */
const ForcedBrandContext = createContext<Brand | null>(null);
export const ForcedBrand = ForcedBrandContext.Provider;

let live: Brand | null = null; // marque du resto ACTIF de la personne (ou dernière connue sur ce téléphone)
let cacheRead = false;
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => (listeners.add(fn), () => void listeners.delete(fn));
function snapshot(): Brand | null {
  if (!cacheRead) {
    cacheRead = true;
    try {
      live = readBrand(localStorage.getItem(BRAND_CACHE_KEY));
    } catch {
      /* sans gravité */
    }
  }
  return live;
}

/** La marque à afficher : celle du resto actif si on la connaît, sinon celle du resto par défaut lue par le serveur. */
export function useBrand(): Brand {
  const initial = useContext(BrandContext);
  const forced = useContext(ForcedBrandContext);
  const mine = useSyncExternalStore(subscribe, snapshot, () => null);
  return forced ?? mine ?? initial;
}

/** Applique une marque : couleurs de toute l'app, mémoire du téléphone, écrans abonnés. */
export function setBrand(b: Brand) {
  live = b;
  cacheRead = true;
  const style = document.documentElement.style;
  for (const [k, v] of Object.entries(brandCssVars(b))) style.setProperty(k, v);
  try {
    localStorage.setItem(BRAND_CACHE_KEY, serializeBrand(b));
  } catch {
    /* sans gravité */
  }
  const theme = document.querySelector('meta[name="theme-color"]');
  if (theme) theme.setAttribute("content", b.colors.canvas);
  listeners.forEach((l) => l());
}

/** Lit la fiche du resto actif (la base ne la montre qu'à ses membres) et l'applique. Hors ligne : on garde la dernière marque. */
export async function syncBrand(restoId: string): Promise<void> {
  const { data, error } = await getSupabase().from("restaurants").select("slug,nom,sigle,logo_url,couleurs").eq("id", restoId).maybeSingle();
  if (error || !data) return;
  const brand = parseBrand(data as Parameters<typeof parseBrand>[0]);
  setBrand(brand);
  rememberResto(brand.slug);
}

/** Note le resto actif dans un cookie : à la prochaine ouverture, le serveur sert déjà son nom, son icône et ses couleurs. */
function rememberResto(slug: string | null) {
  if (!isSlug(slug)) return;
  try {
    document.cookie = `${RESTO_COOKIE}=${slug}; path=/; max-age=${60 * 60 * 24 * 400}; samesite=lax${location.protocol === "https:" ? "; secure" : ""}`;
  } catch {
    /* sans gravité */
  }
}
