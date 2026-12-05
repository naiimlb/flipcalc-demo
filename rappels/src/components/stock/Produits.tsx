"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Sheet, SheetFooter } from "@/components/Sheet";
import { Skeleton } from "@/components/Skeleton";
import { KITS, byZone, fmtNum, parseQty, type Fournisseur, type Produit } from "@/lib/stock";
import { applyKit, deleteProduit, listFournisseurs, listProduits, saveProduit } from "@/lib/stock-data";
import { showToast } from "@/lib/toast";
import { Confirm } from "./Confirm";
import { card, Empty, ErrorLine, field, ghostBtn, label, primaryBtn } from "./ui";

function Form({ p, zones, fournisseurs, nextOrdre, onSaved, onClose }: { p: Produit | null; zones: string[]; fournisseurs: Fournisseur[]; nextOrdre: number; onSaved: () => void; onClose: () => void }) {
  const closeRef = useRef<(() => void) | null>(null);
  const [nom, setNom] = useState(p?.nom ?? "");
  const [zone, setZone] = useState(p?.zone && zones.includes(p.zone) ? p.zone : zones[0] ?? "");
  const [unite, setUnite] = useState(p?.unite ?? "pièce");
  const [taille, setTaille] = useState(fmtNum(p?.condTaille ?? 1));
  const [libelle, setLibelle] = useState(p?.condLibelle ?? "");
  const [fournisseur, setFournisseur] = useState(p?.fournisseurId ?? "");
  const [cible, setCible] = useState(fmtNum(p?.cible ?? 0));
  const [stock, setStock] = useState(fmtNum(p?.stock ?? 0));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const tailleN = parseQty(taille), cibleN = parseQty(cible), stockN = parseQty(stock);
  const problem = !nom.trim() ? "Le nom est obligatoire." : !zone ? "Choisis une zone." : tailleN === null || tailleN <= 0 ? "Le colis doit être un nombre supérieur à 0." : cibleN === null ? "Le stock cible doit être un nombre." : stockN === null ? "Le stock actuel doit être un nombre." : "";

  async function save() {
    if (problem || busy) return;
    setBusy(true);
    setError("");
    try {
      await saveProduit(p?.id ?? null, { nom, zone, unite, condTaille: tailleN!, condLibelle: libelle || (tailleN! > 1 ? `lot de ${fmtNum(tailleN!)}` : null), fournisseurId: fournisseur || null, cible: cibleN!, stock: stockN!, ordre: p?.ordre ?? nextOrdre });
      showToast(p ? "✅ Produit modifié" : "✅ Produit ajouté", "");
      closeRef.current?.();
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Réessaie.");
      setBusy(false);
    }
  }
  return (
    <Sheet label={p ? "Modifier le produit" : "Nouveau produit"} onClose={onClose} closeRef={closeRef}>
      <h2 className="h-street text-2xl">{p ? "Modifier le produit" : "Nouveau produit"}</h2>
      <label className={label} htmlFor="pr-nom">Nom</label>
      <input id="pr-nom" className={field} value={nom} maxLength={80} placeholder="Ex. Pain burger sésame" onChange={(e) => setNom(e.target.value)} />
      <div className="grid grid-cols-2 gap-3">
        <div><label className={label} htmlFor="pr-zone">Zone</label>
          <select id="pr-zone" className={field} value={zone} onChange={(e) => setZone(e.target.value)}>{zones.map((z) => <option key={z}>{z}</option>)}</select></div>
        <div><label className={label} htmlFor="pr-unite">Unité</label>
          <input id="pr-unite" className={field} value={unite} maxLength={20} placeholder="pièce, kg…" onChange={(e) => setUnite(e.target.value)} /></div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div><label className={label} htmlFor="pr-taille">Quantité par colis</label>
          <input id="pr-taille" className={field} inputMode="decimal" value={taille} onChange={(e) => setTaille(e.target.value)} /></div>
        <div><label className={label} htmlFor="pr-libelle">Nom du colis</label>
          <input id="pr-libelle" className={field} value={libelle} maxLength={40} placeholder="carton de 48" onChange={(e) => setLibelle(e.target.value)} /></div>
      </div>
      <label className={label} htmlFor="pr-four">Fournisseur</label>
      <select id="pr-four" className={field} value={fournisseur} onChange={(e) => setFournisseur(e.target.value)}>
        <option value="">— Aucun —</option>
        {fournisseurs.map((f) => <option key={f.id} value={f.id}>{f.nom}</option>)}
      </select>
      <div className="grid grid-cols-2 gap-3">
        <div><label className={label} htmlFor="pr-cible">Stock cible</label>
          <input id="pr-cible" className={field} inputMode="decimal" value={cible} onChange={(e) => setCible(e.target.value)} /></div>
        <div><label className={label} htmlFor="pr-stock">Stock actuel</label>
          <input id="pr-stock" className={field} inputMode="decimal" value={stock} onChange={(e) => setStock(e.target.value)} /></div>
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

/** Catalogue des produits : liste par zone, ajout, modification, suppression, kit de départ. */
export function Produits({ zones }: { zones: string[] }) {
  const [produits, setProduits] = useState<Produit[] | null>(null);
  const [fournisseurs, setFournisseurs] = useState<Fournisseur[]>([]);
  const [edit, setEdit] = useState<Produit | "new" | null>(null);
  const [del, setDel] = useState<Produit | null>(null);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(() => {
    void Promise.all([listProduits(), listFournisseurs()]).then(([p, f]) => { setProduits(p); setFournisseurs(f); setError(""); }, (e: unknown) => setError(e instanceof Error ? e.message : "Impossible de charger les produits."));
  }, []);
  useEffect(() => { load(); }, [load]);

  async function kit(id: string) {
    setBusy(true);
    setError("");
    try {
      const r = await applyKit(id, zones);
      showToast(`✅ ${r.produits} produits ajoutés`, "Ajoute maintenant tes fournisseurs et leurs coordonnées.");
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Réessaie.");
    }
    setBusy(false);
  }

  if (!produits) return error ? <ErrorLine text={error} /> : <Skeleton />;
  const q = query.trim().toLowerCase();
  const groups = byZone(produits.filter((p) => !q || p.nom.toLowerCase().includes(q)), zones);
  const nom = (id: string | null) => fournisseurs.find((f) => f.id === id)?.nom;
  return (
    <>
      <button type="button" onClick={() => setEdit("new")} className={primaryBtn}>+ Nouveau produit</button>
      <ErrorLine text={error} />
      {!produits.length ? (
        <div className="mt-4">
          <Empty title="Catalogue vide" text="Ajoute tes produits un par un, ou pars d'un kit : produits et fournisseurs sans coordonnées, à compléter ensuite.">
            {Object.entries(KITS).map(([id, k]) => <button key={id} type="button" disabled={busy} onClick={() => void kit(id)} className={ghostBtn}>Kit {k.label}</button>)}
          </Empty>
        </div>
      ) : (
        <>
          <input type="search" aria-label="Rechercher un produit" placeholder="Rechercher un produit…" value={query} onChange={(e) => setQuery(e.target.value)} className={`${field} mt-3`} />
          {!groups.length && <p className="mt-6 text-center text-sm text-mute">Aucun résultat.</p>}
          {groups.map((g) => (
            <section key={g.zone} aria-label={g.zone} className="mt-5">
              <h2 className="h-street mb-2 text-xl">{g.zone}</h2>
              <ul className={`${card} p-0`}>
                {g.produits.map((p) => (
                  <li key={p.id} className="flex min-h-16 items-center gap-2 border-b border-line px-3 py-2 last:border-0">
                    <button type="button" onClick={() => setEdit(p)} className="min-w-0 flex-1 text-left" aria-label={`Modifier ${p.nom}`}>
                      <span className="block truncate text-[16px] font-extrabold">{p.nom}</span>
                      <span className="block truncate text-xs text-mute">{p.condLibelle || p.unite} · cible {fmtNum(p.cible)}{nom(p.fournisseurId) ? ` · ${nom(p.fournisseurId)}` : " · sans fournisseur"}</span>
                    </button>
                    <button type="button" aria-label={`Supprimer ${p.nom}`} onClick={() => setDel(p)} className="size-11 shrink-0 rounded-full border-2 border-line bg-white font-bold text-pink-deep">✕</button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </>
      )}
      {edit && <Form key={edit === "new" ? "new" : edit.id} p={edit === "new" ? null : edit} zones={zones} fournisseurs={fournisseurs} nextOrdre={produits.length} onSaved={load} onClose={() => setEdit(null)} />}
      {del && <Confirm title="Supprimer ce produit ?" text={`« ${del.nom} » disparaît du catalogue. Les commandes déjà envoyées gardent son nom.`} yes="Supprimer" onYes={() => void deleteProduit(del.id).then(() => { showToast("✅ Produit supprimé", ""); load(); }, (e: unknown) => setError(e instanceof Error ? e.message : "Réessaie."))} onClose={() => setDel(null)} />}
    </>
  );
}
