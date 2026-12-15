"use client";

import { memo, useRef } from "react";
import { Check, CircleHelp, Minus, Plus, Undo2 } from "lucide-react";
import { Badge, IconButton } from "@/components/ui";
import { Photo } from "@/components/courses/PhotoField";
import { fmtQte, pasDe, type Ligne } from "@/lib/courses";

const detail = (l: Ligne) => `${fmtQte(l.qte)} ${l.unite}${l.note ? ` · ${l.note}` : ""}`;

/** Préparer la liste : le nom (toucher = modifier) et la quantité réglable sur place. */
export const LignePreparer = memo(function LignePreparer({ l, onEdit, onQte }: { l: Ligne; onEdit: (l: Ligne) => void; onQte: (l: Ligne, sens: 1 | -1) => void }) {
  const pas = pasDe(l.unite);
  return (
    <li className="flex items-center gap-1 px-3 py-1">
      <button type="button" onClick={() => onEdit(l)} aria-label={`Modifier ${l.nom}`} className="press flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-control px-1 text-left">
        {l.photoPath && <Photo path={l.photoPath} alt="" className="size-12 shrink-0" />}
        <span className="min-w-0 flex-1">
          <span className="block break-words text-[1.125rem] font-medium leading-snug text-fg">{l.nom}</span>
          <span className="block break-words text-body text-muted tnum">{detail(l)}</span>
          {l.reporte && <span className="mt-0.5 inline-block"><Badge tone="warn">À racheter</Badge></span>}
        </span>
      </button>
      <IconButton icon={Minus} label={`Moins : ${l.nom}`} disabled={l.qte - pas <= 0} onClick={() => onQte(l, -1)} className="press !size-12 border border-hairline-strong bg-surface" />
      <IconButton icon={Plus} label={`Plus : ${l.nom}`} onClick={() => onQte(l, 1)} className="press !size-12 border border-hairline-strong bg-surface" />
    </li>
  );
});

/**
 * Glissement en plus des boutons (jamais seul) : droite = acheté, gauche = « Pas trouvé ». Il faut un vrai mouvement franc et horizontal,
 * le défilement vertical n'est jamais gêné ; la ligne suit le doigt pour qu'on voie ce qui va se passer.
 */
function useBalayage(onDroite: () => void, onGauche: () => void) {
  const ref = useRef<HTMLLIElement>(null);
  const d = useRef<{ x: number; y: number; on: boolean } | null>(null);
  const reset = () => { d.current = null; const el = ref.current; if (el) { el.style.transform = ""; el.style.opacity = ""; } };
  return {
    ref,
    onPointerDown: (e: React.PointerEvent) => { if (e.pointerType === "touch") d.current = { x: e.clientX, y: e.clientY, on: false }; },
    onPointerMove: (e: React.PointerEvent) => {
      const s = d.current; const el = ref.current; if (!s || !el) return;
      const dx = e.clientX - s.x; const dy = e.clientY - s.y;
      if (!s.on && Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 2) s.on = true;
      if (s.on) { el.style.transform = `translateX(${Math.max(-120, Math.min(120, dx * 0.6))}px)`; el.style.opacity = String(1 - Math.min(0.4, Math.abs(dx) / 400)); }
    },
    onPointerUp: (e: React.PointerEvent) => {
      const s = d.current; if (!s) return;
      const dx = e.clientX - s.x; const dy = e.clientY - s.y;
      const franc = s.on && Math.abs(dx) > 110 && Math.abs(dy) < 50;
      reset();
      if (franc) (dx > 0 ? onDroite : onGauche)();
    },
    onPointerCancel: reset,
  };
}

