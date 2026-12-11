"use client";

import { useState } from "react";
import { dayChoices, describeService, hhmm, timezoneChoices, validateHours, type Hours } from "@/lib/admin";
import { saveHours, type Fiche } from "@/lib/admin-data";
import { refreshStore } from "@/lib/store";
import { showToast } from "@/lib/toast";
import { ErrorLine, field, label, primaryBtn, Section } from "./ui";

function TimeField({ id, text, value, onChange }: { id: string; text: string; value: number; onChange: (v: number) => void }) {
  const list = dayChoices(15);
  const choices = list.includes(value) ? list : [...list, value].sort((a, b) => a - b);
  return (
    <div>
      <label htmlFor={id} className={label}>{text}</label>
      <select id={id} value={value} onChange={(e) => onChange(Number(e.target.value))} className={field}>
        {choices.map((m) => <option key={m} value={m}>{hhmm(m)}</option>)}
      </select>
    </div>
  );
}

/** Fuseau, ouverture, fin, premières tâches et relève entre les équipes. La fin peut passer minuit. */
export function HoursCard({ fiche, own, onSaved }: { fiche: Fiche; own: boolean; onSaved: () => void }) {
  const [fuseau, setFuseau] = useState(fiche.fuseau);
  const [h, setH] = useState<Hours>(fiche.hours);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const problem = validateHours(h);
  const dirty = fuseau !== fiche.fuseau || h.open !== fiche.hours.open || h.end !== fiche.hours.end || h.prep !== fiche.hours.prep || h.handover !== fiche.hours.handover;
  const set = (k: keyof Hours) => (v: number) => setH((x) => ({ ...x, [k]: v }));

  async function save() {
    if (problem || busy) return;
    setBusy(true);
    setError("");
    try {
      await saveHours(fiche.id, fuseau, h);
      if (own) await refreshStore(true); // l'app calcule tout de suite avec les nouveaux horaires
      showToast("Horaires enregistrés", "Les tâches déjà créées gardent leur heure.");
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Réessaie.");
    }
    setBusy(false);
  }

  return (
    <Section title="Horaires" hint="Le service commence à l'ouverture et peut finir après minuit : ce qui est après minuit appartient à la journée de la veille.">
      <label htmlFor="adm-tz" className={label}>Fuseau horaire</label>
      <select id="adm-tz" value={fuseau} onChange={(e) => setFuseau(e.target.value)} className={field}>
        {timezoneChoices(fiche.fuseau).map((z) => <option key={z} value={z}>{z.replace(/_/g, " ")}</option>)}
      </select>
      <div className="grid grid-cols-2 gap-3">
        <TimeField id="adm-open" text="Ouverture" value={h.open} onChange={set("open")} />
        <TimeField id="adm-end" text="Fin du service" value={h.end} onChange={set("end")} />
        <TimeField id="adm-prep" text="Premières tâches dès" value={h.prep} onChange={set("prep")} />
        <TimeField id="adm-handover" text="Relève Jour → Soir" value={h.handover} onChange={set("handover")} />
      </div>
      <p className="mt-3 rounded-control border border-hairline bg-surface-2 px-3 py-2 text-small text-fg">{describeService(h)}</p>
      {problem && <p role="alert" className="mt-2 text-small text-danger">{problem}</p>}
      <ErrorLine text={error} />
      <button type="button" disabled={!dirty || !!problem || busy} onClick={() => void save()} className={`${primaryBtn} mt-4`}>{busy ? "Enregistrement…" : "Enregistrer les horaires"}</button>
    </Section>
  );
}
