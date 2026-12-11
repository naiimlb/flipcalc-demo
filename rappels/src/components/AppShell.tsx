"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { retryAuth, signOut, useAuth } from "@/lib/auth";
import { useAppState } from "@/lib/store";
import { loginUrl, nextFromSearch, safeNext } from "@/lib/redirect";
import { JoinResto } from "./JoinResto";
import { Logo } from "./Logo";
import { NumKeyboardBar } from "./NumKeyboardBar";
import { RestoOff } from "./RestoOff";
import { Reminders } from "./Reminders";
import { ServiceWorkerRegistration } from "./ServiceWorker";
import { Skeleton } from "./Skeleton";
import { SplashController } from "./SplashController";
import { SyncIndicator } from "./SyncIndicator";
import { TabBar } from "./TabBar";
import { Toast } from "./Toast";

// /super/entree : l'entrée du super admin, séparée de la connexion des restos (aucun lien vers elle dans l'app).
const SUPER_ENTRY = "/super/entree";
const PUBLIC_PATHS = ["/connexion", "/inscription", "/mot-de-passe-oublie", "/reinitialiser", "/r", SUPER_ENTRY];

/** Protège toutes les pages : sans connexion, redirection vers l'écran de connexion. */
export function AppShell({ children }: { children: ReactNode }) {
  const auth = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const prenom = useAppState()?.profile.prenom;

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

  return (
    <>
      <ServiceWorkerRegistration />
      <SplashController ready={auth.status !== "loading"} prenom={signedIn ? (prenom ?? null) : null} />
      {signedIn && <Reminders />}
      <Toast />
      {signedIn && <SyncIndicator />}
      <NumKeyboardBar />
      <div className="pt-safe kb-pad mx-auto min-h-dvh max-w-[430px] px-4 pb-32">
        {auth.status === "signedIn" && auth.offline && (
          <p role="status" className="mb-4 rounded-2xl bg-ink px-4 py-3 text-sm font-bold text-white">
            📡 Hors ligne : tu vois tes dernières données. Tu restes connecté ; tes modifications ne seront enregistrées qu&apos;avec du réseau.
          </p>
        )}
        {/* Chaque page arrive en fondu avec un très léger glissement (les formulaires un peu plus bas, comme une feuille). */}
        <div key={pathname} className={pathname === "/caisse" ? "page-fade" : pathname.startsWith("/tache/") ? "page-enter-up" : "page-enter"}>
          {content}
        </div>
      </div>
      {signedIn && !isPublic && auth.profile.restoId !== null && !auth.profile.restoOff && <TabBar />}
    </>
  );
}
