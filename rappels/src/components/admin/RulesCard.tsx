"use client";

import { useState } from "react";
import { DEFAULT_RULES, RULES, validateRules, type RuleKey, type Rules } from "@/lib/admin";
import { saveRules, type Fiche } from "@/lib/admin-data";
import { showToast } from "@/lib/toast";
import { ErrorLine, field, primaryBtn, Section } from "./ui";

/** Seuils d'alerte du resto : relances, délai de réponse à une transmission, 2e rappel du bilan. */
export function RulesCard({ fiche, onSaved }: { fiche: Fiche; onSaved: () => void }) {
  const [vals, setVals] = useState<Record<RuleKey, string>>(() => Object.fromEntries(RULES.map((r) => [r.key, String(fiche.rules[r.key])])) as Record<RuleKey, string>);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const parsed = Object.fromEntries(RULES.map((r) => [r.key, vals[r.key]!.trim() === "" ? Number.NaN : Number(vals[r.key])])) as Rules;
  const problem = validateRules(parsed);
  const dirty = RULES.some((r) => parsed[r.key] !== fiche.rules[r.key]);

  async function save() {
    if (problem || busy) return;
    setBusy(true);
    setError("");
    try {
      await saveRules(fiche.id, parsed);
      showToast("✅ Règles enregistrées", "Elles valent dès la prochaine alerte.");
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Réessaie.");
    }
    setBusy(false);
  }

  return (
    <Section title="Règles et alertes" hint="Quand et combien de fois l'app relance. Les valeurs de départ sont celles de #hb.">
      <div className="space-y-4">
        {RULES.map((r) => (
          <div key={r.key}>
            <label htmlFor={`adm-${r.key}`} className="block text-[15px] font-extrabold">{r.label}</label>
            <p className="mb-1.5 text-xs text-mute">{r.help}</p>
            <div className="flex items-center gap-3">
              <input id={`adm-${r.key}`} type="number" inputMode="numeric" min={r.min} max={r.max} step={r.step} value={vals[r.key]} onChange={(e) => setVals((v) => ({ ...v, [r.key]: e.target.value }))} className={`${field} max-w-28 text-center`} />
              <span className="text-sm font-semibold text-mute">{r.unit}</span>
              {Number(vals[r.key]) !== DEFAULT_RULES[r.key] && <button type="button" onClick={() => setVals((v) => ({ ...v, [r.key]: String(DEFAULT_RULES[r.key]) }))} className="min-h-11 px-2 text-xs font-bold text-pink-deep underline">Remettre {DEFAULT_RULES[r.key]}</button>}
            </div>
          </div>
        ))}
      </div>
      {problem && dirty && <p role="alert" className="mt-3 text-sm font-bold text-pink-deep">{problem}</p>}
      <ErrorLine text={error} />
      <button type="button" disabled={!dirty || !!problem || busy} onClick={() => void save()} className={`${primaryBtn} mt-4`}>{busy ? "Enregistrement…" : "Enregistrer les règles"}</button>
    </Section>
  );
}
