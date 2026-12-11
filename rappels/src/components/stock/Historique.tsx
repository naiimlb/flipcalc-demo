"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronRight, ClipboardList, Copy, Mail, MessageCircle, MessageSquare } from "lucide-react";
import { Sheet, SheetFooter } from "@/components/Sheet";
import { Skeleton } from "@/components/Skeleton";
import { Badge, Button, Chip, EmptyState, Icon } from "@/components/ui";
import { useBrand } from "@/lib/brand-store";
import { copyText, isIOS, openLink } from "@/lib/open-link";
import { buildMessage, canalError, fmtDate, fmtNum, mailtoLink, smsLink, whatsappLink, type Canal, type Fournisseur } from "@/lib/stock";
import { changerStatut, listCommandes, listFournisseurs, listLignes, type Commande, type CommandeLigne } from "@/lib/stock-data";
import { showToast } from "@/lib/toast";
import { Confirm } from "./Confirm";
import { ErrorLine } from "./bits";

const STATUT = { brouillon: "Brouillon", envoyee: "Envoyée", recue: "Reçue" } as const;
const TONE = { brouillon: "neutral", envoyee: "accent", recue: "ok" } as const;
const CANAUX = [
  { id: "whatsapp", label: "WhatsApp", icon: MessageCircle },
  { id: "sms", label: "SMS", icon: MessageSquare },
  { id: "email", label: "Email", icon: Mail },
  { id: "copie", label: "Copier", icon: Copy },
] as const;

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
      showToast(ajouter ? "Stock mis à jour" : "Statut changé", "");
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Réessaie.");
    }
  }
  const message = () => c.message || buildMessage({ fournisseur: c.fournisseurNom, resto: brand.nom, date: c.date, livraison: c.livraison, lignes: (lignes ?? []).map((l) => ({ qty: l.qty, nom: l.nom, condLibelle: l.condLibelle, unite: l.unite })) });
  function renvoyer(canal: Canal) {
    const err = canalError(canal, fournisseur);
    if (err) return showToast(err, "");
    const m = message();
    if (canal === "copie") void copyText(m).then((ok) => showToast(ok ? "Message copié" : "Copie impossible", ""));
    else openLink(canal === "whatsapp" ? whatsappLink(fournisseur?.telephone, m) : canal === "sms" ? smsLink(fournisseur?.telephone, m, isIOS()) : mailtoLink(fournisseur?.email, `Commande ${brand.nom}`.trim(), m));
  }

  return (
    <>
      <Sheet label={`Commande ${c.fournisseurNom}`} onClose={onClose}>
        <h2 className="text-title font-semibold text-fg">{c.fournisseurNom}</h2>
        <p className="text-small text-muted">{fmtDate(c.date)}{c.livraison ? ` · livraison ${fmtDate(c.livraison)}` : ""}</p>
        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Statut">
          {(["brouillon", "envoyee", "recue"] as const).map((s) => (
            <Chip key={s} on={c.statut === s} onClick={() => (s === "recue" && c.statut !== "recue" ? setAsk(true) : s !== c.statut && void statut(s))}>{STATUT[s]}</Chip>
          ))}
        </div>
        {!lignes ? <div className="mt-4"><Skeleton /></div> : (
          <ul className="mt-4 divide-y divide-hairline overflow-hidden rounded-card border border-hairline">
            {lignes.map((l) => (
              <li key={l.id} className="flex min-h-14 items-center gap-3 px-3 py-2">
                <div className="min-w-0 flex-1"><p className="break-words text-body font-medium text-fg">{l.nom}</p><p className="break-words text-small text-muted">{l.condLibelle || l.unite || ""}</p></div>
                <Badge tone="accent"><span className="tnum">{fmtNum(l.qty)}</span></Badge>
              </li>
            ))}
          </ul>
        )}
        <ErrorLine text={error} />
        <h3 className="mb-2 mt-5 text-body font-medium text-fg">Renvoyer ce message</h3>
        <div className="grid grid-cols-2 gap-2">
          {CANAUX.map((k) => <Button key={k.id} variant="secondary" icon={k.icon} disabled={!lignes && !c.message} onClick={() => renvoyer(k.id)}>{k.label}</Button>)}
        </div>
        <SheetFooter><Button variant="ghost" full onClick={onClose}>Fermer</Button></SheetFooter>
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
  if (!commandes.length) return <EmptyState icon={ClipboardList} title="Aucune commande" text="Les commandes envoyées apparaissent ici, avec leur statut." />;
  const current = commandes.find((c) => c.id === open) ?? null;
  return (
    <>
      <ul className="divide-y divide-hairline overflow-hidden rounded-card border border-hairline bg-surface">
        {commandes.map((c) => (
          <li key={c.id}>
            <button type="button" onClick={() => setOpen(c.id)} className="flex min-h-16 w-full items-center gap-3 px-4 py-2 text-left transition-colors hover:bg-surface-2">
              <span className="min-w-0 flex-1"><span className="block break-words text-body font-medium text-fg">{c.fournisseurNom}</span><span className="block text-small text-muted">{fmtDate(c.date)} · {c.nbLignes} ligne{c.nbLignes > 1 ? "s" : ""}</span></span>
              <Badge tone={TONE[c.statut]}>{STATUT[c.statut]}</Badge>
              <Icon icon={ChevronRight} className="text-subtle" />
            </button>
          </li>
        ))}
      </ul>
      {current && <Detail key={current.id + current.statut} c={current} fournisseur={fournisseurs.find((f) => f.id === current.fournisseurId) ?? null} onChanged={() => { load(); }} onClose={() => setOpen(null)} />}
    </>
  );
}
