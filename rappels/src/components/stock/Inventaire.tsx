"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Plus, Search } from "lucide-react";
import { Skeleton } from "@/components/Skeleton";
import { Badge, ButtonLink, Chip, EmptyState, Icon, inputClass } from "@/components/ui";
import { byZone, etat, fmtNum, suggestedQty, type Produit } from "@/lib/stock";
import { compter, listProduits } from "@/lib/stock-data";
import { showToast } from "@/lib/toast";
import { ErrorLine, Stepper } from "./bits";

/** Une ligne d'inventaire : − / saisie / +. Le chiffre change tout de suite, la base suit (un instant après la dernière frappe). */
function Ligne({ p, onCount }: { p: Produit; onCount: (p: Produit, n: number) => void }) {
  const e = etat(p);
  return (
    <li className={`flex min-h-16 items-center gap-3 px-3 py-2 md:px-4 ${e === "rupture" ? "bg-danger/5" : e === "bas" ? "bg-warn/5" : ""}`}>
      <div className="min-w-0 flex-1">
        <p className="break-words text-body font-medium leading-tight text-fg">{p.nom}</p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 break-words text-small text-muted">
          <span>cible {fmtNum(p.cible)} {p.unite}{p.condLibelle ? ` · ${p.condLibelle}` : ""}</span>
          {e === "rupture" && <Badge tone="danger">Rupture</Badge>}
          {e === "bas" && <Badge tone="warn">À commander</Badge>}
        </p>
      </div>
      <Stepper value={p.stock} onChange={(n) => onCount(p, n)} labels={{ minus: `Retirer 1 à ${p.nom}`, plus: `Ajouter 1 à ${p.nom}`, input: `Stock de ${p.nom}` }} />
    </li>
  );
}

/** Inventaire : produits rangés par zone, stock modifiable. Orange = sous la cible, rouge = rupture. Tout le monde peut compter. */
export function Inventaire({ zones, manager }: { zones: string[]; manager: boolean }) {
  const [produits, setProduits] = useState<Produit[] | null>(null);
  const [error, setError] = useState("");
  const [rev, setRev] = useState(0); // change quand on recharge : les champs reprennent la vraie valeur
  const [zone, setZone] = useState("Toutes");
  const [query, setQuery] = useState("");
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const load = useCallback(() => {
    void listProduits().then((p) => { setProduits(p); setRev((r) => r + 1); setError(""); }, (e: unknown) => setError(e instanceof Error ? e.message : "Impossible de charger le stock."));
  }, []);
  useEffect(() => {
    load();
    const t = timers.current;
    return () => t.forEach((x) => clearTimeout(x));
  }, [load]);

  function onCount(p: Produit, n: number) {
    setProduits((list) => (list ?? []).map((x) => (x.id === p.id ? { ...x, stock: n } : x)));
    clearTimeout(timers.current.get(p.id));
    timers.current.set(p.id, setTimeout(() => {
      timers.current.delete(p.id);
      compter(p.id, n).catch((e: unknown) => { showToast("Pas enregistré", e instanceof Error ? e.message : "Réessaie."); load(); });
    }, 400));
  }

  if (!produits) return error ? <ErrorLine text={error} /> : <Skeleton />;
  if (!produits.length) {
    return (
      <EmptyState icon={Plus} title="Aucun produit" text={manager ? "Ajoute tes produits (ou un kit de départ) pour commencer l'inventaire." : "Le responsable n'a pas encore ajouté de produit."}>
        {manager && <ButtonLink href="/stock/produits" variant="primary" icon={Plus}>Ajouter des produits</ButtonLink>}
      </EmptyState>
    );
  }
  const q = query.trim().toLowerCase();
  const shown = produits.filter((p) => (zone === "Toutes" || p.zone === zone) && (!q || p.nom.toLowerCase().includes(q)));
  const aCommander = produits.filter((p) => suggestedQty(p) > 0).length;
  const groups = byZone(shown, zones);
  const zonesPresentes = byZone(produits, zones).map((g) => g.zone);

  return (
    <>
      <div className="flex flex-col gap-3 md:flex-row md:items-center">
        <div className="relative md:max-w-sm md:flex-1">
          <Icon icon={Search} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-subtle" />
          <input type="search" aria-label="Rechercher un produit" placeholder="Rechercher un produit…" value={query} onChange={(e) => setQuery(e.target.value)} className={`${inputClass} !pl-10`} />
        </div>
        {manager && (
          <ButtonLink href="/stock/commande" variant={aCommander ? "primary" : "secondary"} aria-disabled={!aCommander} className={`md:ml-auto ${aCommander ? "" : "pointer-events-none opacity-50"}`}>
            {aCommander ? `Voir la commande proposée (${aCommander})` : "Rien à commander"}
          </ButtonLink>
        )}
      </div>
      <div className="-mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:px-0">
        {["Toutes", ...zonesPresentes].map((z) => <Chip key={z} on={zone === z} onClick={() => setZone(z)} className="shrink-0">{z}</Chip>)}
      </div>
      <ErrorLine text={error} />
      {!groups.length && <p className="mt-6 text-center text-body text-muted">Aucun résultat.</p>}
      <div className="mt-5 grid items-start gap-6 xl:grid-cols-2">
        {groups.map((g) => {
          const nb = g.produits.filter((p) => suggestedQty(p) > 0).length;
          return (
            <section key={g.zone} aria-label={g.zone}>
              <div className="mb-2 flex items-center justify-between">
                <h2 className="text-heading font-semibold text-fg">{g.zone}</h2>
                <Badge tone={nb ? "warn" : "neutral"}>{nb ? `${nb} à commander` : "OK"}</Badge>
              </div>
              <ul className="divide-y divide-hairline overflow-hidden rounded-card border border-hairline bg-surface">{g.produits.map((p) => <Ligne key={`${p.id}:${rev}`} p={p} onCount={onCount} />)}</ul>
            </section>
          );
        })}
      </div>
    </>
  );
}
