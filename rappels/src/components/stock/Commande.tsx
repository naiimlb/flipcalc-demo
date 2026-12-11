"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ClipboardList, Copy, Mail, MessageCircle, MessageSquare } from "lucide-react";
import { Skeleton } from "@/components/Skeleton";
import { Alert, Button, ButtonLink, Card, CardHeader, EmptyState, Input } from "@/components/ui";
import { useBrand } from "@/lib/brand-store";
import { copyText, isIOS, openLink } from "@/lib/open-link";
import { SANS_FOURNISSEUR, buildMessage, canalError, fmtNum, groupToOrder, mailtoLink, smsLink, suggestedQty, whatsappLink, type Canal, type Fournisseur, type Produit } from "@/lib/stock";
import { enregistrerCommande, listFournisseurs, listProduits } from "@/lib/stock-data";
import { showToast } from "@/lib/toast";
import { ErrorLine, Lab, Stepper } from "./bits";

const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const addDays = (iso: string, n: number) => { const [y, m, d] = iso.split("-").map(Number); return isoDay(new Date(y!, m! - 1, d! + n)); };
type Envoi = { etat: "enregistrement" | "fait" | "a_reessayer"; canal: Canal; erreur?: string };
const CANAUX = [
  { id: "whatsapp", label: "WhatsApp", icon: MessageCircle },
  { id: "sms", label: "SMS", icon: MessageSquare },
  { id: "email", label: "Email", icon: Mail },
  { id: "copie", label: "Copier", icon: Copy },
] as const;

