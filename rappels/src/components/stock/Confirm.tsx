"use client";

import { useRef } from "react";
import { Sheet, SheetFooter } from "@/components/Sheet";
import { ghostBtn, primaryBtn } from "./ui";

/** Question à deux boutons, dans une feuille. `onYes` / `onNo` sont appelées après la fermeture douce. */
export function Confirm({ title, text, yes, no = "Annuler", onYes, onClose, extra }: { title: string; text: string; yes: string; no?: string; onYes: () => void; onClose: () => void; extra?: { label: string; onClick: () => void } }) {
  const closeRef = useRef<(() => void) | null>(null);
  return (
    <Sheet label={title} onClose={onClose} closeRef={closeRef}>
      <h2 className="h-street text-2xl">{title}</h2>
      <p className="mt-2 text-[15px] text-mute">{text}</p>
      <SheetFooter>
        <button type="button" className={primaryBtn} onClick={() => { closeRef.current?.(); onYes(); }}>{yes}</button>
        {extra && <button type="button" className={`${ghostBtn} w-full`} onClick={() => { closeRef.current?.(); extra.onClick(); }}>{extra.label}</button>}
        <button type="button" className={`${ghostBtn} w-full`} onClick={() => closeRef.current?.()}>{no}</button>
      </SheetFooter>
    </Sheet>
  );
}
