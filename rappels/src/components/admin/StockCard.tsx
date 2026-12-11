"use client";

import { useState } from "react";
import { ChevronDown, ChevronUp, Plus, X } from "lucide-react";
import { Button, IconButton } from "@/components/ui";
import { Switch } from "@/components/Switch";
import { saveStockOption, type Fiche } from "@/lib/admin-data";
import { MAX_ZONES, ZONE_MAX_LEN, cleanZone, validateZones } from "@/lib/stock";
import { showToast } from "@/lib/toast";
import { ErrorLine, field, primaryBtn, Section } from "./ui";

type Row = { key: number; name: string; original: string };

/** Module stock : l'allumer pour ce resto, et régler ses zones de rangement (Frigo, Sec…). Éteint, rien n'apparaît dans l'app. */
export function StockCard({ fiche, onSaved }: { fiche: Fiche; onSaved: () => void }) {
  const [actif, setActif] = useState(fiche.stockActif);
  const [rows, setRows] = useState<Row[]>(() => fiche.zonesStock.map((z, i) => ({ key: i, name: z, original: z })));
  const [next, setNext] = useState("");
  const [seq, setSeq] = useState(1000);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const names = rows.map((r) => cleanZone(r.name)).filter(Boolean);
  const problem = validateZones(rows.map((r) => r.name));
  const used = (r: Row) => fiche.produitsParZone[r.original] ?? 0;
  const dirty = actif !== fiche.stockActif || names.join("|") !== fiche.zonesStock.join("|");

  const add = () => {
    const name = cleanZone(next);
    if (!name) return;
    if (rows.length >= MAX_ZONES) return setError(`${MAX_ZONES} zones au plus.`);
    setError("");
    setRows((x) => [...x, { key: seq, name, original: "" }]);
    setSeq((s) => s + 1);
    setNext("");
  };
  const move = (i: number, d: -1 | 1) => setRows((x) => {
    const j = i + d;
    if (j < 0 || j >= x.length) return x;
    const y = [...x];
    [y[i], y[j]] = [y[j]!, y[i]!];
    return y;
  });
  async function save() {
    if (problem || busy) return;
    setBusy(true);
    setError("");
    try {
      await saveStockOption(fiche.id, actif, names);
      showToast(actif ? "Stock activé" : "Stock désactivé", "");
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Réessaie.");
    }
    setBusy(false);
  }

  return (
    <Section title="Stock et commandes" hint="Inventaire par zone, commande proposée par fournisseur, envoi WhatsApp, SMS ou email. Le responsable gère les produits ; les caissiers comptent le stock.">
      <div className="flex items-center justify-between gap-3">
        <span className="text-body font-medium text-fg">Module stock</span>
        <Switch checked={actif} label="Module stock" onChange={setActif} />
      </div>
      <p className="mt-1 text-small text-muted">{actif ? "Actif : l'équipe voit « Stock » sur l'accueil." : "Éteint : rien n'apparaît dans l'app. Les produits déjà saisis sont conservés."}</p>
      <h3 className="mb-2 mt-5 text-body font-medium text-fg">Zones de rangement</h3>
      <ul className="space-y-2">
        {rows.map((r, i) => (
          <li key={r.key} className="flex items-center gap-2">
            <input aria-label={`Zone ${i + 1}`} disabled={used(r) > 0} title={used(r) > 0 ? "Elle contient des produits" : undefined} value={r.name} maxLength={ZONE_MAX_LEN} onChange={(e) => setRows((x) => x.map((y) => (y.key === r.key ? { ...y, name: e.target.value } : y)))} className={field} />
            <IconButton icon={ChevronUp} label={`Monter la zone ${r.name}`} disabled={i === 0} onClick={() => move(i, -1)} className="shrink-0 border border-hairline-strong disabled:opacity-30" />
            <IconButton icon={ChevronDown} label={`Descendre la zone ${r.name}`} disabled={i === rows.length - 1} onClick={() => move(i, 1)} className="shrink-0 border border-hairline-strong disabled:opacity-30" />
            <IconButton icon={X} label={`Retirer la zone ${r.name}`} disabled={used(r) > 0} title={used(r) > 0 ? `${used(r)} produit(s) dedans` : `Retirer la zone ${r.name}`} onClick={() => setRows((x) => x.filter((y) => y.key !== r.key))} className="shrink-0 border border-hairline-strong disabled:opacity-30" />
          </li>
        ))}
      </ul>
      {rows.some((r) => used(r) > 0) && <p className="mt-2 text-small text-subtle">Une zone qui contient des produits ne peut être ni retirée ni renommée : déplace d&apos;abord ses produits.</p>}
      <div className="mt-3 flex gap-2">
        <input aria-label="Nouvelle zone" placeholder="Nouvelle zone" value={next} maxLength={ZONE_MAX_LEN} onChange={(e) => setNext(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} className={field} />
        <Button variant="secondary" icon={Plus} disabled={!cleanZone(next)} onClick={add}>Ajouter</Button>
      </div>
      {problem && <p role="alert" className="mt-3 text-small text-danger">{problem}</p>}
      <ErrorLine text={error} />
      <button type="button" disabled={!dirty || !!problem || busy} onClick={() => void save()} className={`${primaryBtn} mt-4`}>{busy ? "Enregistrement…" : "Enregistrer le stock"}</button>
    </Section>
  );
}
