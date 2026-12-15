"use client";

import { ArrowLeft, Building2, ShieldAlert } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { CategoriesCard } from "@/components/admin/CategoriesCard";
import { HoursCard } from "@/components/admin/HoursCard";
import { IdentityCard } from "@/components/admin/IdentityCard";
import { RulesCard } from "@/components/admin/RulesCard";
import { StockCard } from "@/components/admin/StockCard";
import { CoursesCard } from "@/components/admin/CoursesCard";
import { TeamCard } from "@/components/admin/TeamCard";
import { Skeleton } from "@/components/Skeleton";
import { Alert, ButtonLink, EmptyState, PageHeader } from "@/components/ui";
import { fetchFiche, isPlatformAdmin, type Fiche } from "@/lib/admin-data";
import { useAppState } from "@/lib/store";

/** Administration d'UN resto : le mien (responsable) ou, pour l'administrateur de la plateforme, n'importe lequel (?resto=…). */
function Admin() {
  const app = useAppState();
  const asked = useSearchParams().get("resto");
  const myResto = app?.profile.restoId ?? null;
  const target = asked ?? myResto;
  const own = target !== null && target === myResto;
  const [fiche, setFiche] = useState<Fiche | null>(null);
  const [error, setError] = useState("");
  const [platform, setPlatform] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    void isPlatformAdmin().then(setPlatform);
  }, []);
  const load = useCallback(() => setVersion((v) => v + 1), []);
  useEffect(() => {
    if (!target) return;
    let alive = true;
    fetchFiche(target).then(
      (f) => alive && (setFiche(f), setError("")),
      (e) => alive && setError(e instanceof Error ? e.message : "Impossible de charger."),
    );
    return () => {
      alive = false;
    };
  }, [target, version]);

  if (!app) return <Skeleton />;
  if (error && !fiche) {
    return (
      <EmptyState icon={ShieldAlert} title={/Réservé/.test(error) ? "Page réservée au responsable" : "Chargement impossible"} text={error}>
        <ButtonLink variant="primary" href="/reglages">Retour aux réglages</ButtonLink>
      </EmptyState>
    );
  }
  if (!fiche) return <Skeleton />;

  // `key` : quand la fiche est rechargée après un enregistrement, chaque carte repart des valeurs enregistrées.
  const k = `${fiche.id}:${version}`;
  return (
    <>
      <PageHeader
        title="Administration"
        subtitle={`${fiche.nom} · /r/${fiche.slug}`}
        actions={
          <>
            {platform && <ButtonLink icon={Building2} href="/admin/restos">Tous les restos</ButtonLink>}
            <ButtonLink icon={ArrowLeft} href="/reglages">Réglages</ButtonLink>
          </>
        }
      />
      {!own && (
        <div className="mb-4">
          <Alert tone="info"><span role="note">Tu règles ce resto en tant qu&apos;administrateur de la plateforme. Tu ne vois aucune de ses données (tâches, équipe).</span></Alert>
        </div>
      )}
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <div className="min-w-0 space-y-4">
          <IdentityCard key={`i:${k}`} fiche={fiche} own={own} onSaved={load} />
          <HoursCard key={`h:${k}`} fiche={fiche} own={own} onSaved={load} />
          <RulesCard key={`r:${k}`} fiche={fiche} onSaved={load} />
        </div>
        <div className="min-w-0 space-y-4">
          <CategoriesCard key={`c:${k}`} fiche={fiche} own={own} onSaved={load} />
          <StockCard key={`s:${k}`} fiche={fiche} onSaved={load} />
          <CoursesCard key={`co:${k}`} fiche={fiche} onSaved={load} />
          <TeamCard key={`t:${k}`} fiche={fiche} own={own} onSaved={load} />
        </div>
      </div>
    </>
  );
}

export default function AdminPage() {
  return (
    <Suspense fallback={<Skeleton />}>
      <Admin />
    </Suspense>
  );
}
