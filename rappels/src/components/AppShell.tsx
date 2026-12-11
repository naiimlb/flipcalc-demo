"use client";

import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { retryAuth, signOut, useAuth } from "@/lib/auth";
import { useAppState } from "@/lib/store";
import { loginUrl, nextFromSearch, safeNext } from "@/lib/redirect";
import { useSidebarPref } from "@/lib/sidebar";
import { CommandPalette } from "./CommandPalette";
import { JoinResto } from "./JoinResto";
import { Logo } from "./Logo";
import { NumKeyboardBar } from "./NumKeyboardBar";
import { RestoOff } from "./RestoOff";
import { Reminders } from "./Reminders";
import { ServiceWorkerRegistration } from "./ServiceWorker";
import { Sidebar } from "./Sidebar";
import { ShortcutsHelp, useGlobalShortcuts } from "./Shortcuts";
import { Skeleton } from "./Skeleton";
import { SplashController } from "./SplashController";
import { SyncIndicator } from "./SyncIndicator";
import { TabBar } from "./TabBar";
import { MobileHeader, Topbar } from "./Topbar";
import { Toast } from "./Toast";

// /super/entree : l'entrée du super admin, séparée de la connexion des restos (aucun lien vers elle dans l'app).
const SUPER_ENTRY = "/super/entree";
// Écrans déjà refaits dans le nouveau design : ils profitent de toute la largeur (PC, tablette). Les autres restent dans leur colonne
// étroite d'avant, à côté du menu, jusqu'à leur refonte (étapes suivantes) : cette liste disparaît à la fin.
/** Écrans déjà refaits : pleine largeur. Les autres restent dans l'ancienne colonne étroite (jusqu'à leur migration). */
const WIDE_EXACT = ["/"];
const WIDE_PREFIX = ["/taches", "/tache/", "/missions/", "/mission/", "/test", "/apercu", "/planning", "/semaine", "/equipe", "/stock", "/suivi", "/bilan", "/historique", "/paie", "/caisse", "/gestion", "/reglages", "/membres", "/rejoindre", "/admin"];
const isWide = (path: string) => WIDE_EXACT.includes(path) || WIDE_PREFIX.some((p) => path === p || path.startsWith(p.endsWith("/") ? p : `${p}/`));
const PUBLIC_PATHS = ["/connexion", "/inscription", "/mot-de-passe-oublie", "/reinitialiser", "/r", SUPER_ENTRY];

