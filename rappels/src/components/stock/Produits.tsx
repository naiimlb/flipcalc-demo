"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Plus, Search, Trash2, Package } from "lucide-react";
import { Sheet, SheetFooter } from "@/components/Sheet";
import { Skeleton } from "@/components/Skeleton";
import { Alert, Badge, Button, Chip, EmptyState, Icon, IconButton, Input, Select, inputClass } from "@/components/ui";
import { KITS, byZone, fmtNum, parseQty, type Fournisseur, type Produit } from "@/lib/stock";
import { applyKit, deleteProduit, listFournisseurs, listProduits, saveProduit } from "@/lib/stock-data";
import { showToast } from "@/lib/toast";
import { Confirm } from "./Confirm";
import { ErrorLine, Lab } from "./bits";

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
      showToast(p ? "Produit modifié" : "Produit ajouté", "");
      closeRef.current?.();
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Réessaie.");
      setBusy(false);
    }
  }
  return (
    <Sheet label={p ? "Modifier le produit" : "Nouveau produit"} onClose={onClose} closeRef={closeRef}>
      <h2 className="text-title font-semibold text-fg">{p ? "Modifier le produit" : "Nouveau produit"}</h2>
      <Lab htmlFor="pr-nom">Nom</Lab>
      <Input id="pr-nom" value={nom} maxLength={80} placeholder="Ex. Pain burger sésame" onChange={(e) => setNom(e.target.value)} />
      <div className="grid grid-cols-2 gap-3">
        <div><Lab htmlFor="pr-zone">Zone</Lab>
          <Select id="pr-zone" value={zone} onChange={(e) => setZone(e.target.value)}>{zones.map((z) => <option key={z}>{z}</option>)}</Select></div>
        <div><Lab htmlFor="pr-unite">Unité</Lab>
          <Input id="pr-unite" value={unite} maxLength={20} placeholder="pièce, kg…" onChange={(e) => setUnite(e.target.value)} /></div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div><Lab htmlFor="pr-taille">Quantité par colis</Lab>
          <Input id="pr-taille" inputMode="decimal" value={taille} onChange={(e) => setTaille(e.target.value)} /></div>
        <div><Lab htmlFor="pr-libelle">Nom du colis</Lab>
          <Input id="pr-libelle" value={libelle} maxLength={40} placeholder="carton de 48" onChange={(e) => setLibelle(e.target.value)} /></div>
      </div>
      <Lab htmlFor="pr-four">Fournisseur</Lab>
      <Select id="pr-four" value={fournisseur} onChange={(e) => setFournisseur(e.target.value)}>
        <option value="">— Aucun —</option>
        {fournisseurs.map((f) => <option key={f.id} value={f.id}>{f.nom}</option>)}
      </Select>
      <div className="grid grid-cols-2 gap-3">
        <div><Lab htmlFor="pr-cible">Stock cible</Lab>
          <Input id="pr-cible" inputMode="decimal" value={cible} onChange={(e) => setCible(e.target.value)} /></div>
        <div><Lab htmlFor="pr-stock">Stock actuel</Lab>
          <Input id="pr-stock" inputMode="decimal" value={stock} onChange={(e) => setStock(e.target.value)} /></div>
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

type SortKey = "ordre" | "nom" | "zone" | "cible" | "stock";
const COLS = "md:grid-cols-[minmax(0,2.2fr)_minmax(0,1fr)_minmax(0,1.2fr)_64px_64px_minmax(0,1.4fr)]";

/** En-tête de colonne triable (tableau ≥ md). */
function SortHead({ id, label, sort, onSort, className = "" }: { id: SortKey; label: string; sort: { key: SortKey; dir: 1 | -1 }; onSort: (k: SortKey) => void; className?: string }) {
  const on = sort.key === id;
  return (
    <button type="button" onClick={() => onSort(id)} aria-label={`Trier par ${label.toLowerCase()}`} className={`inline-flex min-h-control items-center gap-1 px-1 text-caption font-medium ${on ? "text-fg" : "text-subtle hover:text-fg"} ${className}`}>
      {label}
      {on && <Icon icon={sort.dir === 1 ? ArrowUp : ArrowDown} size={12} />}
    </button>
  );
}

/** Catalogue des produits : tableau triable (liste en cartes sur téléphone), recherche, filtre par zone, ajout, modification, suppression, kit de départ. */
export function Produits({ zones }: { zones: string[] }) {
  const [produits, setProduits] = useState<Produit[] | null>(null);
  const [fournisseurs, setFournisseurs] = useState<Fournisseur[]>([]);
  const [edit, setEdit] = useState<Produit | "new" | null>(null);
  const [del, setDel] = useState<Produit | null>(null);
  const [query, setQuery] = useState("");
  const [zone, setZone] = useState("Toutes");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "ordre", dir: 1 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(() => {
    void Promise.all([listProduits(), listFournisseurs()]).then(([p, f]) => { setProduits(p); setFournisseurs(f); setError(""); }, (e: unknown) => setError(e instanceof Error ? e.message : "Impossible de charger les produits."));
  }, []);
  useEffect(() => { load(); }, [load]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const flat = byZone(produits ?? [], zones).flatMap((g) => g.produits); // zones dans l'ordre du resto, puis ordre du catalogue
    const list = flat.filter((p) => (zone === "Toutes" || p.zone === zone) && (!q || p.nom.toLowerCase().includes(q)));
    if (sort.key === "ordre") return list;
    const cmp = (a: Produit, b: Produit) => sort.key === "nom" ? a.nom.localeCompare(b.nom, "fr") : sort.key === "zone" ? flat.indexOf(a) - flat.indexOf(b) : a[sort.key] - b[sort.key];
    return [...list].sort((a, b) => sort.dir * cmp(a, b) || a.nom.localeCompare(b.nom, "fr"));
  }, [produits, zones, query, zone, sort]);

  async function kit(id: string) {
    setBusy(true);
    setError("");
    try {
      const r = await applyKit(id, zones);
      showToast(`${r.produits} produits ajoutés`, "Ajoute maintenant tes fournisseurs et leurs coordonnées.");
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Réessaie.");
    }
    setBusy(false);
  }
  const onSort = (key: SortKey) => setSort((s) => (s.key === key ? (s.dir === 1 ? { key, dir: -1 } : { key: "ordre", dir: 1 }) : { key, dir: 1 }));

  if (!produits) return error ? <ErrorLine text={error} /> : <Skeleton />;
  const nom = (id: string | null) => fournisseurs.find((f) => f.id === id)?.nom;
  const zonesPresentes = byZone(produits, zones).map((g) => g.zone);
  return (
    <>
      <Button variant="primary" icon={Plus} onClick={() => setEdit("new")}>Nouveau produit</Button>
      <ErrorLine text={error} />
      {!produits.length ? (
        <div className="mt-4">
          <EmptyState icon={Package} title="Catalogue vide" text="Ajoute tes produits un par un, ou pars d'un kit : produits et fournisseurs sans coordonnées, à compléter ensuite.">
            {Object.entries(KITS).map(([id, k]) => <Button key={id} variant="secondary" disabled={busy} onClick={() => void kit(id)}>Kit {k.label}</Button>)}
          </EmptyState>
        </div>
      ) : (
        <>
          <div className="relative mt-3 md:max-w-sm">
            <Icon icon={Search} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-subtle" />
            <input type="search" aria-label="Rechercher un produit" placeholder="Rechercher un produit…" value={query} onChange={(e) => setQuery(e.target.value)} className={`${inputClass} !pl-10`} />
          </div>
          <div className="-mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:px-0">
            {["Toutes", ...zonesPresentes].map((z) => <Chip key={z} on={zone === z} onClick={() => setZone(z)} className="shrink-0">{z}</Chip>)}
          </div>
          {!rows.length && <p className="mt-6 text-center text-body text-muted">Aucun résultat.</p>}
          {rows.length > 0 && (
            <div className="mt-4 overflow-hidden rounded-card border border-hairline bg-surface">
              <div aria-hidden={false} className="hidden items-center gap-3 border-b border-hairline bg-surface-2 px-4 py-1 md:flex">
                <div className={`grid min-w-0 flex-1 items-center gap-3 ${COLS}`}>
                  <SortHead id="nom" label="Produit" sort={sort} onSort={onSort} className="justify-self-start" />
                  <SortHead id="zone" label="Zone" sort={sort} onSort={onSort} className="justify-self-start" />
                  <span className="text-caption font-medium text-subtle">Colis</span>
                  <SortHead id="cible" label="Cible" sort={sort} onSort={onSort} className="justify-self-end" />
                  <SortHead id="stock" label="Stock" sort={sort} onSort={onSort} className="justify-self-end" />
                  <span className="text-caption font-medium text-subtle">Fournisseur</span>
                </div>
                <span className="w-[var(--control-h)]" />
              </div>
              <ul className="divide-y divide-hairline">
                {rows.map((p) => (
                  <li key={p.id} className="flex items-center gap-1 px-3 py-1 md:gap-3 md:px-4">
                    <button type="button" onClick={() => setEdit(p)} aria-label={`Modifier ${p.nom}`} className={`min-h-14 min-w-0 flex-1 gap-3 py-1 text-left md:grid md:items-center ${COLS}`}>
                      <span className="block min-w-0">
                        <span className="block break-words text-body font-medium text-fg">{p.nom}</span>
                        <span className="block break-words text-small text-muted md:hidden">{p.zone} · {p.condLibelle || p.unite} · cible {fmtNum(p.cible)}{nom(p.fournisseurId) ? ` · ${nom(p.fournisseurId)}` : " · sans fournisseur"}</span>
                      </span>
                      <span className="hidden md:block"><Badge>{p.zone}</Badge></span>
                      <span className="hidden break-words text-small text-muted md:block">{p.condLibelle || p.unite}</span>
                      <span className="tnum hidden text-right text-body text-fg md:block">{fmtNum(p.cible)}</span>
                      <span className="tnum hidden text-right text-body text-fg md:block">{fmtNum(p.stock)}</span>
                      <span className="hidden break-words text-small text-muted md:block">{nom(p.fournisseurId) ?? "Sans fournisseur"}</span>
                    </button>
                    <IconButton icon={Trash2} label={`Supprimer ${p.nom}`} onClick={() => setDel(p)} />
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
      {edit && <Form key={edit === "new" ? "new" : edit.id} p={edit === "new" ? null : edit} zones={zones} fournisseurs={fournisseurs} nextOrdre={produits.length} onSaved={load} onClose={() => setEdit(null)} />}
      {del && <Confirm danger title="Supprimer ce produit ?" text={`« ${del.nom} » disparaît du catalogue. Les commandes déjà envoyées gardent son nom.`} yes="Supprimer" onYes={() => void deleteProduit(del.id).then(() => { showToast("Produit supprimé", ""); load(); }, (e: unknown) => setError(e instanceof Error ? e.message : "Réessaie."))} onClose={() => setDel(null)} />}
    </>
  );
}
