"use client";

import { Undo2 } from "lucide-react";
import { Button } from "@/components/ui";
import { runUndo, useUndo } from "@/lib/undo";

/** Bandeau « Annuler » (quelques secondes) : remplace les fenêtres de confirmation. Posé juste au-dessus de la barre d'action du bas. */
export function UndoBar() {
  const u = useUndo();
  if (!u) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 z-40 mx-auto flex max-w-[560px] px-3 md:left-[var(--sidebar-w)]" style={{ bottom: "calc(5.5rem + env(safe-area-inset-bottom))" }} role="status" aria-live="polite">
      <div key={u.id} className={`${u.leaving ? "undo-out" : "undo-in"} pointer-events-auto flex w-full items-center gap-2 rounded-card border border-hairline-strong bg-surface-2 py-1 pl-4 pr-1 shadow-float`}>
        <p className="min-w-0 flex-1 break-words text-body text-fg">{u.texte}</p>
        <Button variant="ghost" icon={Undo2} className="press !min-h-12 shrink-0 font-semibold text-accent-ink" onClick={runUndo}>Annuler</Button>
      </div>
    </div>
  );
}
