"use client";

import { RefreshCw } from "lucide-react";
import { usePendingCount } from "@/lib/store";

/**
 * Petite pastille « en attente de synchronisation » quand des actions attendent le retour du réseau. Ne bloque aucune touche.
 * Téléphone : centrée au-dessus de la barre du bas (elle ne cache ni le titre ni les icônes de l'en-tête) ; à partir de md : en haut à droite sous la barre du haut.
 */
export function SyncIndicator() {
  const n = usePendingCount();
  if (n === 0) return null;
  return (
    <div
      className="pointer-events-none fixed inset-x-0 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-40 flex justify-center md:inset-x-auto md:bottom-auto md:right-6 md:top-[3.75rem] md:justify-end"
      role="status"
      aria-live="polite"
    >
      <span className="inline-flex items-center gap-1.5 rounded-control border border-hairline-strong bg-surface px-3 py-1.5 text-caption font-medium text-muted shadow-float">
        <RefreshCw aria-hidden size={14} strokeWidth={1.5} />
        En attente de synchronisation{n > 1 ? ` (${n})` : ""}
      </span>
    </div>
  );
}
