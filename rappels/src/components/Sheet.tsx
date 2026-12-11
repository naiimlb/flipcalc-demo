"use client";

import { useCallback, useEffect, useRef, useState, type MutableRefObject, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cssMs } from "@/lib/splash";

/**
 * Feuille qui glisse depuis le bas, sur un fond qui s'assombrit. Elle se ferme d'un glissement vers le bas, d'un toucher sur le fond,
 * de la touche Échap ou par ses propres boutons (via closeRef).
 * Durées et distances : globals.css (--dur-*, --sheet-move). Seuls transform et opacity bougent ; on peut toucher à tout moment.
 */
export function Sheet({
  label,
  onClose,
  children,
  closeRef,
}: {
  label: string;
  /** Appelée une fois la feuille refermée (après l'animation) : le parent la retire. */
  onClose: () => void;
  children: ReactNode;
  /** Permet au contenu / au parent de fermer la feuille en douceur (bouton « Annuler », après une action réussie) : closeRef.current?.(). */
  closeRef?: MutableRefObject<(() => void) | null>;
}) {
  const [closing, setClosing] = useState(false);
  const closed = useRef(false);
  const panel = useRef<HTMLDivElement>(null);
  const backdrop = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; dy: number; on: boolean; t: number } | null>(null);

  const close = useCallback(() => {
    if (closed.current) return;
    closed.current = true;
    setClosing(true);
    setTimeout(onClose, cssMs("--dur-base", 220));
  }, [onClose]);

  useEffect(() => {
    if (closeRef) closeRef.current = close;
    return () => {
      if (closeRef) closeRef.current = null;
    };
  }, [close, closeRef]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    panel.current?.focus({ preventScroll: true });
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);

  // Glissement vers le bas pour fermer : le panneau suit le doigt (transform), puis part ou revient.
  const onTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    if (t) drag.current = { y: t.clientY, dy: 0, on: false, t: performance.now() };
  };
  const onTouchMove = (e: React.TouchEvent) => {
    const d = drag.current;
    const t = e.touches[0];
    const el = panel.current;
    if (!d || !t || !el) return;
    const dy = t.clientY - d.y;
    if (!d.on) {
      if (dy < 6 || el.scrollTop > 0) return; // pas un glissement vers le bas, ou la liste défile encore
      d.on = true;
      el.style.animation = "none";
    }
    d.dy = Math.max(0, dy);
    el.style.transition = "none";
    el.style.transform = `translateY(${d.dy}px)`;
    if (backdrop.current) backdrop.current.style.opacity = String(Math.max(0, 1 - d.dy / 400));
  };
  const onTouchEnd = () => {
    const d = drag.current;
    const el = panel.current;
    drag.current = null;
    if (!d || !d.on || !el) return;
    const speed = d.dy / Math.max(1, performance.now() - d.t); // px/ms
    const dur = cssMs("--dur-base", 220);
    if (d.dy > 90 || speed > 0.6) {
      closed.current = true;
      el.style.transition = `transform ${dur}ms var(--ease-in)`;
      el.style.transform = "translateY(100%)";
      if (backdrop.current) {
        backdrop.current.style.transition = `opacity ${dur}ms linear`;
        backdrop.current.style.opacity = "0";
      }
      setTimeout(onClose, dur);
    } else {
      el.style.transition = `transform ${dur}ms var(--ease-out)`;
      el.style.transform = "none";
      if (backdrop.current) {
        backdrop.current.style.transition = `opacity ${dur}ms linear`;
        backdrop.current.style.opacity = "1";
      }
    }
  };

  // La feuille est posée directement dans <body> : elle couvre TOUT l'écran (barre du bas comprise) et ne dépend plus des
  // animations de la page. Sans cela, la barre du bas passait par-dessus ses boutons « Enregistrer ».
  if (typeof document === "undefined") return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end md:items-center md:justify-center" role="dialog" aria-modal="true" aria-label={label}>
      <div ref={backdrop} data-closing={closing || undefined} className="sheet-backdrop absolute inset-0 bg-[var(--overlay)]" onClick={close} />
      <div
        ref={panel}
        tabIndex={-1}
        data-closing={closing || undefined}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        className="sheet-panel relative mx-auto max-h-[90dvh] w-full max-w-[430px] overflow-y-auto overscroll-contain rounded-t-dialog border border-b-0 border-hairline bg-surface p-5 pb-8 text-fg outline-none md:max-w-[480px] md:rounded-dialog md:border-b md:pb-5 md:shadow-float"
      >
        <div aria-hidden className="mx-auto mb-3 h-1 w-10 rounded-full bg-hairline-strong md:hidden" />
        {children}
      </div>
    </div>,
    document.body,
  );
}

/**
 * Pied de feuille : les boutons (« Annuler », « Enregistrer »…) restent collés en bas de l'écran pendant qu'on fait défiler le
 * formulaire. On peut donc toujours les atteindre, même avec plusieurs plages horaires ou le clavier ouvert.
 */
export function SheetFooter({ children }: { children: ReactNode }) {
  return (
    <div className="sheet-footer sticky bottom-0 z-10 -mx-5 -mb-8 mt-4 space-y-3 border-t border-hairline bg-surface px-5 pb-[max(2rem,env(safe-area-inset-bottom))] pt-3 md:-mb-5 md:pb-4">
      {children}
    </div>
  );
}
