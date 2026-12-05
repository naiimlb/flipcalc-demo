"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Skeleton } from "@/components/Skeleton";
import { useBrand } from "@/lib/brand-store";
import { copyText, isIOS, openLink } from "@/lib/open-link";
import { SANS_FOURNISSEUR, buildMessage, canalError, clampQty, fmtNum, groupToOrder, mailtoLink, parseQty, smsLink, suggestedQty, whatsappLink, type Canal, type Fournisseur, type Produit } from "@/lib/stock";
import { enregistrerCommande, listFournisseurs, listProduits } from "@/lib/stock-data";
import { showToast } from "@/lib/toast";
import { card, Empty, ErrorLine, field, smallBtn } from "./ui";

const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const addDays = (iso: string, n: number) => { const [y, m, d] = iso.split("-").map(Number); return isoDay(new Date(y!, m! - 1, d! + n)); };
type Envoi = { etat: "enregistrement" | "fait" | "a_reessayer"; canal: Canal; erreur?: string };

function QtyInput({ p, qty, onChange }: { p: Produit; qty: number; onChange: (n: number) => void }) {
  const [text, setText] = useState<string | null>(null);
  return (
    <div className="flex items-center gap-1.5">
      <button type="button" aria-label={`Retirer un colis de ${p.nom}`} onClick={() => { setText(null); onChange(clampQty(qty - (p.condTaille > 0 ? p.condTaille : 1))); }} className="size-11 rounded-full border-2 border-line bg-white text-xl font-extrabold">−</button>
      <input aria-label={`Quantité de ${p.nom}`} inputMode="decimal" value={text ?? fmtNum(qty)} onFocus={(e) => e.target.select()} onBlur={() => setText(null)}
        onChange={(e) => { setText(e.target.value); const n = parseQty(e.target.value); if (n !== null) onChange(n); else if (e.target.value.trim() === "") onChange(0); }}
        className="h-11 w-16 rounded-xl border-2 border-line bg-white text-center text-[17px] font-extrabold focus:border-pink" />
      <button type="button" aria-label={`Ajouter un colis de ${p.nom}`} onClick={() => { setText(null); onChange(clampQty(qty + (p.condTaille > 0 ? p.condTaille : 1))); }} className="size-11 rounded-full border-2 border-line bg-white text-xl font-extrabold">+</button>
    </div>
  );
}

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
      () => { setEnvois((x) => ({ ...x, [key]: { etat: "fait", canal } })); showToast("✅ Commande enregistrée", "Elle est dans l'historique."); },
      (e: unknown) => setEnvois((x) => ({ ...x, [key]: { etat: "a_reessayer", canal, erreur: e instanceof Error ? e.message : "Réessaie." } })),
    );
  }

  // Le lien s'ouvre TOUT DE SUITE (dans le geste du doigt, sinon le téléphone le bloque) ; la commande s'enregistre juste après.
  function envoyer(key: string, f: Fournisseur | null, lignes: Produit[], canal: Canal) {
    const err = canalError(canal, f);
    if (err) return showToast("⚠️ " + err, "");
    const message = buildMessage({ fournisseur: f?.nom ?? "Fournisseur", resto: brand.nom, date: today, livraison, lignes: lignes.map((p) => ({ qty: qtyOf(p), nom: p.nom, condLibelle: p.condLibelle, unite: p.unite })) });
    if (canal === "copie") void copyText(message).then((ok) => { if (!ok) showToast("⚠️ Copie impossible", ""); });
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
      <Empty title="Rien à commander" text="Tous les produits sont au niveau de leur cible. Fais l'inventaire pour mettre le stock à jour.">
        <Link href="/stock" className="inline-flex min-h-12 items-center rounded-full bg-pink px-6 font-bold text-white">Faire l&apos;inventaire</Link>
      </Empty>
    );
  }
  const entries = [...groups.entries()];
  // un fournisseur déjà envoyé reste affiché (avec son état) même si ses lignes ont disparu
  for (const k of Object.keys(envois)) if (!groups.has(k)) entries.push([k, []]);

  return (
    <>
      <label className="mb-1 block text-sm font-semibold text-mute" htmlFor="livraison">Livraison souhaitée</label>
      <input id="livraison" type="date" min={today} value={livraison} onChange={(e) => e.target.value && setLivraison(e.target.value)} className={field} />
      <ErrorLine text={error} />
      {entries.map(([key, lignes]) => {
        const f = key === SANS_FOURNISSEUR ? null : fournisseurs.find((x) => x.id === key) ?? null;
        const e = envois[key];
        return (
          <section key={key} aria-label={f?.nom ?? "Sans fournisseur"} className={`${card} mt-4`}>
            <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3">
              <h2 className="h-street text-xl">{f?.nom ?? "Sans fournisseur"}</h2>
              {f && f.jours.length > 0 && <span className="text-xs font-semibold text-mute">Commande : {f.jours.join(", ")}</span>}
            </div>
            {!f && <p className="mb-2 text-sm text-mute">Ces produits n&apos;ont pas de fournisseur : tu peux copier le message.</p>}
            <ul>
              {lignes.map((p) => (
                <li key={p.id} className="flex min-h-16 items-center gap-3 border-b border-line py-2 last:border-0">
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-[16px] font-extrabold leading-tight">{p.nom}</p>
                    <p className="truncate text-xs text-mute">{p.condLibelle || p.unite} · stock {fmtNum(p.stock)}/{fmtNum(p.cible)}</p>
                  </div>
                  <QtyInput p={p} qty={qtyOf(p)} onChange={(n) => setQty((x) => ({ ...x, [p.id]: n }))} />
                </li>
              ))}
            </ul>
            {e?.etat === "fait" && <p role="status" className="mt-3 rounded-2xl bg-pink-soft px-4 py-3 text-sm font-bold text-pink-deep">✅ Commande enregistrée dans l&apos;historique.</p>}
            {e?.etat === "a_reessayer" && (
              <div role="alert" className="mt-3 rounded-2xl bg-ink px-4 py-3 text-sm font-bold text-white">
                Message ouvert, mais la commande n&apos;est pas enregistrée : {e.erreur}
                <button type="button" onClick={() => reessayer(key, f, lignes)} className="mt-2 flex min-h-11 w-full items-center justify-center rounded-full bg-white text-ink">Réessayer l&apos;enregistrement</button>
              </div>
            )}
            {lignes.length > 0 && e?.etat !== "fait" && (
              <div className="mt-3 grid grid-cols-2 gap-2">
                {(["whatsapp", "sms", "email", "copie"] as const).map((c) => (
                  <button key={c} type="button" disabled={e?.etat === "enregistrement"} onClick={() => envoyer(key, f, lignes, c)} className={c === "whatsapp" ? "min-h-12 rounded-full bg-pink text-base font-extrabold text-white shadow-pop disabled:opacity-40" : smallBtn}>
                    {{ whatsapp: "WhatsApp", sms: "SMS", email: "Email", copie: "Copier" }[c]}
                  </button>
                ))}
              </div>
            )}
          </section>
        );
      })}
    </>
  );
}
