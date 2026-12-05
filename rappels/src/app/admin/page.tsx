"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { CategoriesCard } from "@/components/admin/CategoriesCard";
import { HoursCard } from "@/components/admin/HoursCard";
import { IdentityCard } from "@/components/admin/IdentityCard";
import { RulesCard } from "@/components/admin/RulesCard";
import { StockCard } from "@/components/admin/StockCard";
import { TeamCard } from "@/components/admin/TeamCard";
import { Header } from "@/components/Header";
import { Skeleton } from "@/components/Skeleton";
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
      <div className="pt-6 text-center">
        <p className="text-xl font-extrabold">{/Réservé/.test(error) ? "Page réservée au responsable" : "Oups 😬"}</p>
        <p className="mt-2 text-sm text-mute">{error}</p>
        <Link href="/reglages" className="mt-4 inline-flex min-h-12 items-center rounded-full bg-pink px-6 font-bold text-white">Retour aux réglages</Link>
      </div>
    );
  }
  if (!fiche) return <Skeleton />;

  // `key` : quand la fiche est rechargée après un enregistrement, chaque carte repart des valeurs enregistrées.
  const k = `${fiche.id}:${version}`;
  return (
    <>
      <Header title="Administration" />
      <p className="-mt-3 mb-4 text-sm font-semibold text-mute">
        {fiche.nom} · <span className="font-mono">/r/{fiche.slug}</span>
      </p>
      {!own && (
        <p className="mb-4 rounded-2xl bg-pink-soft px-4 py-3 text-sm font-bold text-pink-deep" role="note">Tu règles ce resto en tant qu&apos;administrateur de la plateforme. Tu ne vois aucune de ses données (tâches, équipe).</p>
      )}
      <div className="space-y-4">
        <IdentityCard key={`i:${k}`} fiche={fiche} own={own} onSaved={load} />
        <HoursCard key={`h:${k}`} fiche={fiche} own={own} onSaved={load} />
        <RulesCard key={`r:${k}`} fiche={fiche} onSaved={load} />
        <CategoriesCard key={`c:${k}`} fiche={fiche} own={own} onSaved={load} />
        <StockCard key={`s:${k}`} fiche={fiche} onSaved={load} />
        <TeamCard key={`t:${k}`} fiche={fiche} own={own} onSaved={load} />
        {platform && (
          <Link href="/admin/restos" className="inline-flex min-h-12 w-full items-center justify-center rounded-full border-2 border-pink bg-white text-base font-extrabold text-pink-deep">🏢 Tous les restos</Link>
        )}
        <Link href="/reglages" className="inline-flex min-h-11 items-center text-sm font-bold text-pink-deep underline underline-offset-4">← Réglages</Link>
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
