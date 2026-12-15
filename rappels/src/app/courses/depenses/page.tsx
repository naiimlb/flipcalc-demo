"use client";

import { CoursesGate } from "@/components/courses/Gate";
import { Depenses } from "@/components/courses/Depenses";
import { Alert, BackLink } from "@/components/ui";

/** Dépenses de courses : réservé au responsable (les employés ne voient jamais les prix). */
export default function DepensesPage() {
  return (
    <CoursesGate title="Dépenses" subtitle="Ce qui a été payé, par mois et par magasin.">
      {(info) => (
        <>
          <div className="mb-4"><BackLink href="/courses" label="Retour à Courses" /></div>
          {info.responsable ? <Depenses /> : <Alert tone="info">Page réservée au responsable.</Alert>}
        </>
      )}
    </CoursesGate>
  );
}
