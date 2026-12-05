"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Skeleton } from "@/components/Skeleton";
import { byZone, clampQty, etat, fmtNum, parseQty, suggestedQty, type Produit } from "@/lib/stock";
import { compter, listProduits } from "@/lib/stock-data";
import { showToast } from "@/lib/toast";
import { chip, Empty, ErrorLine, field, primaryBtn } from "./ui";

/** Une ligne d'inventaire : − / saisie / +. Le chiffre change tout de suite, la base suit (un instant après la dernière frappe). */
function Ligne({ p, onCount }: { p: Produit; onCount: (p: Produit, n: number) => void }) {
  const [text, setText] = useState<string | null>(null); // texte en cours de frappe
  const e = etat(p);
  const set = (n: number) => { setText(null); onCount(p, clampQty(n)); };
  return (
    <li className={`flex min-h-16 items-center gap-3 border-b border-line px-3 py-2 last:border-0 ${e === "rupture" ? "bg-ink/5" : e === "bas" ? "bg-pink-soft/60" : ""}`}>
      <div className="min-w-0 flex-1">
        <p className="break-words text-[16px] font-extrabold leading-tight">{p.nom}</p>
        <p className="break-words text-xs text-mute">cible {fmtNum(p.cible)} {p.unite}{p.condLibelle ? ` · ${p.condLibelle}` : ""}</p>
      </div>
      <div className="flex items-center gap-1.5">
        <button type="button" aria-label={`Retirer 1 à ${p.nom}`} onClick={() => set(p.stock - 1)} className="size-11 rounded-full border-2 border-line bg-white text-xl font-extrabold">−</button>
        <input
          aria-label={`Stock de ${p.nom}`}
          inputMode="decimal"
          value={text ?? fmtNum(p.stock)}
          onFocus={(ev) => ev.target.select()}
          onChange={(ev) => {
            setText(ev.target.value);
            const n = parseQty(ev.target.value);
            if (n !== null) onCount(p, n);
            else if (ev.target.value.trim() === "") onCount(p, 0);
          }}
          onBlur={() => setText(null)}
          className="h-11 w-16 rounded-xl border-2 border-line bg-white text-center text-[17px] font-extrabold focus:border-pink"
        />
        <button type="button" aria-label={`Ajouter 1 à ${p.nom}`} onClick={() => set(p.stock + 1)} className="size-11 rounded-full border-2 border-line bg-white text-xl font-extrabold">+</button>
      </div>
    </li>
  );
}

/** Inventaire : produits rangés par zone, stock modifiable. Orange = sous la cible, noir = rupture. Tout le monde peut compter. */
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
      compter(p.id, n).catch((e: unknown) => { showToast("⚠️ Pas enregistré", e instanceof Error ? e.message : "Réessaie."); load(); });
    }, 400));
  }

  if (!produits) return error ? <ErrorLine text={error} /> : <Skeleton />;
  if (!produits.length) {
    return (
      <Empty title="Aucun produit" text={manager ? "Ajoute tes produits (ou un kit de départ) pour commencer l'inventaire." : "Le responsable n'a pas encore ajouté de produit."}>
        {manager && <Link href="/stock/produits" className="inline-flex min-h-12 items-center rounded-full bg-pink px-6 font-bold text-white">Ajouter des produits</Link>}
      </Empty>
    );
  }
  const q = query.trim().toLowerCase();
  const shown = produits.filter((p) => (zone === "Toutes" || p.zone === zone) && (!q || p.nom.toLowerCase().includes(q)));
  const aCommander = produits.filter((p) => suggestedQty(p) > 0).length;
  const groups = byZone(shown, zones);
  const zonesPresentes = byZone(produits, zones).map((g) => g.zone);

  return (
    <>
      <input type="search" aria-label="Rechercher un produit" placeholder="Rechercher un produit…" value={query} onChange={(e) => setQuery(e.target.value)} className={field} />
      <div className="-mx-1 mt-3 flex gap-2 overflow-x-auto px-1 pb-1">
        {["Toutes", ...zonesPresentes].map((z) => <button key={z} type="button" onClick={() => setZone(z)} className={chip(zone === z)}>{z}</button>)}
      </div>
      <ErrorLine text={error} />
      {manager && (
        <Link href="/stock/commande" className={`${primaryBtn} mt-3 flex items-center justify-center ${aCommander ? "" : "pointer-events-none opacity-40 shadow-none"}`} aria-disabled={!aCommander}>
          {aCommander ? `Voir la commande proposée (${aCommander})` : "Rien à commander"}
        </Link>
      )}
      {!groups.length && <p className="mt-6 text-center text-sm text-mute">Aucun résultat.</p>}
      {groups.map((g) => {
        const nb = g.produits.filter((p) => suggestedQty(p) > 0).length;
        return (
          <section key={g.zone} aria-label={g.zone} className="mt-5">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="h-street text-xl">{g.zone}</h2>
              <span className={`rounded-full px-3 py-1 text-xs font-extrabold ${nb ? "bg-pink-soft text-pink-deep" : "bg-canvas text-mute"}`}>{nb ? `${nb} à commander` : "OK"}</span>
            </div>
            <ul className="overflow-hidden rounded-3xl bg-white shadow-card">{g.produits.map((p) => <Ligne key={`${p.id}:${rev}`} p={p} onCount={onCount} />)}</ul>
          </section>
        );
      })}
    </>
  );
}
