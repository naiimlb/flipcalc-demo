"use client";

import { useState, type ReactNode } from "react";
import { Minus, Plus } from "lucide-react";
import { Alert, Icon, inputClass } from "@/components/ui";
import { clampQty, fmtNum, parseQty } from "@/lib/stock";

/** Libellé d'un champ de formulaire (l'id du champ est posé par l'écran, les e2e s'y appuient). */
export function Lab({ htmlFor, children }: { htmlFor?: string; children: ReactNode }) {
  return <label htmlFor={htmlFor} className="mb-1.5 mt-3 block text-small font-medium text-muted">{children}</label>;
}

/** Message d'erreur en ligne (vide : rien). */
export const ErrorLine = ({ text }: { text: string }) => (text ? <div className="mt-3"><Alert tone="danger">{text}</Alert></div> : null);

const STEP_BTN = "inline-flex size-[var(--control-h)] shrink-0 items-center justify-center rounded-control border border-hairline-strong bg-surface text-fg transition-colors hover:bg-surface-2 active:bg-surface-2";

/**
 * Quantité : − / saisie / +. `step` = ce qu'ajoute un toucher. La saisie accepte la virgule ; vide = 0.
 * `onChange` reçoit le nombre tout de suite (la sauvegarde est gérée par l'écran).
 */
export function Stepper({ value, step = 1, onChange, labels }: { value: number; step?: number; onChange: (n: number) => void; labels: { minus: string; plus: string; input: string } }) {
  const [text, setText] = useState<string | null>(null);
  const set = (n: number) => { setText(null); onChange(clampQty(n)); };
  return (
    <div className="flex items-center gap-1.5">
      <button type="button" aria-label={labels.minus} onClick={() => set(value - step)} className={STEP_BTN}><Icon icon={Minus} /></button>
      <input
        aria-label={labels.input}
        inputMode="decimal"
        value={text ?? fmtNum(value)}
        onFocus={(e) => e.target.select()}
        onBlur={() => setText(null)}
        onChange={(e) => {
          setText(e.target.value);
          const n = parseQty(e.target.value);
          if (n !== null) onChange(n);
          else if (e.target.value.trim() === "") onChange(0);
        }}
        className={`${inputClass} !w-16 !px-1 text-center font-medium tnum`}
      />
      <button type="button" aria-label={labels.plus} onClick={() => set(value + step)} className={STEP_BTN}><Icon icon={Plus} /></button>
    </div>
  );
}
