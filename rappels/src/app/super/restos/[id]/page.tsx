"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { CategoriesCard } from "@/components/admin/CategoriesCard";
import { HoursCard } from "@/components/admin/HoursCard";
import { IdentityCard } from "@/components/admin/IdentityCard";
import { RulesCard } from "@/components/admin/RulesCard";
import { StockCard } from "@/components/admin/StockCard";
import { TeamCard } from "@/components/admin/TeamCard";
import { Header } from "@/components/Header";
import { Skeleton } from "@/components/Skeleton";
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

  if (error && !fiche) {
    return (
      <div className="pt-6 text-center">
        <p className="text-xl font-extrabold">Oups 😬</p>
        <p className="mt-2 text-sm text-mute">{error}</p>
        <Link href="/super/restos" className="mt-4 inline-flex min-h-12 items-center rounded-full bg-pink px-6 font-bold text-white">Retour aux restos</Link>
      </div>
    );
  }
  if (!fiche) return <Skeleton />;

  // `key` : après un enregistrement, chaque carte repart des valeurs enregistrées.
  const k = `${fiche.id}:${version}`;
  return (
    <>
      <Header title={fiche.nom} />
      <p className="-mt-3 mb-4 text-sm font-semibold text-mute">
        <span className="font-mono">/r/{fiche.slug}</span> · {fiche.actif ? "actif" : "suspendu ou à la corbeille"}
      </p>
      <p className="mb-4 rounded-2xl bg-pink-soft px-4 py-3 text-sm font-bold text-pink-deep" role="note">
        Tu règles ce resto en tant que super admin. Chaque changement est écrit dans le journal. Tu ne vois aucune de ses données (tâches, équipe).
      </p>
      <div className="space-y-4">
        <IdentityCard key={`i:${k}`} fiche={fiche} own={false} onSaved={load} />
        <HoursCard key={`h:${k}`} fiche={fiche} own={false} onSaved={load} />
        <RulesCard key={`r:${k}`} fiche={fiche} onSaved={load} />
        <CategoriesCard key={`c:${k}`} fiche={fiche} own={false} onSaved={load} />
        <StockCard key={`s:${k}`} fiche={fiche} onSaved={load} />
        <TeamCard key={`t:${k}`} fiche={fiche} own={false} onSaved={load} />
        <Link href="/super/restos" className="inline-flex min-h-11 items-center text-sm font-bold text-pink-deep underline underline-offset-4">← Les restos</Link>
      </div>
    </>
  );
}
