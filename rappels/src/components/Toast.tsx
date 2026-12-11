"use client";

import { usePathname } from "next/navigation";
import { useRef } from "react";
import { hideToast, stripEmoji, useToast } from "@/lib/toast";
import { NotificationCard } from "./NotificationCard";

/**
 * Bandeau d'information (erreur d'enregistrement, simulation de notification…).
 * - posé EN BAS, au-dessus de la barre d'onglets : il ne cache ni le titre « Journée du … » ni la progression ;
 * - le fond est traversé par les touches (pointer-events: none) : seul le bandeau réagit ;
 * - disparaît tout seul (quelques secondes), se ferme d'un tap ou d'un glissement.
 */
export function Toast() {
  const toast = useToast();
  const start = useRef<{ x: number; y: number } | null>(null);
  const pathname = usePathname();
  const top = pathname === "/caisse"; // la calculette a sa barre de totaux en bas : la bannière se met en haut
  if (!toast) return null;
  return (
    <div
      className="pointer-events-none fixed inset-x-0 z-50 mx-auto max-w-[430px] px-3 md:!bottom-6 md:left-auto md:right-6 md:mx-0 md:w-[380px] md:px-0"
      style={top ? { top: "max(env(safe-area-inset-top), 0.75rem)" } : { bottom: "calc(4.75rem + env(safe-area-inset-bottom))" }}
      role="status"
      aria-live="polite"
    >
      <button
        key={toast.id}
        tabIndex={toast.leaving ? -1 : 0}
        type="button"
        onClick={hideToast}
        onTouchStart={(e) => {
          const t = e.touches[0];
          start.current = t ? { x: t.clientX, y: t.clientY } : null;
        }}
        onTouchEnd={(e) => {
          const t = e.changedTouches[0];
          if (start.current && t && (Math.abs(t.clientX - start.current.x) > 40 || Math.abs(t.clientY - start.current.y) > 30)) hideToast();
          start.current = null;
        }}
        aria-label="Fermer le message"
        className={`${toast.leaving ? "toast-out" : "toast-in"} pointer-events-auto block w-full text-left`}
      >
        <NotificationCard title={stripEmoji(toast.title)} body={stripEmoji(toast.body)} />
      </button>
    </div>
  );
}
