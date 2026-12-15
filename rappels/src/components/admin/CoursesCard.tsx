"use client";

import { useState } from "react";
import { Switch } from "@/components/Switch";
import type { Fiche } from "@/lib/admin-data";
import { saveCoursesOption } from "@/lib/courses-data";
import { showToast } from "@/lib/toast";
import { ErrorLine, Section } from "./ui";

/** Module Courses : l'allumer pour ce resto. Éteint, rien n'apparaît dans l'app. Le responsable donne ensuite l'accès à ses employés (Équipe et accès). */
export function CoursesCard({ fiche, onSaved }: { fiche: Fiche; onSaved: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function change(on: boolean) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await saveCoursesOption(fiche.id, on);
      showToast(on ? "Courses activé" : "Courses désactivé", "");
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Réessaie.");
    }
    setBusy(false);
  }

  return (
    <Section title="Courses" hint="Listes d'achats par magasin, mode magasin pour faire les courses sans rien oublier, compte rendu au responsable. Réservé au responsable, qui peut y donner accès à certains employés.">
      <div className="flex items-center justify-between gap-3">
        <span className="text-body font-medium text-fg">Module Courses</span>
        <Switch checked={fiche.coursesActif} label="Module Courses" onChange={(on) => void change(on)} />
      </div>
      <p className="mt-1 text-small text-muted">{fiche.coursesActif ? "Actif : le responsable voit « Courses ». Il choisit les employés qui y ont accès." : "Éteint : rien n'apparaît dans l'app. Les listes déjà saisies sont conservées."}</p>
      <ErrorLine text={error} />
    </Section>
  );
}
