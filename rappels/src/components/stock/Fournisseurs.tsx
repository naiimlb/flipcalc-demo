"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Plus, Trash2, Truck } from "lucide-react";
import { Sheet, SheetFooter } from "@/components/Sheet";
import { Skeleton } from "@/components/Skeleton";
import { Alert, Button, Card, Chip, EmptyState, IconButton, Input } from "@/components/ui";
import { JOURS, isEmail, isPhone, type Fournisseur } from "@/lib/stock";
import { deleteFournisseur, listFournisseurs, saveFournisseur } from "@/lib/stock-data";
import { showToast } from "@/lib/toast";
import { Confirm } from "./Confirm";
import { ErrorLine, Lab } from "./bits";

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
      showToast(f ? "Fournisseur modifié" : "Fournisseur ajouté", "");
      closeRef.current?.();
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Réessaie.");
      setBusy(false);
    }
  }
  return (
    <Sheet label={f ? "Modifier le fournisseur" : "Nouveau fournisseur"} onClose={onClose} closeRef={closeRef}>
      <h2 className="text-title font-semibold text-fg">{f ? "Modifier le fournisseur" : "Nouveau fournisseur"}</h2>
      <Lab htmlFor="fo-nom">Nom</Lab>
      <Input id="fo-nom" value={nom} maxLength={60} onChange={(e) => setNom(e.target.value)} />
      <Lab htmlFor="fo-tel">Téléphone / WhatsApp</Lab>
      <Input id="fo-tel" type="tel" inputMode="tel" value={tel} maxLength={30} placeholder="06 12 34 56 78" onChange={(e) => setTel(e.target.value)} />
      <Lab htmlFor="fo-email">Email</Lab>
      <Input id="fo-email" type="email" inputMode="email" value={email} maxLength={120} onChange={(e) => setEmail(e.target.value)} />
      <Lab>Jours de commande</Lab>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Jours de commande">
        {JOURS.map((j) => <Chip key={j} on={jours.includes(j)} onClick={() => setJours((x) => (x.includes(j) ? x.filter((y) => y !== j) : [...x, j].sort((a, b) => JOURS.indexOf(a as never) - JOURS.indexOf(b as never))))}>{j}</Chip>)}
      </div>
      {problem && nom !== "" && <div className="mt-3"><Alert tone="warn">{problem}</Alert></div>}
      <ErrorLine text={error} />
      <SheetFooter>
        <Button variant="primary" full disabled={!!problem || busy} onClick={() => void save()}>{busy ? "Enregistrement…" : "Enregistrer"}</Button>
        <Button variant="ghost" full onClick={() => closeRef.current?.()}>Annuler</Button>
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
      <Button variant="primary" icon={Plus} onClick={() => setEdit("new")}>Nouveau fournisseur</Button>
      <ErrorLine text={error} />
      {!list.length ? <div className="mt-4"><EmptyState icon={Truck} title="Aucun fournisseur" text="Ajoute tes fournisseurs avec leur numéro WhatsApp : la commande part en un toucher." /></div> : (
        <ul className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {list.map((f) => (
            <li key={f.id}>
              <Card className="flex items-center gap-2 !p-3">
                <button type="button" onClick={() => setEdit(f)} aria-label={`Modifier ${f.nom}`} className="min-h-11 min-w-0 flex-1 text-left">
                  <span className="block break-words text-body font-medium text-fg">{f.nom}</span>
                  <span className="block break-words text-small text-muted">{[f.telephone, f.email, f.jours.length ? `commande : ${f.jours.join(", ")}` : null].filter(Boolean).join(" · ") || "Pas de coordonnées"}</span>
                </button>
                <IconButton icon={Trash2} label={`Supprimer ${f.nom}`} onClick={() => setDel(f)} />
              </Card>
            </li>
          ))}
        </ul>
      )}
      {edit && <Form key={edit === "new" ? "new" : edit.id} f={edit === "new" ? null : edit} onSaved={load} onClose={() => setEdit(null)} />}
      {del && <Confirm danger title="Supprimer ce fournisseur ?" text={`« ${del.nom} » est retiré. Ses produits restent, sans fournisseur.`} yes="Supprimer" onYes={() => void deleteFournisseur(del.id).then(() => { showToast("Fournisseur supprimé", ""); load(); }, (e: unknown) => setError(e instanceof Error ? e.message : "Réessaie."))} onClose={() => setDel(null)} />}
    </>
  );
}
