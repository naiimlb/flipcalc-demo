"use client";

import { useMemo, useRef, useState } from "react";
import { Check, ChevronDown, CloudOff, Send } from "lucide-react";
import Link from "next/link";
import { Sheet, SheetFooter } from "@/components/Sheet";
import { ErrorLine } from "@/components/stock/bits";
import { Button, Input } from "@/components/ui";
import { buildRapport, fmtQte, parseNombre, resumeLocal, type Ligne, type Magasin } from "@/lib/courses";
import { newId } from "@/lib/courses-offline";
import { enqueue, terminer } from "@/lib/courses-store";
import { copyText, openLink } from "@/lib/open-link";
import { useAppState } from "@/lib/store";
import { whatsappLink } from "@/lib/stock";
import { vibrer } from "@/lib/haptics";

// La même clé pour tous les essais d'envoi d'un magasin : un deuxième toucher ne crée jamais deux résumés.
const cles = new Map<string, string>();
const cleDe = (magasinId: string) => {
  let c = cles.get(magasinId);
  if (!c) { c = newId(); cles.set(magasinId, c); }
  return c;
};

const quand = () => new Date().toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" }).replace(",", " à");

/**
 * Fin des courses : le résumé se calcule sur le téléphone (donc visible sans réseau), un seul bouton l'envoie.
 * Le texte part dans le partage du téléphone (WhatsApp, SMS) dans le même toucher ; le serveur fige le résumé et prévient dans l'app.
 */
