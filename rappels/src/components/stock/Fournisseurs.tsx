"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Sheet, SheetFooter } from "@/components/Sheet";
import { Skeleton } from "@/components/Skeleton";
import { JOURS, isEmail, isPhone, type Fournisseur } from "@/lib/stock";
import { deleteFournisseur, listFournisseurs, saveFournisseur } from "@/lib/stock-data";
import { showToast } from "@/lib/toast";
import { Confirm } from "./Confirm";
import { card, chip, Empty, ErrorLine, field, ghostBtn, label, primaryBtn } from "./ui";

function Form({ f, onSaved, onClose }: { f: Fournisseur | null; onSaved: () => void; onClose: () => void }) {
  const closeRef = useRef<(() => void) | null>(null);
  const [nom, setNom] = useState(f?.nom ?? "");
  const [tel, setTel] = useState(f?.telephone ?? "");
  const [email, setEmail] = useState(f?.email ?? "");
  const [jours, setJours] = useState<string[]>(f?.jours ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const problem = !nom.trim() ? "Le nom est obligatoire." : tel.trim() && !isPhone(tel) ? "Ce numéro n'a pas l'air valide." : email.trim() && !isEmail(email.trim()) ? "Cet email n'a pas l'air valide." : "";
  async function save() {
    if (problem || busy) return;
    setBusy(true);
    setError("");
    try {
      await saveFournisseur(f?.id ?? null, { nom, telephone: tel, email, jours });
      showToast(f ? "✅ Fournisseur modifié" : "✅ Fournisseur ajouté", "");
      closeRef.current?.();
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Réessaie.");
      setBusy(false);
    }
  }
  return (
    <Sheet label={f ? "Modifier le fournisseur" : "Nouveau fournisseur"} onClose={onClose} closeRef={closeRef}>
      <h2 className="h-street text-2xl">{f ? "Modifier le fournisseur" : "Nouveau fournisseur"}</h2>
      <label className={label} htmlFor="fo-nom">Nom</label>
      <input id="fo-nom" className={field} value={nom} maxLength={60} onChange={(e) => setNom(e.target.value)} />
      <label className={label} htmlFor="fo-tel">Téléphone / WhatsApp</label>
      <input id="fo-tel" className={field} type="tel" inputMode="tel" value={tel} maxLength={30} placeholder="06 12 34 56 78" onChange={(e) => setTel(e.target.value)} />
      <label className={label} htmlFor="fo-email">Email</label>
      <input id="fo-email" className={field} type="email" inputMode="email" value={email} maxLength={120} onChange={(e) => setEmail(e.target.value)} />
      <p className={label}>Jours de commande</p>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Jours de commande">
        {JOURS.map((j) => <button key={j} type="button" aria-pressed={jours.includes(j)} onClick={() => setJours((x) => (x.includes(j) ? x.filter((y) => y !== j) : [...x, j].sort((a, b) => JOURS.indexOf(a as never) - JOURS.indexOf(b as never))))} className={chip(jours.includes(j))}>{j}</button>)}
      </div>
      {problem && nom !== "" && <p role="alert" className="mt-3 text-sm font-bold text-pink-deep">{problem}</p>}
      <ErrorLine text={error} />
      <SheetFooter>
        <button type="button" disabled={!!problem || busy} onClick={() => void save()} className={primaryBtn}>{busy ? "Enregistrement…" : "Enregistrer"}</button>
        <button type="button" onClick={() => closeRef.current?.()} className={`${ghostBtn} w-full`}>Annuler</button>
      </SheetFooter>
    </Sheet>
  );
}

/** Fournisseurs : nom, téléphone / WhatsApp, email, jours de commande. */
export function Fournisseurs() {
  const [list, setList] = useState<Fournisseur[] | null>(null);
  const [edit, setEdit] = useState<Fournisseur | "new" | null>(null);
  const [del, setDel] = useState<Fournisseur | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(() => {
    void listFournisseurs().then((l) => { setList(l); setError(""); }, (e: unknown) => setError(e instanceof Error ? e.message : "Impossible de charger les fournisseurs."));
  }, []);
  useEffect(() => { load(); }, [load]);
  if (!list) return error ? <ErrorLine text={error} /> : <Skeleton />;
  return (
    <>
      <button type="button" onClick={() => setEdit("new")} className={primaryBtn}>+ Nouveau fournisseur</button>
      <ErrorLine text={error} />
      {!list.length ? <div className="mt-4"><Empty title="Aucun fournisseur" text="Ajoute tes fournisseurs avec leur numéro WhatsApp : la commande part en un toucher." /></div> : (
        <ul className="mt-4 space-y-3">
          {list.map((f) => (
            <li key={f.id} className={`${card} flex items-center gap-2`}>
              <button type="button" onClick={() => setEdit(f)} aria-label={`Modifier ${f.nom}`} className="min-w-0 flex-1 text-left">
                <span className="block truncate text-[17px] font-extrabold">{f.nom}</span>
                <span className="block truncate text-xs text-mute">{[f.telephone, f.email, f.jours.length ? `commande : ${f.jours.join(", ")}` : null].filter(Boolean).join(" · ") || "Pas de coordonnées"}</span>
              </button>
              <button type="button" aria-label={`Supprimer ${f.nom}`} onClick={() => setDel(f)} className="size-11 shrink-0 rounded-full border-2 border-line bg-white font-bold text-pink-deep">✕</button>
            </li>
          ))}
        </ul>
      )}
      {edit && <Form key={edit === "new" ? "new" : edit.id} f={edit === "new" ? null : edit} onSaved={load} onClose={() => setEdit(null)} />}
      {del && <Confirm title="Supprimer ce fournisseur ?" text={`« ${del.nom} » est retiré. Ses produits restent, sans fournisseur.`} yes="Supprimer" onYes={() => void deleteFournisseur(del.id).then(() => { showToast("✅ Fournisseur supprimé", ""); load(); }, (e: unknown) => setError(e instanceof Error ? e.message : "Réessaie."))} onClose={() => setDel(null)} />}
    </>
  );
}
