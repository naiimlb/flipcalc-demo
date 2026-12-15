"use client";

import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { bootSpace, retryAuth, signOut, useAuth } from "@/lib/auth";
import { spaceOfPath } from "@/lib/space";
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
import { Button } from "./ui";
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
const WIDE_PREFIX = ["/taches", "/tache/", "/missions/", "/mission/", "/test", "/apercu", "/planning", "/semaine", "/equipe", "/stock", "/courses", "/suivi", "/bilan", "/historique", "/paie", "/caisse", "/gestion", "/reglages", "/membres", "/rejoindre", "/admin"];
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
  // Deux espaces séparés, chacun avec SA session : l'app des restos, et /super (super admin). Ils ne se redirigent jamais l'un vers l'autre :
  // une session de resto n'existe pas dans /super, une session super admin n'existe pas dans l'app des restos.
  const isSuper = signedIn && auth.profile.superAdmin === true;
  const inSuper = spaceOfPath(pathname) === "super";
  const toSuper = isSuper && onSuperEntry; // déjà connecté en super admin sur la page d'entrée : directement son espace
  // La page a été chargée dans l'autre espace (navigation sans rechargement) : on recharge, pour repartir de la bonne session.
  const crossSpace = spaceOfPath(pathname) !== bootSpace;

  useEffect(() => {
    // Lien ouvert sans être connecté (ex. notification) : connexion, puis retour exactement sur la bonne page.
    // Espace super admin sans session : son entrée à lui, jamais la connexion d'un resto.
    if (crossSpace) window.location.replace(`${window.location.pathname}${window.location.search}`);
    else if (toLogin && inSuper) router.replace(SUPER_ENTRY);
    else if (toLogin) router.replace(loginUrl(`${window.location.pathname}${window.location.search}`));
    else if (toSuper) router.replace("/super");
    else if (leavePublic) {
      // Lien d'invitation (« /inscription?code=… ») ouvert avec un compte déjà connecté : on va rejoindre ce resto.
      const code = pathname === "/inscription" ? new URLSearchParams(window.location.search).get("code") : null;
      router.replace(code ? `/rejoindre?code=${encodeURIComponent(code)}` : (nextFromSearch(window.location.search) ?? "/"));
    }
  }, [toLogin, toSuper, crossSpace, leavePublic, inSuper, router, pathname]);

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
        <p className="text-title font-semibold">App pas encore reliée à Supabase</p>
        <p className="mt-2 text-small text-muted">Il manque NEXT_PUBLIC_SUPABASE_URL et NEXT_PUBLIC_SUPABASE_ANON_KEY (voir docs/COMPTES.md).</p>
      </div>
    );
  } else if (auth.status === "error") {
    content = (
      <div className="pt-6 text-center">
        <div className="mb-4 flex justify-center"><Logo height={56} /></div>
        <p className="text-title font-semibold">Oups, ça n&apos;a pas marché</p>
        <p className="mt-2 text-small text-muted">{auth.message}</p>
        <Button variant="primary" className="mt-5 px-8" onClick={retryAuth}>Réessayer</Button>
      </div>
    );
  } else if (auth.status === "loading" || toLogin || leavePublic || toSuper || crossSpace) {
    content = <Skeleton />;
  } else if (signedIn && auth.profile.restoOff) {
    content = <RestoOff statut={auth.profile.restoOff.statut} nom={auth.profile.restoOff.nom} />;
  } else if (signedIn && auth.profile.restoId === null && !isSuper && pathname !== "/rejoindre") {
    // Compte rattaché à aucun resto (nouvel employé sans code, ou retiré de son resto) : il lui faut un code d'invitation.
    content = (
      <div className="pt-4">
        <div className="mb-4 flex justify-center"><Logo height={56} /></div>
        <h1 className="text-center text-title font-semibold">Bienvenue {auth.profile.prenom}</h1>
        <p className="mb-5 mt-2 text-center text-body text-muted">Tu n&apos;es rattaché à aucun restaurant. Entre le code d&apos;invitation donné par ton responsable.</p>
        <JoinResto />
        <Button variant="ghost" full className="mt-6" onClick={() => void signOut()}>Me déconnecter (pas le bon compte ?)</Button>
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
