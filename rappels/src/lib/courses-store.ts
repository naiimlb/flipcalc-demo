"use client";

import { useEffect, useSyncExternalStore } from "react";
import type { Article, Ligne, Magasin, Recent } from "./courses";
import { appliquerFile, ajouterFile, chargerCache, chargerFile, chargerTerminer, cleCache, cleDernier, cleEnCours, cleFileGlobale, cleTerminer, envoyerFile, reprendreAnciennesFiles, retirerFile, sauverCache, sauverTerminer, type CAction, type KV, type TermineEnFile } from "./courses-offline";
import { appliquerActions, estReseau, fetchCoursesInfo, listArticles, listLignes, listMagasins, listRecents, terminerCourses, type CoursesInfo } from "./courses-data";
import { useAppState } from "./store";

// Le « cerveau » de l'écran Courses : UNE copie des magasins et des produits, gardée sur le téléphone.
//  - l'écran s'ouvre tout de suite avec cette copie (jamais d'écran de chargement bloquant), puis se met à jour sans bruit ;
//  - chaque geste (cocher, ajouter, modifier…) s'affiche immédiatement et part dans une file, envoyée en arrière-plan ;
//  - on ne recharge pas toute la liste après chaque geste : la réponse du serveur est appliquée sur place (rien ne clignote) ;
//  - toutes les 20 secondes (écran visible), au retour sur l'application et au retour du réseau : mise à jour de la copie,
//    pour voir ce que les autres ont fait.

export type CoursesView = {
  info: CoursesInfo | null;
  magasins: Magasin[] | null;
  /** Produits de TOUS les magasins : copie du serveur + gestes pas encore envoyés, moins ceux qu'on est en train de supprimer. */
  lignes: Ligne[] | null;
  articles: Article[];
  recents: Recent[];
  enAttente: number;
  horsLigne: boolean;
  erreur: string;
};
const VIDE: CoursesView = { info: null, magasins: null, lignes: null, articles: [], recents: [], enAttente: 0, horsLigne: false, erreur: "" };

type Raw = {
  info: CoursesInfo | null; magasins: Magasin[] | null; base: Ligne[] | null; articles: Article[]; recents: Recent[];
  file: CAction[]; termines: TermineEnFile[]; masques: ReadonlySet<string>; horsLigne: boolean; erreur: string;
};
const RAW0: Raw = { info: null, magasins: null, base: null, articles: [], recents: [], file: [], termines: [], masques: new Set(), horsLigne: false, erreur: "" };

const CYCLE_MS = 20_000;
const LENT_MS = 5 * 60_000;

let ctx: { userId: string; restoId: string } | null = null;
let raw: Raw = RAW0;
let view: CoursesView = VIDE;
let flushP: Promise<void> | null = null;
let quick: ReturnType<typeof setTimeout> | undefined;
let refreshing = false;
let sentVersion = 0; // augmente à chaque envoi confirmé : une lecture commencée avant n'écrase jamais un achat envoyé pendant ce temps
let lastSlow = 0;
let dirty = false; // un ajout / une modification vient d'être envoyé : relire la liste dès que possible (le serveur fusionne les doublons)
let cacheTimer: ReturnType<typeof setTimeout> | undefined;
let cycle: ReturnType<typeof setInterval> | undefined;
let listening = false;
const listeners = new Set<() => void>();
const timersSuppr = new Map<string, { t: ReturnType<typeof setTimeout>; go: () => void }>();

const kv = (): KV | null => {
  try { return typeof localStorage === "undefined" ? null : localStorage; } catch { return null; }
};
const online = () => typeof navigator === "undefined" || navigator.onLine !== false;

function recompute() {
  const lignes = raw.base ? appliquerFile(raw.base, raw.file) : null;
  view = {
    info: raw.info,
    magasins: raw.magasins,
    lignes: lignes && raw.masques.size ? lignes.filter((l) => !raw.masques.has(l.id)) : lignes,
    articles: raw.articles,
    recents: raw.recents,
    enAttente: raw.file.length + raw.termines.length,
    horsLigne: raw.horsLigne,
    erreur: raw.erreur,
  };
}
function emit() {
  recompute();
  listeners.forEach((l) => l());
}
function set(patch: Partial<Raw>) {
  raw = { ...raw, ...patch };
  emit();
}

