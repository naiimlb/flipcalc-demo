"use client";

import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { CategoriesCard } from "@/components/admin/CategoriesCard";
import { HoursCard } from "@/components/admin/HoursCard";
import { IdentityCard } from "@/components/admin/IdentityCard";
import { RulesCard } from "@/components/admin/RulesCard";
import { StockCard } from "@/components/admin/StockCard";
import { CoursesCard } from "@/components/admin/CoursesCard";
import { TeamCard } from "@/components/admin/TeamCard";
import { Skeleton } from "@/components/Skeleton";
import { SessionEnded } from "@/components/super/bits";
import { Alert, Badge, BackLink, PageHeader } from "@/components/ui";
import { fetchFiche, type Fiche } from "@/lib/admin-data";

/** Réglages d'UN resto par le super admin (mêmes cartes que le responsable). Il ne voit aucune donnée du resto : ni tâches, ni équipe. */
export default function SuperRestoPage() {
  const { id } = useParams<{ id: string }>();
  const [fiche, setFiche] = useState<Fiche | null>(null);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  const load = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    let alive = true;
    fetchFiche(id).then(
      (f) => alive && (setFiche(f), setError("")),
      (e) => alive && setError(e instanceof Error ? e.message : "Impossible de charger."),
    );
    return () => {
      alive = false;
    };
  }, [id, version]);

  if (error && !fiche) return <SessionEnded message={error} />;
  if (!fiche) return <Skeleton />;

  // `key` : après un enregistrement, chaque carte repart des valeurs enregistrées.
  const k = `${fiche.id}:${version}`;
  return (
    <>
      <div className="mb-3"><BackLink href="/super/restos" label="Les restos" /></div>
      <PageHeader title={fiche.nom} subtitle={`/r/${fiche.slug}`} actions={<Badge tone={fiche.actif ? "ok" : "warn"}>{fiche.actif ? "Actif" : "Suspendu ou à la corbeille"}</Badge>} />
      <div className="mb-4">
        <Alert>
          Tu règles ce resto en tant que super admin. Chaque changement est écrit dans le journal. Tu ne vois aucune de ses données (tâches, équipe).
        </Alert>
      </div>
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <div className="space-y-4">
          <IdentityCard key={`i:${k}`} fiche={fiche} own={false} onSaved={load} />
          <HoursCard key={`h:${k}`} fiche={fiche} own={false} onSaved={load} />
          <CategoriesCard key={`c:${k}`} fiche={fiche} own={false} onSaved={load} />
        </div>
        <div className="space-y-4">
          <RulesCard key={`r:${k}`} fiche={fiche} onSaved={load} />
          <StockCard key={`s:${k}`} fiche={fiche} onSaved={load} />
          <CoursesCard key={`co:${k}`} fiche={fiche} onSaved={load} />
          <TeamCard key={`t:${k}`} fiche={fiche} own={false} onSaved={load} />
        </div>
      </div>
    </>
  );
}