/** Commande proposée : lignes groupées par fournisseur, quantités modifiables, envoi WhatsApp / SMS / email / copie, enregistré dans l'historique. */
export function Commande() {
  const brand = useBrand();
  const [produits, setProduits] = useState<Produit[] | null>(null);
  const [fournisseurs, setFournisseurs] = useState<Fournisseur[]>([]);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [envois, setEnvois] = useState<Record<string, Envoi>>({});
  const [livraison, setLivraison] = useState(() => addDays(isoDay(new Date()), 1));
  const [error, setError] = useState("");

  const load = useCallback(() => {
    void Promise.all([listProduits(), listFournisseurs()]).then(([p, f]) => { setProduits(p); setFournisseurs(f); setError(""); }, (e: unknown) => setError(e instanceof Error ? e.message : "Impossible de charger la commande."));
  }, []);
  useEffect(() => { load(); }, [load]);

  const groups = useMemo(() => groupToOrder(produits ?? [], qty), [produits, qty]);
  if (!produits) return error ? <ErrorLine text={error} /> : <Skeleton />;
  const qtyOf = (p: Produit) => qty[p.id] ?? suggestedQty(p);
  const today = isoDay(new Date());

  function enregistrer(key: string, f: Fournisseur | null, lignes: Produit[], canal: Canal, message: string) {
    setEnvois((x) => ({ ...x, [key]: { etat: "enregistrement", canal } }));
    enregistrerCommande(f?.id ?? null, livraison, canal, message, lignes.map((p) => ({ produitId: p.id, qty: qtyOf(p) }))).then(
      () => { setEnvois((x) => ({ ...x, [key]: { etat: "fait", canal } })); showToast("Commande enregistrée", "Elle est dans l'historique."); },
      (e: unknown) => setEnvois((x) => ({ ...x, [key]: { etat: "a_reessayer", canal, erreur: e instanceof Error ? e.message : "Réessaie." } })),
    );
  }

  // Le lien s'ouvre TOUT DE SUITE (dans le geste du doigt, sinon le téléphone le bloque) ; la commande s'enregistre juste après.
  function envoyer(key: string, f: Fournisseur | null, lignes: Produit[], canal: Canal) {
    const err = canalError(canal, f);
    if (err) return showToast(err, "");
    const message = buildMessage({ fournisseur: f?.nom ?? "Fournisseur", resto: brand.nom, date: today, livraison, lignes: lignes.map((p) => ({ qty: qtyOf(p), nom: p.nom, condLibelle: p.condLibelle, unite: p.unite })) });
    if (canal === "copie") void copyText(message).then((ok) => { if (!ok) showToast("Copie impossible", ""); });
    else openLink(canal === "whatsapp" ? whatsappLink(f?.telephone, message) : canal === "sms" ? smsLink(f?.telephone, message, isIOS()) : mailtoLink(f?.email, `Commande ${brand.nom}`.trim(), message));
    enregistrer(key, f, lignes, canal, message);
  }
  function reessayer(key: string, f: Fournisseur | null, lignes: Produit[]) {
    const e = envois[key];
    if (!e) return;
    const message = buildMessage({ fournisseur: f?.nom ?? "Fournisseur", resto: brand.nom, date: today, livraison, lignes: lignes.map((p) => ({ qty: qtyOf(p), nom: p.nom, condLibelle: p.condLibelle, unite: p.unite })) });
    enregistrer(key, f, lignes, e.canal, message);
  }

  if (!groups.size && !Object.keys(envois).length) {
    return (
      <EmptyState icon={ClipboardList} title="Rien à commander" text="Tous les produits sont au niveau de leur cible. Fais l'inventaire pour mettre le stock à jour.">
        <ButtonLink href="/stock" variant="primary">Faire l&apos;inventaire</ButtonLink>
      </EmptyState>
    );
  }
  const entries = [...groups.entries()];
  // un fournisseur déjà envoyé reste affiché (avec son état) même si ses lignes ont disparu
  for (const k of Object.keys(envois)) if (!groups.has(k)) entries.push([k, []]);

  return (
    <>
      <div className="max-w-xs">
        <Lab htmlFor="livraison">Livraison souhaitée</Lab>
        <Input id="livraison" type="date" min={today} value={livraison} onChange={(e) => e.target.value && setLivraison(e.target.value)} />
      </div>
      <ErrorLine text={error} />
      <div className="mt-5 grid items-start gap-4 xl:grid-cols-2">
        {entries.map(([key, lignes]) => {
          const f = key === SANS_FOURNISSEUR ? null : fournisseurs.find((x) => x.id === key) ?? null;
          const e = envois[key];
          return (
            <Card key={key} as="section" aria-label={f?.nom ?? "Sans fournisseur"}>
              <CardHeader title={f?.nom ?? "Sans fournisseur"} subtitle={f && f.jours.length > 0 ? `Commande : ${f.jours.join(", ")}` : undefined} />
              {!f && <p className="mb-2 text-small text-muted">Ces produits n&apos;ont pas de fournisseur : tu peux copier le message.</p>}
              <ul className="divide-y divide-hairline">
                {lignes.map((p) => (
                  <li key={p.id} className="flex min-h-16 items-center gap-3 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="break-words text-body font-medium leading-tight text-fg">{p.nom}</p>
                      <p className="break-words text-small text-muted">{p.condLibelle || p.unite} · stock <span className="tnum">{fmtNum(p.stock)}/{fmtNum(p.cible)}</span></p>
                    </div>
                    <Stepper value={qtyOf(p)} step={p.condTaille > 0 ? p.condTaille : 1} onChange={(n) => setQty((x) => ({ ...x, [p.id]: n }))} labels={{ minus: `Retirer un colis de ${p.nom}`, plus: `Ajouter un colis de ${p.nom}`, input: `Quantité de ${p.nom}` }} />
                  </li>
                ))}
              </ul>
              {e?.etat === "fait" && <div className="mt-3"><Alert tone="ok">Commande enregistrée dans l&apos;historique.</Alert></div>}
              {e?.etat === "a_reessayer" && (
                <div className="mt-3">
                  <Alert tone="danger">
                    Message ouvert, mais la commande n&apos;est pas enregistrée : {e.erreur}
                    <Button variant="secondary" full onClick={() => reessayer(key, f, lignes)} className="mt-2">Réessayer l&apos;enregistrement</Button>
                  </Alert>
                </div>
              )}
              {lignes.length > 0 && e?.etat !== "fait" && (
                <div className="mt-3 grid grid-cols-2 gap-2">
                  {CANAUX.map((c) => (
                    <Button key={c.id} variant={c.id === "whatsapp" ? "primary" : "secondary"} icon={c.icon} disabled={e?.etat === "enregistrement"} onClick={() => envoyer(key, f, lignes, c.id)}>{c.label}</Button>
                  ))}
                </div>
              )}
            </Card>
          );
        })}
      </div>
      <p className="mt-4 text-center"><Link href="/stock/historique" className="inline-flex min-h-11 items-center text-small font-medium text-accent-ink underline underline-offset-4">Voir l&apos;historique des commandes</Link></p>
    </>
  );
}