// ----------------------------------------------------------------------------------------------- stockage ---
function persistCacheNow() {
  clearTimeout(cacheTimer);
  const s = kv();
  if (!s || !ctx) return;
  sauverCache(s, cleCache(ctx.userId, ctx.restoId), { info: raw.info?.hors ? null : raw.info, magasins: raw.magasins, lignes: raw.base, articles: raw.articles, recents: raw.recents });
}
/** La copie est réécrite au repos (pas à chaque toucher) : un seul écrit pour une rafale de gestes. */
function persistCacheSoon() {
  clearTimeout(cacheTimer);
  cacheTimer = setTimeout(persistCacheNow, 800);
}
const persistTerminer = () => { const s = kv(); if (s && ctx) sauverTerminer(s, cleTerminer(ctx.userId, ctx.restoId), raw.termines); };

// ------------------------------------------------------------------------------------------------ envoi ---
/** Un seul envoi à la fois ; qui le demande pendant qu'il tourne attend le même (utile à « Terminer »). */
function flush(): Promise<void> {
  if (!ctx) return Promise.resolve();
  if (!flushP) flushP = envoyer().finally(() => { flushP = null; });
  return flushP;
}
async function envoyer(): Promise<void> {
  if (!ctx) return;
  const s = kv();
  const fileKey = cleFileGlobale(ctx.userId, ctx.restoId);
  try {
    for (let tour = 0; tour < 5 && raw.file.length > 0; tour++) {
      const r = await envoyerFile([...raw.file], appliquerActions, (ids) => {
        const gone = new Set(ids);
        const faites = raw.file.filter((a) => gone.has(a.id));
        if (faites.some((a) => a.t === "ajout" || a.t === "modifie" || a.t === "supprime")) dirty = true;
        // d'un seul coup : le produit reste coché à l'écran (la copie reçoit le geste au moment où il sort de la file)
        const base = raw.base ? appliquerFile(raw.base, faites) : raw.base;
        raw = { ...raw, base, file: raw.file.filter((a) => !gone.has(a.id)) };
        sentVersion++;
        if (s) retirerFile(s, fileKey, ids);
        persistCacheSoon();
        emit();
      });
      if (r.echec) {
        set({ horsLigne: true });
        return;
      }
    }
    if (raw.horsLigne || raw.erreur) set({ horsLigne: false, erreur: "" });
    await flushTerminer();
  } catch (e) {
    set({ horsLigne: true, erreur: estReseau(e) || !(e instanceof Error) ? "" : e.message });
  }
}

/** Fins de courses demandées sans réseau : envoyées une seule fois (même clé), après les achats. */
async function flushTerminer() {
  while (raw.termines.length > 0 && raw.file.length === 0) {
    const t = raw.termines[0]!;
    try {
      await terminerCourses(t.magasinId, t.cle);
    } catch (e) {
      if (estReseau(e)) { set({ horsLigne: true }); return; }
      // refus de la base (déjà terminé, liste vide…) : on abandonne cette demande plutôt que de la renvoyer sans fin
    }
    raw = { ...raw, termines: raw.termines.slice(1) };
    persistTerminer();
    dirty = true;
    emit();
  }
}

export function sync(): Promise<void> {
  return flush().then(() => refresh());
}

// ------------------------------------------------------------------------------------------ lecture serveur ---
const HORS: CoursesInfo = { actif: false, responsable: false, hors: true };
async function refresh(opts: { lent?: boolean } = {}): Promise<void> {
  if (!ctx || refreshing) return;
  if (!online()) {
    if (raw.info === null) set({ info: HORS, horsLigne: true }); // rien de connu sur ce téléphone et pas de réseau : on le dit (jamais un écran vide)
    return;
  }
  refreshing = true;
  const c = ctx;
  const v = sentVersion;
  const lent = opts.lent || Date.now() - lastSlow > LENT_MS || raw.info === null || raw.info.hors === true;
  try {
    const [magasins, lignes, info, articles, recents] = await Promise.all([
      listMagasins(),
      listLignes(),
      lent ? fetchCoursesInfo() : Promise.resolve(null),
      lent ? listArticles().catch(() => null) : Promise.resolve(null),
      lent ? listRecents().catch(() => null) : Promise.resolve(null),
    ]);
    if (ctx !== c) return;
    const patch: Partial<Raw> = { magasins, horsLigne: false, erreur: "" };
    // Une lecture qui a croisé un envoi peut être en retard sur celui-ci : on la jette et on recommence au prochain tour.
    if (flushP === null && v === sentVersion) { patch.base = lignes; dirty = false; }
    else dirty = true;
    if (info) patch.info = info;
    if (articles) patch.articles = articles;
    if (recents) patch.recents = recents;
    if (lent) lastSlow = Date.now();
    set(patch);
    persistCacheSoon();
  } catch (e) {
    if (ctx !== c) return;
    if (estReseau(e)) set(raw.info === null ? { horsLigne: true, info: HORS } : { horsLigne: true });
    else if (raw.info === null) set({ info: { actif: false, responsable: false } });
    else set({ erreur: e instanceof Error ? e.message : "" });
  } finally {
    refreshing = false;
  }
}