export function Resume({ magasin, lignes, responsable, onClose, onFini }: { magasin: Magasin; lignes: Ligne[]; responsable: boolean; onClose: () => void; onFini: () => void }) {
  const closeRef = useRef<(() => void) | null>(null);
  const app = useAppState();
  const prenom = app?.profile.prenom ?? null;
  const { achetes, manquants } = useMemo(() => resumeLocal(lignes), [lignes]);
  const [etat, setEtat] = useState<"debut" | "envoi" | { id: string } | "file">("debut");
  const [error, setError] = useState("");
  const [prix, setPrix] = useState<Record<string, string>>({});
  const [prixOuvert, setPrixOuvert] = useState(false);
  const aAcheter = manquants.filter((m) => m.motif === "non_fait");
  const pasTrouves = manquants.filter((m) => m.motif !== "non_fait");
  const texte = () => buildRapport({ magasinNom: magasin.nom, parPrenom: prenom, achetes, manquants }, quand());

  const envoyer = () => {
    setError("");
    vibrer(15);
    const t = texte(); // construit avant tout appel réseau : le partage reste dans le même toucher
    setEtat("envoi");
    try {
      if (typeof navigator !== "undefined" && navigator.share) void navigator.share({ title: `Courses ${magasin.nom}`, text: t }).catch(() => { /* partage annulé */ });
      else openLink(whatsappLink(null, t));
    } catch { /* le résumé part quand même dans l'app */ }
    terminer(magasin.id, cleDe(magasin.id)).then(
      (r) => setEtat("id" in r ? { id: r.id } : "file"),
      (e: unknown) => { setEtat("debut"); setError(e instanceof Error ? e.message : "Pas envoyé. Réessaie."); },
    );
  };
  const copier = async () => { if (await copyText(texte())) setError(""); };
  const noterPrix = (l: Ligne, v: string) => {
    setPrix((p) => ({ ...p, [l.id]: v }));
    const n = v.trim() ? parseNombre(v) : null;
    if (v.trim() && n === null) return;
    enqueue({ id: newId(), at: new Date().toISOString(), t: "prix", ligne: l.id, prix: n });
  };
  const fini = etat !== "debut" && etat !== "envoi";
  const achetesLignes = lignes.filter((l) => l.statut === "achete");

  return (
    <Sheet label="Résumé des courses" onClose={fini ? onFini : onClose} closeRef={closeRef}>
      {fini ? (
        <div className="py-4 text-center" role="status">
          <span className="mx-auto flex size-14 items-center justify-center rounded-full bg-ok-soft text-ok">{etat === "file" ? <CloudOff aria-hidden size={28} /> : <Check aria-hidden size={28} />}</span>
          <h2 className="mt-3 text-title font-semibold text-fg">{etat === "file" ? "Enregistré" : "Envoyé"}</h2>
          <p className="mt-1 text-body text-muted">{etat === "file" ? "Pas de réseau : le résumé part tout seul dès que le réseau revient." : responsable ? "Résumé des courses enregistré." : "Ton responsable est prévenu."}</p>
          {typeof etat === "object" && responsable && <Link href={`/courses/comptes-rendus/${etat.id}`} className="mt-3 inline-flex min-h-12 items-center text-body font-medium text-accent-ink underline">Voir le résumé</Link>}
          <Button variant="primary" full className="press !min-h-14 mt-4" onClick={() => closeRef.current?.()}>Fermer</Button>
        </div>
      ) : (
        <>
          <h2 className="text-title font-semibold text-fg">Courses {magasin.nom}</h2>
          <div className="mt-3 grid grid-cols-3 gap-2 text-center">
            <Stat n={achetes.length} label="Acheté" />
            <Stat n={pasTrouves.length} label="Pas trouvé" tone={pasTrouves.length ? "danger" : undefined} />
            <Stat n={aAcheter.length} label="Pas fait" tone={aAcheter.length ? "warn" : undefined} />
          </div>
          {pasTrouves.length > 0 && <p className="mt-3 break-words text-body text-fg"><span className="font-medium">Pas trouvé :</span> {pasTrouves.map((m) => m.nom).join(", ")}</p>}
          {aAcheter.length > 0 && <p className="mt-2 break-words text-body text-muted">Pas fait : {aAcheter.map((m) => m.nom).join(", ")}. {aAcheter.length > 1 ? "Ils seront proposés" : "Il sera proposé"} la prochaine fois.</p>}
          {achetesLignes.length > 0 && (
            <div className="mt-3 rounded-card border border-hairline">
              <button type="button" aria-expanded={prixOuvert} onClick={() => setPrixOuvert((o) => !o)} className="press flex min-h-12 w-full items-center justify-between gap-2 px-3 text-left text-body text-fg">
                <span>Ajouter les prix payés <span className="text-subtle">(facultatif)</span></span>
                <ChevronDown aria-hidden size={18} className={`shrink-0 text-subtle transition-transform ${prixOuvert ? "rotate-180" : ""}`} />
              </button>
              {prixOuvert && (
                <ul className="space-y-2 border-t border-hairline p-3">
                  {achetesLignes.map((l) => (
                    <li key={l.id} className="flex items-center gap-2">
                      <label htmlFor={`px-${l.id}`} className="min-w-0 flex-1 break-words text-body text-fg">{l.nom} <span className="text-muted tnum">{fmtQte(l.qte)} {l.unite}</span></label>
                      <Input id={`px-${l.id}`} inputMode="decimal" placeholder="€" value={prix[l.id] ?? ""} onChange={(e) => noterPrix(l, e.target.value)} className="!min-h-12 !w-24 text-right" />
                    </li>
                  ))}
                  <li className="text-caption text-subtle">Seul le responsable voit les prix.</li>
                </ul>
              )}
            </div>
          )}
          <ErrorLine text={error} />
          <SheetFooter>
            <Button variant="primary" full icon={Send} disabled={etat === "envoi" || lignes.length === 0} className="press !min-h-14 !text-[1.125rem]" onClick={envoyer}>
              {etat === "envoi" ? "Envoi…" : responsable ? "Terminer et partager" : "Envoyer au responsable"}
            </Button>
            <Button variant="ghost" full className="!min-h-12" onClick={() => closeRef.current?.()}>Retour aux courses</Button>
            <button type="button" onClick={() => void copier()} className="press mx-auto min-h-12 px-3 text-small text-subtle underline">Copier le résumé</button>
          </SheetFooter>
        </>
      )}
    </Sheet>
  );
}

function Stat({ n, label, tone }: { n: number; label: string; tone?: "danger" | "warn" }) {
  return (
    <div className="rounded-card border border-hairline bg-surface-2 px-2 py-3">
      <p className={`tnum text-stat font-semibold ${tone === "danger" ? "text-danger" : tone === "warn" ? "text-warn" : "text-fg"}`}>{n}</p>
      <p className="text-small text-muted">{label}</p>
    </div>
  );
}
