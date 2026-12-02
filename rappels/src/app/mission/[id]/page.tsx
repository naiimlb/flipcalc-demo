"use client";

import { useRouter } from "next/navigation";
import { use, useEffect, useState } from "react";
import { Header } from "@/components/Header";
import { Skeleton } from "@/components/Skeleton";
import { fetchMission } from "@/lib/mission-data";
import type { Mission } from "@/lib/missions";

const TEST_MISSION: Mission = { id: "test", title: "Tour de table", description: "Passe voir chaque table.\nCeci est un rappel de test : rien n'est enregistré.", days: [0, 1, 2, 3, 4, 5, 6], team: "both", mode: "times", times: [], paused: false };

/**
 * Ce que la notification d'une mission ouvre : le titre, les consignes, et un seul bouton « OK ».
 * Rien n'est enregistré (ni fait, ni non fait) : une mission n'est qu'un rappel.
 */
export default function MissionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const [mission, setMission] = useState<Mission | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (id === "test") return; // rappel de test du mode test : aucune mission en base
    let alive = true;
    fetchMission(id).then(
      (m) => alive && setMission(m),
      () => alive && setFailed(true),
    );
    return () => {
      alive = false;
    };
  }, [id]);

  const shown: Mission | null | undefined = id === "test" ? TEST_MISSION : mission;
  const close = () => (window.history.length > 1 ? router.back() : router.replace("/"));
  if (shown === undefined && !failed) return <Skeleton />;

  return (
    <>
      <Header title="Mission" />
      <section className="rounded-3xl bg-white p-6 shadow-card">
        {shown ? (
          <>
            <p className="text-3xl" aria-hidden>🔔</p>
            <h2 className="h-street mt-2 text-3xl">{shown.title}</h2>
            {shown.description ? (
              <p className="mt-4 whitespace-pre-line text-lg font-medium leading-snug">{shown.description}</p>
            ) : (
              <p className="mt-4 text-base font-medium text-mute">Pas de consigne particulière.</p>
            )}
          </>
        ) : (
          <>
            <h2 className="h-street text-2xl">{failed ? "Mission indisponible" : "Cette mission n'est plus active"}</h2>
            <p className="mt-2 text-base font-medium text-mute">{failed ? "Vérifie ta connexion." : "Elle a été supprimée ou ne te concerne plus."}</p>
          </>
        )}
        <button type="button" onClick={close} className="mt-6 min-h-14 w-full rounded-full bg-pink text-lg font-extrabold text-white shadow-pop">OK</button>
      </section>
    </>
  );
}