function tick() {
  if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
  void flush().then(() => refresh());
}

// --------------------------------------------------------------------------------------------- démarrage ---
const onOnline = () => void sync();
const onVisible = () => { if (document.visibilityState === "visible") void sync(); else validerSuppressions(); };
const onHide = () => { validerSuppressions(); persistCacheNow(); };

function startTimers() {
  if (listening || typeof window === "undefined") return;
  listening = true;
  window.addEventListener("online", onOnline);
  window.addEventListener("pagehide", onHide);
  document.addEventListener("visibilitychange", onVisible);
  cycle = setInterval(tick, CYCLE_MS);
}
function stopTimers() {
  if (!listening) return;
  listening = false;
  window.removeEventListener("online", onOnline);
  window.removeEventListener("pagehide", onHide);
  document.removeEventListener("visibilitychange", onVisible);
  clearInterval(cycle);
}

/** Relie le magasin de données à la personne et au resto actifs : charge la copie gardée sur ce téléphone puis se met à jour. */
function bind(userId: string, restoId: string) {
  if (ctx && ctx.userId === userId && ctx.restoId === restoId) { startTimers(); return; }
  validerSuppressions();
  persistCacheNow();
  ctx = { userId, restoId };
  lastSlow = 0;
  dirty = false;
  const s = kv();
  const cache = s ? chargerCache(s, cleCache(userId, restoId)) : null;
  const fileKey = cleFileGlobale(userId, restoId);
  if (s) reprendreAnciennesFiles(s as KV & { length: number; key: (i: number) => string | null }, userId, fileKey);
  raw = {
    ...RAW0,
    info: (cache?.info as CoursesInfo | null) ?? null,
    magasins: (cache?.magasins as Magasin[] | null) ?? null,
    base: cache?.lignes ?? null,
    articles: (cache?.articles as Article[] | undefined) ?? [],
    recents: (cache?.recents as Recent[] | undefined) ?? [],
    file: s ? chargerFile(s, fileKey) : [],
    termines: s ? chargerTerminer(s, cleTerminer(userId, restoId)) : [],
  };
  emit();
  startTimers();
  void sync();
}

// ------------------------------------------------------------------------------------------------ gestes ---
/** Un geste de l'utilisateur : il s'affiche tout de suite, part dans la file (gardée sur le téléphone), puis est envoyé en arrière-plan. */
export function enqueue(a: CAction) {
  if (!ctx) return;
  const s = kv();
  const file = s ? ajouterFile(s, cleFileGlobale(ctx.userId, ctx.restoId), a) : [...raw.file, a];
  set({ file });
  void flush().then(relireBientot);
}
/** Après un ajout ou une modification envoyés : relire la liste (le serveur fusionne les doublons), sans attendre le prochain cycle. */
function relireBientot() {
  if (!dirty || raw.file.length > 0) return;
  clearTimeout(quick);
  quick = setTimeout(() => void refresh(), 1200);
}

/** Supprimer un produit avec « Annuler » : il disparaît tout de suite, la suppression part après `ms` si on n'annule pas. Renvoie la fonction d'annulation. */
export function supprimerAvecAnnulation(ligneId: string, enqueueSuppr: (id: string) => CAction, ms = 6000): () => void {
  const masques = new Set(raw.masques);
  masques.add(ligneId);
  set({ masques });
  const retirer = () => {
    const m = new Set(raw.masques);
    m.delete(ligneId);
    raw = { ...raw, masques: m };
  };
  const go = () => {
    const e = timersSuppr.get(ligneId);
    if (!e) return;
    clearTimeout(e.t);
    timersSuppr.delete(ligneId);
    enqueue(enqueueSuppr(ligneId)); // la ligne sort de l'affichage via la file : on peut lever le masque
    retirer();
    emit();
  };
  timersSuppr.set(ligneId, { t: setTimeout(go, ms), go });
  return () => {
    const e = timersSuppr.get(ligneId);
    if (!e) return;
    clearTimeout(e.t);
    timersSuppr.delete(ligneId);
    retirer();
    emit();
  };
}
function validerSuppressions() {
  for (const e of [...timersSuppr.values()]) e.go();
}

