"use client";

import { useEffect, useState } from "react";
import { ClipboardCheck, History, Receipt, Settings2 } from "lucide-react";
import { CoursesGate } from "@/components/courses/Gate";
import { MagasinCards } from "@/components/courses/Magasins";
import { Badge, ButtonLink } from "@/components/ui";
import { listSorties } from "@/lib/courses-data";

/** Courses : une carte par magasin, les comptes rendus (avec ce qui reste à traiter) et, pour le responsable, la gestion. */
function Actions({ responsable }: { responsable: boolean }) {
  const [aTraiter, setATraiter] = useState(0);
  useEffect(() => {
    void listSorties().then((l) => setATraiter(l.reduce((n, s) => n + s.aTraiter, 0)), () => setATraiter(0));
  }, []);
  return (
    <div className="mb-4 flex flex-wrap gap-2">
      <ButtonLink href="/courses/comptes-rendus" icon={ClipboardCheck}>
        Comptes rendus
        {aTraiter > 0 && <Badge tone="warn">{aTraiter} à traiter</Badge>}
      </ButtonLink>
      {responsable && <ButtonLink href="/courses/depenses" icon={Receipt}>Dépenses</ButtonLink>}
      {responsable && <ButtonLink href="/courses/journal" icon={History}>Journal</ButtonLink>}
      {responsable && <ButtonLink href="/courses/magasins" icon={Settings2}>Gérer les magasins</ButtonLink>}
    </div>
  );
}

export default function CoursesPage() {
  return (
    <CoursesGate title="Courses" subtitle="Tes listes d'achats par magasin.">
      {(info) => (
        <>
          <Actions responsable={info.responsable} />
          <MagasinCards />
        </>
      )}
    </CoursesGate>
  );
}
