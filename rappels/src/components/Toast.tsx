"use client";

import { useRef } from "react";
import { hideToast, useToast } from "@/lib/toast";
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
  if (!toast) return null;
  return (
    <div
      className="pointer-events-none fixed inset-x-0 z-50 mx-auto max-w-[430px] px-3"
      style={{ bottom: "calc(4.75rem + env(safe-area-inset-bottom))" }}
      role="status"
      aria-live="polite"
    >
      <button
        key={toast.id}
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
        className="pop-in pointer-events-auto block w-full text-left"
      >
        <NotificationCard title={toast.title} body={toast.body} />
      </button>
    </div>
  );
}
