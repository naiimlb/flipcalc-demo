"use client";

import { usePendingCount } from "@/lib/store";

/** Petite pastille « en attente de synchronisation » quand des actions attendent le retour du réseau. Ne bloque aucune touche. */
export function SyncIndicator() {
  const n = usePendingCount();
  if (n === 0) return null;
  return (
    <div className="pointer-events-none fixed right-3 z-40" style={{ top: "max(env(safe-area-inset-top), 0.5rem)" }} role="status" aria-live="polite">
      <span className="rounded-full bg-ink px-3 py-1 text-[11px] font-extrabold text-white shadow-card">⏳ En attente de synchronisation{n > 1 ? ` (${n})` : ""}</span>
    </div>
  );
}
