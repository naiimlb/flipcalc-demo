"use client";

import { useCallback, useEffect, useState } from "react";
import { Sheet, SheetFooter } from "@/components/Sheet";
import { Skeleton } from "@/components/Skeleton";
import { useBrand } from "@/lib/brand-store";
import { copyText, isIOS, openLink } from "@/lib/open-link";
import { buildMessage, canalError, fmtDate, fmtNum, mailtoLink, smsLink, whatsappLink, type Canal, type Fournisseur } from "@/lib/stock";
import { changerStatut, listCommandes, listFournisseurs, listLignes, type Commande, type CommandeLigne } from "@/lib/stock-data";
import { showToast } from "@/lib/toast";
import { Confirm } from "./Confirm";
import { card, chip, Empty, ErrorLine, ghostBtn, smallBtn } from "./ui";

const STATUT = { brouillon: "Brouillon", envoyee: "Envoyée", recue: "Reçue" } as const;
const BADGE = { brouillon: "bg-canvas text-mute", envoyee: "bg-pink-soft text-pink-deep", recue: "bg-ink text-white" } as const;

function Detail({ c, fournisseur, onChanged, onClose }: { c: Commande; fournisseur: Fournisseur | null; onChanged: () => void; onClose: () => void }) {
  const brand = useBrand();
  const [lignes, setLignes] = useState<CommandeLigne[] | null>(null);
  const [error, setError] = useState("");
  const [ask, setAsk] = useState(false);
  useEffect(() => {
    let alive = true;
    void listLignes(c.id).then((l) => alive && setLignes(l), (e: unknown) => alive && setError(e instanceof Error ? e.message : "Impossible de charger la commande."));
    return () => { alive = false; };
  }, [c.id]);

  async function statut(s: Commande["statut"], ajouter = false) {
    try {
      await changerStatut(c.id, s, ajouter);
      showToast(ajouter ? "✅ Stock mis à jour" : "✅ Statut changé", "");
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Réessaie.");
    }
  }
  const message = () => c.message || buildMessage({ fournisseur: c.fournisseurNom, resto: brand.nom, date: c.date, livraison: c.livraison, lignes: (lignes ?? []).map((l) => ({ qty: l.qty, nom: l.nom, condLibelle: l.condLibelle, unite: l.unite })) });
  function renvoyer(canal: Canal) {
    const err = canalError(canal, fournisseur);
    if (err) return showToast("⚠️ " + err, "");
    const m = message();
    if (canal === "copie") void copyText(m).then((ok) => showToast(ok ? "✅ Message copié" : "⚠️ Copie impossible", ""));
    else openLink(canal === "whatsapp" ? whatsappLink(fournisseur?.telephone, m) : canal === "sms" ? smsLink(fournisseur?.telephone, m, isIOS()) : mailtoLink(fournisseur?.email, `Commande ${brand.nom}`.trim(), m));
  }

  return (
    <>
      <Sheet label={`Commande ${c.fournisseurNom}`} onClose={onClose}>
        <h2 className="h-street text-2xl">{c.fournisseurNom}</h2>
        <p className="text-sm text-mute">{fmtDate(c.date)}{c.livraison ? ` · livraison ${fmtDate(c.livraison)}` : ""}</p>
        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Statut">
          {(["brouillon", "envoyee", "recue"] as const).map((s) => (
            <button key={s} type="button" aria-pressed={c.statut === s} onClick={() => (s === "recue" && c.statut !== "recue" ? setAsk(true) : s !== c.statut && void statut(s))} className={chip(c.statut === s)}>{STATUT[s]}</button>
          ))}
        </div>
        {!lignes ? <div className="mt-4"><Skeleton /></div> : (
          <ul className="mt-4 overflow-hidden rounded-3xl border-2 border-line">
            {lignes.map((l) => (
              <li key={l.id} className="flex min-h-14 items-center gap-3 border-b border-line px-3 py-2 last:border-0">
                <div className="min-w-0 flex-1"><p className="truncate font-extrabold">{l.nom}</p><p className="truncate text-xs text-mute">{l.condLibelle || l.unite || ""}</p></div>
                <span className="rounded-full bg-pink-soft px-3 py-1 text-sm font-extrabold text-pink-deep">{fmtNum(l.qty)}</span>
              </li>
            ))}
          </ul>
        )}
        <ErrorLine text={error} />
        <h3 className="mb-2 mt-5 text-sm font-extrabold uppercase tracking-wide">Renvoyer ce message</h3>
        <div className="grid grid-cols-2 gap-2">
          {(["whatsapp", "sms", "email", "copie"] as const).map((k) => <button key={k} type="button" disabled={!lignes && !c.message} onClick={() => renvoyer(k)} className={smallBtn}>{{ whatsapp: "WhatsApp", sms: "SMS", email: "Email", copie: "Copier" }[k]}</button>)}
        </div>
        <SheetFooter><button type="button" className={`${ghostBtn} w-full`} onClick={onClose}>Fermer</button></SheetFooter>
      </Sheet>
      {ask && <Confirm title="Commande reçue" text="Ajouter les quantités commandées au stock actuel de chaque produit ?" yes="Oui, ajouter au stock" onYes={() => void statut("recue", true)} onClose={() => setAsk(false)} extra={{ label: "Juste changer le statut", onClick: () => void statut("recue", false) }} />}
    </>
  );
}

/** Historique des commandes : statut, détail, renvoi du message. */
export function Historique() {
  const [commandes, setCommandes] = useState<Commande[] | null>(null);
  const [fournisseurs, setFournisseurs] = useState<Fournisseur[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(() => {
    void Promise.all([listCommandes(), listFournisseurs()]).then(([c, f]) => { setCommandes(c); setFournisseurs(f); setError(""); }, (e: unknown) => setError(e instanceof Error ? e.message : "Impossible de charger l'historique."));
  }, []);
  useEffect(() => { load(); }, [load]);

  if (!commandes) return error ? <ErrorLine text={error} /> : <Skeleton />;
  if (!commandes.length) return <Empty title="Aucune commande" text="Les commandes envoyées apparaissent ici, avec leur statut." />;
  const current = commandes.find((c) => c.id === open) ?? null;
  return (
    <>
      <ul className="space-y-3">
        {commandes.map((c) => (
          <li key={c.id}>
            <button type="button" onClick={() => setOpen(c.id)} className={`${card} flex min-h-16 w-full items-center gap-3 text-left`}>
              <span className="min-w-0 flex-1"><span className="block truncate text-[17px] font-extrabold">{c.fournisseurNom}</span><span className="block text-xs text-mute">{fmtDate(c.date)} · {c.nbLignes} ligne{c.nbLignes > 1 ? "s" : ""}</span></span>
              <span className={`rounded-full px-3 py-1 text-xs font-extrabold ${BADGE[c.statut]}`}>{STATUT[c.statut]}</span>
              <span aria-hidden className="text-2xl font-extrabold text-pink">›</span>
            </button>
          </li>
        ))}
      </ul>
      {current && <Detail key={current.id + current.statut} c={current} fournisseur={fournisseurs.find((f) => f.id === current.fournisseurId) ?? null} onChanged={() => { load(); }} onClose={() => setOpen(null)} />}
    </>
  );
}