/** Protège toutes les pages : sans connexion, redirection vers l'écran de connexion. */
export function AppShell({ children }: { children: ReactNode }) {
  const auth = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const prenom = useAppState()?.profile.prenom;
  const sidebarPref = useSidebarPref();
  const [palette, setPalette] = useState(false);
  const [help, setHelp] = useState(false);
  const openSearch = useCallback(() => setPalette(true), []);
  const openHelp = useCallback(() => setHelp(true), []);

  const isPublic = PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  const signedIn = auth.status === "signedIn";
  // Un lien de réinitialisation ouvre une session : on laisse la page /reinitialiser s'afficher.
  const onSuperEntry = pathname === SUPER_ENTRY;
  const leavePublic = signedIn && isPublic && pathname !== "/reinitialiser" && !pathname.startsWith("/r/") && !onSuperEntry; // la page d'installation d'un resto reste visible
  const toLogin = auth.status === "signedOut" && !isPublic;
  // Super admin : toujours dans son espace (/super), jamais dans l'app d'un resto. Tout autre compte n'a rien à faire dans /super.
  const isSuper = signedIn && auth.profile.superAdmin === true;
  const inSuper = pathname === "/super" || pathname.startsWith("/super/");
  const toSuper = isSuper && (!inSuper || onSuperEntry);
  const awayFromSuper = signedIn && !isSuper && inSuper && !onSuperEntry; // un compte de resto sur l'entrée voit un message, pas une redirection

  useEffect(() => {
    // Lien ouvert sans être connecté (ex. notification) : connexion, puis retour exactement sur la bonne page.
    // Espace super admin sans session : son entrée à lui, jamais la connexion d'un resto.
    if (toLogin && inSuper) router.replace(SUPER_ENTRY);
    else if (toLogin) router.replace(loginUrl(`${window.location.pathname}${window.location.search}`));
    else if (toSuper) router.replace("/super");
    else if (awayFromSuper) router.replace("/");
    else if (leavePublic) {
      // Lien d'invitation (« /inscription?code=… ») ouvert avec un compte déjà connecté : on va rejoindre ce resto.
      const code = pathname === "/inscription" ? new URLSearchParams(window.location.search).get("code") : null;
      router.replace(code ? `/rejoindre?code=${encodeURIComponent(code)}` : (nextFromSearch(window.location.search) ?? "/"));
    }
  }, [toLogin, toSuper, awayFromSuper, leavePublic, inSuper, router, pathname]);

  // Le service worker nous dit où aller quand on touche une notification alors que l'app est déjà ouverte.
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const onMessage = (e: MessageEvent) => {
      const d = e.data as { type?: string; url?: string } | null;
      if (d?.type !== "hb-open") return;
      e.ports[0]?.postMessage("ok"); // « reçu » : le service worker n'a pas à recharger la page
      const next = safeNext(d.url);
      if (next) router.push(next);
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    return () => navigator.serviceWorker.removeEventListener("message", onMessage);
  }, [router]);

  // La page d'installation d'un resto (/r/…) s'affiche toujours, connecté ou non, base reliée ou non.
  const restoPage = pathname.startsWith("/r/");
  let content: ReactNode = children;
  if (restoPage) {
    content = children;
  } else if (auth.status === "unconfigured") {
    content = (
      <div className="pt-6 text-center">
        <div className="mb-4 flex justify-center"><Logo height={56} /></div>
        <p className="text-xl font-extrabold">App pas encore reliée à Supabase</p>
        <p className="mt-2 text-sm text-mute">Il manque NEXT_PUBLIC_SUPABASE_URL et NEXT_PUBLIC_SUPABASE_ANON_KEY (voir docs/COMPTES.md).</p>
      </div>
    );
  } else if (auth.status === "error") {
    content = (
      <div className="pt-6 text-center">
        <div className="mb-4 flex justify-center"><Logo height={56} /></div>
        <p className="text-xl font-extrabold">Oups 😬</p>
        <p className="mt-2 text-sm text-mute">{auth.message}</p>
        <button type="button" onClick={retryAuth} className="mt-5 min-h-14 rounded-full bg-pink px-8 text-lg font-extrabold text-white shadow-pop">
          Réessayer
        </button>
      </div>
    );
  } else if (auth.status === "loading" || toLogin || leavePublic || toSuper || awayFromSuper) {
    content = <Skeleton />;
  } else if (signedIn && auth.profile.restoOff) {
    content = <RestoOff statut={auth.profile.restoOff.statut} nom={auth.profile.restoOff.nom} />;
  } else if (signedIn && auth.profile.restoId === null && !isSuper && pathname !== "/rejoindre") {
    // Compte rattaché à aucun resto (nouvel employé sans code, ou retiré de son resto) : il lui faut un code d'invitation.
    content = (
      <div className="pt-4">
        <div className="mb-4 flex justify-center"><Logo height={56} /></div>
        <h1 className="h-street text-center text-3xl">Bienvenue {auth.profile.prenom} 👋</h1>
        <p className="mb-5 mt-2 text-center text-[15px] font-medium text-mute">Tu n&apos;es rattaché à aucun restaurant. Entre le code d&apos;invitation donné par ton responsable.</p>
        <JoinResto />
        <button type="button" onClick={() => void signOut()} className="mt-6 min-h-11 w-full text-sm font-bold text-mute underline">Me déconnecter (pas le bon compte ?)</button>
      </div>
    );
  }

  const showNav = signedIn && !isPublic && auth.profile.restoId !== null && !auth.profile.restoOff;
  useGlobalShortcuts(showNav, openSearch, openHelp);
  // Espace super admin : sa propre coque (barre latérale, pleine largeur), sans rien de celle des restos.
  if (signedIn && isSuper && inSuper && !onSuperEntry && !toSuper) {
    return (
      <div className="app-shell">
        <ServiceWorkerRegistration />
        <Toast />
        {content}
      </div>
    );
  }
  const wide = isWide(pathname) || (isPublic && !onSuperEntry && !restoPage);
  const column = wide ? "mx-auto w-full max-w-[1200px]" : "mx-auto w-full max-w-[430px] md:max-w-[560px]";

  return (
    <div className="app-shell" data-sb={sidebarPref}>
      <ServiceWorkerRegistration />
      <SplashController ready={auth.status !== "loading"} prenom={signedIn ? (prenom ?? null) : null} />
      {signedIn && <Reminders />}
      <Toast />
      {signedIn && <SyncIndicator />}
      <NumKeyboardBar />
      {showNav && <Sidebar />}
      <div className={showNav ? "md:pl-[var(--sidebar-w)]" : ""}>
        {showNav && <Topbar onSearch={openSearch} />}
        <div className={`pt-safe kb-pad px-4 pb-32 md:pb-12 ${showNav ? "md:px-6 md:pt-6 lg:px-8" : ""}`}>
          {auth.status === "signedIn" && auth.offline && (
            <p role="status" className={`${column} mb-4 rounded-card border border-warn/30 bg-warn/10 px-3 py-2.5 text-small text-fg`}>
              Hors ligne : tu vois tes dernières données. Tu restes connecté ; tes modifications ne seront enregistrées qu&apos;avec du réseau.
            </p>
          )}
          <div className={column}>
            {showNav && wide && <MobileHeader onSearch={openSearch} />}
            {/* Chaque page arrive en fondu avec un très léger glissement (les formulaires un peu plus bas, comme une feuille). */}
            <div key={pathname} className={pathname === "/caisse" ? "page-fade" : pathname.startsWith("/tache/") ? "page-enter-up" : "page-enter"}>
              {content}
            </div>
          </div>
        </div>
      </div>
      {showNav && <TabBar />}
      {palette && <CommandPalette onClose={() => setPalette(false)} />}
      {help && <ShortcutsHelp onClose={() => setHelp(false)} />}
    </div>
  );
}
