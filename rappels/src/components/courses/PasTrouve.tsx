"use client";

import { useRef, useState } from "react";
import { Sheet, SheetFooter } from "@/components/Sheet";
import { Lab, Stepper } from "@/components/stock/bits";
import { Button, Input } from "@/components/ui";
import { fmtQte, type Ligne } from "@/lib/courses";
import { newId, type CAction } from "@/lib/courses-offline";

export type Resultat = { action: CAction; texte: string };
const at = () => new Date().toISOString();

/**
 * « Pas trouvé » : trois choix en gros boutons, un seul toucher et c'est enregistré (le bandeau « Annuler » rattrape une erreur).
 * « Autre cas » garde l'achat en partie et le produit remplacé, pour ceux qui en ont besoin.
 */
export function PasTrouve({ ligne, onChoix, onClose }: { ligne: Ligne; onChoix: (r: Resultat) => void; onClose: () => void }) {
  const closeRef = useRef<(() => void) | null>(null);
  const [mode, setMode] = useState<null | "autre" | "partiel" | "remplace">(null);
  const [qte, setQte] = useState(Math.max(0.5, Math.floor(ligne.qte / 2) || 1));
  const [par, setPar] = useState("");
  const BIG = "press !min-h-14 !text-[1.125rem]";
  const fait = (action: CAction, texte: string) => { onChoix({ action, texte }); closeRef.current?.(); };
  return (
    <Sheet label={`Pas trouvé : ${ligne.nom}`} onClose={onClose} closeRef={closeRef}>
      <h2 className="break-words text-title font-semibold text-fg">{ligne.nom}</h2>
      <p className="text-body text-muted tnum">{fmtQte(ligne.qte)} {ligne.unite}</p>
      <div className="mt-4 space-y-2">
        {mode === null && (
          <>
            <Button full className={BIG} onClick={() => fait({ id: newId(), at: at(), t: "introuvable", ligne: ligne.id }, "introuvable")}>Introuvable</Button>
            <Button full className={BIG} onClick={() => fait({ id: newId(), at: at(), t: "rupture", ligne: ligne.id }, "en rupture")}>En rupture</Button>
            <Button full className={BIG} onClick={() => fait({ id: newId(), at: at(), t: "trop_cher", ligne: ligne.id, prix: null }, "autre prix")}>Autre prix</Button>
            <div className="pt-1 text-center">
              <Button variant="ghost" className="press !min-h-12" onClick={() => setMode("autre")}>Autre cas…</Button>
            </div>
          </>
        )}
        {mode === "autre" && (
          <>
            <Button full className={BIG} onClick={() => setMode("partiel")}>J&apos;en ai pris seulement une partie</Button>
            <Button full className={BIG} onClick={() => setMode("remplace")}>J&apos;ai pris autre chose à la place</Button>
          </>
        )}
        {mode === "partiel" && (
          <div>
            <Lab>Quantité prise ({ligne.unite})</Lab>
            <Stepper value={qte} step={ligne.qte >= 10 ? 1 : 0.5} onChange={setQte} labels={{ minus: "Moins", plus: "Plus", input: "Quantité prise" }} />
            <Button variant="primary" full className={`${BIG} mt-4`} disabled={!(qte > 0)} onClick={() => fait({ id: newId(), at: at(), t: "partiel", ligne: ligne.id, qte }, `${fmtQte(qte)} sur ${fmtQte(ligne.qte)} ${ligne.unite}`)}>Valider</Button>
          </div>
        )}
        {mode === "remplace" && (
          <div>
            <Lab htmlFor="cm-par">Produit pris à la place</Lab>
            <Input id="cm-par" value={par} maxLength={80} placeholder="Ex. Tomates grappe" onChange={(e) => setPar(e.target.value)} className="!min-h-14" />
            <Button variant="primary" full className={`${BIG} mt-4`} disabled={!par.trim()} onClick={() => fait({ id: newId(), at: at(), t: "remplace", ligne: ligne.id, par: par.trim() }, `remplacé par ${par.trim()}`)}>Valider</Button>
          </div>
        )}
      </div>
      <SheetFooter>
        <Button variant="ghost" full className="!min-h-12" onClick={() => (mode ? setMode(mode === "autre" ? null : "autre") : closeRef.current?.())}>{mode ? "Retour" : "Fermer"}</Button>
      </SheetFooter>
    </Sheet>
  );
}
