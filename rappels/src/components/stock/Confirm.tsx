"use client";

import { useRef } from "react";
import { Sheet, SheetFooter } from "@/components/Sheet";
import { Button } from "@/components/ui";

/** Question à deux boutons, dans une feuille. `onYes` / `onNo` sont appelées après la fermeture douce. */
export function Confirm({ title, text, yes, no = "Annuler", onYes, onClose, extra, danger }: { title: string; text: string; yes: string; no?: string; onYes: () => void; onClose: () => void; extra?: { label: string; onClick: () => void }; danger?: boolean }) {
  const closeRef = useRef<(() => void) | null>(null);
  return (
    <Sheet label={title} onClose={onClose} closeRef={closeRef}>
      <h2 className="text-title font-semibold text-fg">{title}</h2>
      <p className="mt-2 text-body text-muted">{text}</p>
      <SheetFooter>
        <Button variant={danger ? "danger" : "primary"} full onClick={() => { closeRef.current?.(); onYes(); }}>{yes}</Button>
        {extra && <Button variant="secondary" full onClick={() => { closeRef.current?.(); extra.onClick(); }}>{extra.label}</Button>}
        <Button variant="ghost" full onClick={() => closeRef.current?.()}>{no}</Button>
      </SheetFooter>
    </Sheet>
  );
}
