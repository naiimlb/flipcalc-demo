"use client";

import { useState } from "react";
import { ChevronDown, ChevronUp, Plus, X } from "lucide-react";
import { CATEGORY_MAX_LEN, MAX_CATEGORIES, cleanCategory, validateCategories } from "@/lib/admin";
import { saveCategories, type Fiche } from "@/lib/admin-data";
import { refreshStore } from "@/lib/store";
import { showToast } from "@/lib/toast";
import { Button, CategoryIcon, IconButton } from "@/components/ui";
import { ErrorLine, field, primaryBtn, Section } from "./ui";

type Row = { key: number; original: string | null; name: string };

/** Catégories de tâches du resto : ajouter, renommer (les tâches suivent), retirer (seulement si plus aucune tâche). « Autre » reste en dernier. */
export function CategoriesCard({ fiche, own, onSaved }: { fiche: Fiche; own: boolean; onSaved: () => void }) {
  const make = () => fiche.categories.map((c, i): Row => ({ key: i, original: c, name: c }));
  const [rows, setRows] = useState<Row[]>(make);
  const [next, setNext] = useState("");
  const [seq, setSeq] = useState(1000);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const check = validateCategories(rows.map((r) => r.name));
  const used = (r: Row) => (r.original ? fiche.tachesParCategorie[r.original] ?? 0 : 0);
  const dirty = rows.length !== fiche.categories.length || rows.some((r, i) => r.name !== fiche.categories[i]);

  function add() {
    const name = cleanCategory(next);
    if (!name) return;
    if (rows.length >= MAX_CATEGORIES) return setError(`${MAX_CATEGORIES} catégories au plus.`);
    setError("");
    setRows((x) => [...x, { key: seq, original: null, name }]);
    setSeq((s) => s + 1);
    setNext("");
  }
  const move = (i: number, d: -1 | 1) => setRows((x) => {
    const j = i + d;
    if (j < 0 || j >= x.length) return x;
    const y = [...x];
    [y[i], y[j]] = [y[j]!, y[i]!];
    return y;
  });

  async function save() {
    if (!check.ok || busy) return;
    const renames: Record<string, string> = {};
    for (const r of rows) if (r.original && cleanCategory(r.name) && cleanCategory(r.name) !== r.original) renames[r.original] = cleanCategory(r.name);
    setBusy(true);
    setError("");
    try {
      await saveCategories(fiche.id, check.list, renames);
      if (own) await refreshStore(true);
      showToast("Catégories enregistrées", "");
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Réessaie.");
    }
    setBusy(false);
  }

  return (
    <Section title="Catégories de tâches" hint="Elles classent les tâches. Renommer une catégorie renomme aussi ses tâches ; en retirer une n'est possible que si plus aucune tâche ne l'utilise.">
      <ul className="space-y-2">
        {rows.map((r, i) => (
          <li key={r.key} className="flex items-center gap-2">
            <span aria-hidden className="flex w-7 justify-center text-muted"><CategoryIcon category={r.name} /></span>
            <input aria-label={`Catégorie ${i + 1}`} value={r.name} maxLength={CATEGORY_MAX_LEN} onChange={(e) => setRows((x) => x.map((y) => (y.key === r.key ? { ...y, name: e.target.value } : y)))} className={field} />
            <IconButton icon={ChevronUp} label={`Monter ${r.name}`} disabled={i === 0} onClick={() => move(i, -1)} className="shrink-0 border border-hairline-strong disabled:opacity-30" />
            <IconButton icon={ChevronDown} label={`Descendre ${r.name}`} disabled={i === rows.length - 1} onClick={() => move(i, 1)} className="shrink-0 border border-hairline-strong disabled:opacity-30" />
            <IconButton
              icon={X}
              label={`Retirer ${r.name}`}
              disabled={used(r) > 0}
              title={used(r) > 0 ? `${used(r)} tâche(s) l'utilisent` : `Retirer ${r.name}`}
              onClick={() => setRows((x) => x.filter((y) => y.key !== r.key))}
              className="shrink-0 border border-hairline-strong disabled:opacity-30"
            />
          </li>
        ))}
        <li className="flex items-center gap-2 opacity-70">
          <span aria-hidden className="flex w-7 justify-center text-muted"><CategoryIcon category="Autre" /></span>
          <span className="flex min-h-control w-full items-center rounded-control border border-hairline bg-surface-2 px-3 text-body text-fg">Autre <span className="ml-2 text-small text-subtle">(toujours en dernier)</span></span>
        </li>
      </ul>
      {rows.some((r) => used(r) > 0) && <p className="mt-2 text-small text-subtle">Une catégorie utilisée par des tâches ne peut pas être retirée (elle peut être renommée).</p>}
      <div className="mt-3 flex gap-2">
        <input aria-label="Nouvelle catégorie" placeholder="Nouvelle catégorie" value={next} maxLength={CATEGORY_MAX_LEN} onChange={(e) => setNext(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} className={field} />
        <Button variant="secondary" icon={Plus} disabled={!cleanCategory(next)} onClick={add}>Ajouter</Button>
      </div>
      {!check.ok && <p role="alert" className="mt-3 text-small text-danger">{check.error}</p>}
      <ErrorLine text={error} />
      <button type="button" disabled={!dirty || !check.ok || busy} onClick={() => void save()} className={`${primaryBtn} mt-4`}>{busy ? "Enregistrement…" : "Enregistrer les catégories"}</button>
    </Section>
  );
}