/** Mémorise un produit tout juste ajouté comme « récent » (il revient en pastille dès la prochaine fois, même sans réseau). */
export function noterRecent(r: Recent) {
  const rest = raw.recents.filter((x) => x.nom.toLowerCase() !== r.nom.toLowerCase());
  set({ recents: [r, ...rest].slice(0, 150) });
  persistCacheSoon();
}

export type FinCourses = { id: string } | { enFile: true };
/**
 * Terminer les courses d'un magasin : envoie d'abord les achats en attente, puis fige le résumé. Sans réseau, la demande est gardée
 * (une seule fois, même clé) et part dès que le réseau revient.
 */
export async function terminer(magasinId: string, cle: string): Promise<FinCourses> {
  await flush();
  if (raw.file.length === 0 && online()) {
    try {
      const id = await terminerCourses(magasinId, cle);
      dirty = true;
      void refresh();
      return { id };
    } catch (e) {
      if (!estReseau(e)) throw e;
    }
  }
  if (!raw.termines.some((t) => t.cle === cle)) {
    raw = { ...raw, termines: [...raw.termines, { cle, magasinId, at: new Date().toISOString() }] };
    persistTerminer();
  }
  set({ horsLigne: true });
  return { enFile: true };
}

/** Le dernier magasin utilisé par cette personne (sert à choisir le magasin du jour). */
export function lireDernier(): string | null {
  const s = kv();
  if (!s || !ctx) return null;
  try { return s.getItem(cleDernier(ctx.userId, ctx.restoId)); } catch { return null; }
}
export function ecrireDernier(id: string) {
  const s = kv();
  if (!s || !ctx) return;
  try { s.setItem(cleDernier(ctx.userId, ctx.restoId), id); } catch { /* rien */ }
}

/** « En courses » : mémorisé 12 h pour reprendre au même endroit après un rechargement (le téléphone qui se verrouille, l'app qui se ferme). */
const ENCOURS_MS = 12 * 3600_000;
export function lireEnCourses(): string | null {
  const s = kv();
  if (!s || !ctx) return null;
  try {
    const v = JSON.parse(s.getItem(cleEnCours(ctx.userId, ctx.restoId)) ?? "null") as { id: string; at: number } | null;
    return v && Date.now() - v.at < ENCOURS_MS ? v.id : null;
  } catch { return null; }
}
export function ecrireEnCourses(id: string | null) {
  const s = kv();
  if (!s || !ctx) return;
  try {
    if (id) s.setItem(cleEnCours(ctx.userId, ctx.restoId), JSON.stringify({ id, at: Date.now() }));
    else s.removeItem(cleEnCours(ctx.userId, ctx.restoId));
  } catch { /* rien */ }
}

// ------------------------------------------------------------------------------------------------ hook ---
function subscribe(cb: () => void) {
  listeners.add(cb);
  if (ctx) startTimers();
  return () => {
    listeners.delete(cb);
    if (listeners.size === 0) { stopTimers(); persistCacheNow(); }
  };
}

/** Les données de Courses : copie locale affichée tout de suite, mises à jour en arrière-plan. */
export function useCourses(): CoursesView & { pret: boolean; envoyer: typeof enqueue } {
  const app = useAppState();
  const userId = app?.profile.id ?? null;
  const restoId = app?.profile.restoId ?? null;
  const v = useSyncExternalStore(subscribe, () => view, () => VIDE);
  useEffect(() => {
    if (userId && restoId) bind(userId, restoId);
  }, [userId, restoId]);
  const ok = !!ctx && !!userId && ctx.userId === userId && ctx.restoId === restoId;
  const cur = ok ? v : VIDE;
  return { ...cur, pret: cur.info !== null && cur.magasins !== null && cur.lignes !== null, envoyer: enqueue };
}

/** Pour les tests : remet le magasin de données à zéro. */
export function __reset() {
  stopTimers();
  clearTimeout(cacheTimer);
  for (const e of timersSuppr.values()) clearTimeout(e.t);
  timersSuppr.clear();
  ctx = null; raw = RAW0; view = VIDE; flushP = null; refreshing = false; clearTimeout(quick); sentVersion = 0; dirty = false; lastSlow = 0;
}

/** Pour les tests : relie le magasin de données sans passer par React. */
export const __bind = bind;
export const __view = () => view;
export const __persist = () => persistCacheNow();
export const __refresh = () => refresh({ lent: true });