/** En courses : un gros rond pour « acheté » (1 toucher), « Pas trouvé » juste à côté. */
export const LigneCourses = memo(function LigneCourses({ l, onAchete, onPas }: { l: Ligne; onAchete: (l: Ligne) => void; onPas: (l: Ligne) => void }) {
  const sw = useBalayage(() => onAchete(l), () => onPas(l));
  return (
    <li {...sw} style={{ touchAction: "pan-y" }} className="row-in px-3 py-3">
      <div className="flex items-start gap-3">
        {l.photoPath && <Photo path={l.photoPath} alt="" className="size-14 shrink-0" />}
        <div className="min-w-0 flex-1">
          <p className="break-words text-[1.25rem] font-medium leading-snug text-fg">{l.nom}</p>
          {l.reporte && <span className="mt-0.5 inline-block"><Badge tone="warn">Pas pris la dernière fois</Badge></span>}
        </div>
      </div>
      <div className="mt-1 flex items-center gap-2">
        <p className="min-w-0 flex-1 break-words text-[1rem] text-muted tnum">{detail(l)}</p>
        <button type="button" onClick={() => onPas(l)} aria-label={`Pas trouvé : ${l.nom}`} className="press inline-flex min-h-12 shrink-0 items-center gap-1.5 rounded-control border border-hairline-strong bg-surface px-3 text-body text-fg hover:bg-surface-2">
          <CircleHelp aria-hidden size={18} />Pas trouvé
        </button>
        <button type="button" onClick={() => onAchete(l)} aria-label={`Acheté : ${l.nom}`} className="press inline-flex size-14 shrink-0 items-center justify-center rounded-control bg-accent text-on-accent hover:brightness-110">
          <Check aria-hidden size={28} strokeWidth={2.25} />
        </button>
      </div>
    </li>
  );
});

/** Déjà dans le panier : barré, toucher = le remettre dans la liste. */
export const LignePanier = memo(function LignePanier({ l, onRemettre }: { l: Ligne; onRemettre: (l: Ligne) => void }) {
  return (
    <li>
      <button type="button" onClick={() => onRemettre(l)} aria-label={`Remettre dans la liste : ${l.nom}`} className="press flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left hover:bg-surface-2">
        <Check aria-hidden size={20} className="shrink-0 text-ok" />
        <span className="min-w-0 flex-1">
          <span className="block break-words text-body text-muted line-through">{l.nom}</span>
          {l.remplacePar && <span className="block break-words text-small text-subtle">Pris à la place : {l.remplacePar}</span>}
        </span>
        <Undo2 aria-hidden size={20} className="shrink-0 text-subtle" />
      </button>
    </li>
  );
});

const REVOIR: Record<string, string> = { partiel: "En partie", introuvable: "Introuvable", rupture: "En rupture", trop_cher: "Autre prix" };
/** Signalé « pas trouvé » : on voit pourquoi, et on peut le remettre dans la liste. */
export const LigneRevoir = memo(function LigneRevoir({ l, onRemettre }: { l: Ligne; onRemettre: (l: Ligne) => void }) {
  return (
    <li className="flex items-center gap-2 px-4 py-2">
      <span className="min-w-0 flex-1">
        <span className="block break-words text-body font-medium text-fg">{l.nom}</span>
        <span className="mt-0.5 flex flex-wrap items-center gap-2 text-small text-muted tnum">
          <Badge tone={l.statut === "partiel" ? "warn" : "danger"}>{REVOIR[l.statut] ?? l.statut}</Badge>
          {l.statut === "partiel" ? `${fmtQte(l.qteAchetee ?? 0)} sur ${fmtQte(l.qte)} ${l.unite}` : `${fmtQte(l.qte)} ${l.unite}`}
          {l.statut === "trop_cher" && l.prixConstate != null ? ` · vu à ${fmtQte(l.prixConstate)} €` : ""}
        </span>
      </span>
      <button type="button" onClick={() => onRemettre(l)} aria-label={`Remettre dans la liste : ${l.nom}`} className="press inline-flex min-h-12 shrink-0 items-center gap-1.5 rounded-control border border-hairline-strong bg-surface px-3 text-body text-fg hover:bg-surface-2">
        <Undo2 aria-hidden size={18} />Remettre
      </button>
    </li>
  );
});
