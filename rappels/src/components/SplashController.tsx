"use client";

import { useEffect, useRef, useState } from "react";
import { cssMs, SPLASH_LAUNCHED_KEY } from "@/lib/splash";

/**
 * Ferme l'écran de présentation : dès que l'app est prête (session vérifiée, données chargées) mais pas avant la fin du logo
 * (--splash-min), et jamais après --splash-max. Un toucher le passe tout de suite. Puis « Salut Prénom » s'affiche un instant.
 * La vérification de la session se fait pendant l'animation : l'écran ne retarde jamais l'app.
 */
export function SplashController({ ready, prenom }: { ready: boolean; prenom: string | null }) {
  const close = useRef<(() => void) | null>(null);
  const [greeting, setGreeting] = useState<string | null>(null);
  const prenomRef = useRef(prenom);
  useEffect(() => {
    prenomRef.current = prenom;
  }, [prenom]);

  // Mise en place (une seule fois) : durée maximale, toucher, fermeture.
  useEffect(() => {
    const el = document.getElementById("hb-splash");
    const html = document.documentElement;
    if (!el || html.dataset.splash === "off" || html.dataset.splash === "done") return;
    const max = cssMs("--splash-max", 2000);
    const exit = cssMs("--splash-exit", 280);
    const greet = cssMs("--greet", 1800);
    let closed = false;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const doClose = () => {
      if (closed) return;
      closed = true;
      try {
        sessionStorage.setItem(SPLASH_LAUNCHED_KEY, "1");
      } catch {
        /* ignoré */
      }
      el.classList.add("hb-leaving");
      timers.push(
        setTimeout(() => {
          el.classList.add("hb-gone");
          html.dataset.splash = "done";
          if (prenomRef.current) {
            setGreeting(prenomRef.current);
            timers.push(setTimeout(() => setGreeting(null), greet));
          }
        }, exit),
      );
    };
    close.current = doClose;
    el.addEventListener("pointerdown", doClose); // un toucher le passe immédiatement
    timers.push(setTimeout(doClose, Math.max(0, max - performance.now()))); // jamais plus de --splash-max depuis le lancement
    return () => {
      el.removeEventListener("pointerdown", doClose);
      timers.forEach(clearTimeout);
    };
  }, []);

  // Prêt : on ferme dès que le logo a fini son animation (--splash-min).
  useEffect(() => {
    if (!ready || !close.current) return;
    const t = setTimeout(() => close.current?.(), Math.max(0, cssMs("--splash-min", 1100) - performance.now()));
    return () => clearTimeout(t);
  }, [ready]);

  if (!greeting) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 z-40 flex justify-center px-4" style={{ top: "max(env(safe-area-inset-top), 0.75rem)" }} role="status" aria-live="polite">
      <p className="greet rounded-card border border-hairline-strong bg-surface-2 px-4 py-2 text-small font-medium text-fg shadow-float">Bonjour {greeting}</p>
    </div>
  );
}
